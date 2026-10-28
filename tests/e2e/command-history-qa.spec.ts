import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  mailpit,
  newEmail,
} from './auth-helpers.js';

// QA C03-S06 #54: actor names and summaries for several actors, rejected rows,
// cross-workspace name leakage, awkward business names, keyboard access.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.77' } });

async function createWorkspace(page: Page, name: string) {
  const response = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { workspaceId: string }).workspaceId;
}
async function run(
  page: Page,
  workspaceId: string,
  name: string,
  input: object,
) {
  return page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [{ name, input }],
    },
  });
}
async function invite(page: Page, workspaceId: string, email: string) {
  expect(
    (
      await run(page, workspaceId, 'identity.invite_member', {
        email,
        role: 'staff',
      })
    ).ok(),
  ).toBe(true);
  let link = '';
  await expect
    .poll(async () => {
      const search = await page.request.get(`${mailpit}/api/v1/search`, {
        params: { query: `to:${email}` },
      });
      const found = (await search.json()) as { messages: { ID: string }[] };
      for (const summary of found.messages) {
        const message = (await (
          await page.request.get(`${mailpit}/api/v1/message/${summary.ID}`)
        ).json()) as { Text: string };
        link = /http[^\s]+\/invite\/[^\s]+/.exec(message.Text)?.[0] ?? '';
        if (link) return true;
      }
      return false;
    })
    .toBe(true);
  return link;
}

test('QA S06 #54: multi-actor names, rejected row, leakage, long/emoji names, keyboard', async ({
  page,
  browser,
}) => {
  const ownerEmail = newEmail();
  const staffEmail = `nhan.vien.${crypto.randomUUID().slice(0, 8)}@example.test`;
  const outsiderEmail = `ngoai.${crypto.randomUUID().slice(0, 8)}@example.test`;
  const staffCtx = await browser.newContext({ viewport: page.viewportSize() });
  const outCtx = await browser.newContext({ viewport: page.viewportSize() });
  try {
    const staff = await staffCtx.newPage();
    const outsider = await outCtx.newPage();
    await loginByUI(page, ownerEmail);
    await loginByUI(staff, staffEmail);
    await loginByUI(outsider, outsiderEmail);
    const weird = `Cửa hàng 🌸 ${'X'.repeat(50)} 1.000.000.000 ₫`;
    const wsId = await createWorkspace(page, weird);
    const otherId = await createWorkspace(outsider, 'Doanh nghiệp B');
    await staff.goto(await invite(page, wsId, staffEmail));
    await staff
      .getByRole('button', { name: vi['invite.page.accept'], exact: true })
      .click();
    await expect(staff).toHaveURL(new RegExp(`/w/${wsId}$`));

    // Owner renames to an emoji/very long unbroken Vietnamese name.
    const longName = `Quán Phở Bò Tái 🍜 ${'Ă'.repeat(55)}`;
    expect(
      (
        await run(page, wsId, 'identity.rename_workspace', { name: longName })
      ).ok(),
    ).toBe(true);
    // Staff attempts rename: must be rejected and show in owner's journal.
    const denied = await run(staff, wsId, 'identity.rename_workspace', {
      name: 'Bí mật nhân viên',
    });
    expect(denied.ok()).toBe(false);

    // API: owner history JSON never carries UUID account ids or emails.
    const hist = await page.request.get(`/api/w/${wsId}/history?limit=50`);
    expect(hist.ok()).toBe(true);
    const body = await hist.text();
    expect(body).not.toContain('example.test');
    expect(body).not.toContain('@');
    const parsed = JSON.parse(body) as {
      runs: {
        id: string;
        actor: { kind: string; name: string | null };
        status: string;
        error_code: string | null;
        summary: { command: string | null; name: string | null };
      }[];
    };
    const names = parsed.runs.map((r) => r.actor.name);
    expect(names).toContain(ownerEmail.split('@')[0]);
    expect(names).toContain(staffEmail.split('@')[0]);
    const rejected = parsed.runs.find((r) => r.status === 'rejected');
    expect(rejected?.error_code).toBeTruthy();
    // Rejected run must not expose the attempted business name.
    expect(body).not.toContain('Bí mật nhân viên');

    // Outsider (workspace B owner) cannot read A's history or run detail.
    for (const p of [
      `/api/w/${wsId}/history`,
      `/api/w/${wsId}/history/${parsed.runs[0]?.id ?? ''}`,
    ]) {
      const res = await outsider.request.get(p);
      expect(res.ok()).toBe(false);
      const t = await res.text();
      expect(t).not.toContain(ownerEmail.split('@')[0] ?? 'x');
      expect(t).not.toContain(staffEmail.split('@')[0] ?? 'x');
    }
    // B's own history never names A's people.
    const bHist = await outsider.request.get(`/api/w/${otherId}/history`);
    const bText = await bHist.text();
    expect(bText).not.toContain(ownerEmail.split('@')[0] ?? 'x');
    expect(bText).not.toContain(staffEmail.split('@')[0] ?? 'x');

    // Staff cannot open history (no permission) and sees no names.
    const staffHist = await staff.request.get(`/api/w/${wsId}/history`);
    if (!staffHist.ok())
      expect(await staffHist.text()).not.toContain(
        ownerEmail.split('@')[0] ?? 'x',
      );

    // UI: owner journal.
    await page.goto(`/w/${wsId}/history`);
    await expect(page.locator('.history-row').first()).toBeVisible();
    await expectNoOverflow(page);
    const rejectedRow = page
      .locator('.history-row')
      .filter({ hasText: vi['commands.history.rejected'] })
      .first();
    await expect(rejectedRow).toBeVisible();
    await expect(rejectedRow).toContainText(staffEmail.split('@')[0] ?? '');
    await expect(rejectedRow.locator('.history-meta')).toContainText(
      'workspace.forbidden',
    );
    await expect(rejectedRow.locator('.history-icon.danger')).toBeVisible();
    const renameRow = page.locator('.history-summary').filter({
      hasText: vi['commands.history.rename_workspace'].replace(
        '{name}',
        longName,
      ),
    });
    await expect(renameRow).toBeVisible();
    // Row summary inside its row (no clipping/overflow of text outside the card).
    const inFrame = await page.evaluate(() => {
      const list = document
        .querySelector('.history-list')
        ?.getBoundingClientRect();
      if (!list) return false;
      return [...document.querySelectorAll('.history-row *')].every((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width === 0 ||
          (r.left >= list.left - 1 && r.right <= list.right + 1)
        );
      });
    });
    expect(inFrame).toBe(true);
    // Keyboard: focus the rejected row and open with Enter; focus ring order.
    await rejectedRow.focus();
    await expect(rejectedRow).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.history-badge')).toHaveText(
      vi['commands.history.rejected'],
    );
    await expect(page.locator('.history-head h2')).toBeVisible();
    await expect(page.locator('.history-field')).toHaveCount(0);
    await expectNoOverflow(page);
    // Lines of owner creation: weird name with emoji
    await page.goto(`/w/${wsId}/history`);
    await expect(
      page.locator('.history-summary').filter({
        hasText: vi['commands.history.workspace_created'].replace(
          '{name}',
          weird,
        ),
      }),
    ).toBeVisible();
    await expectNoOverflow(page);
  } finally {
    await staffCtx.close();
    await outCtx.close();
  }
});
