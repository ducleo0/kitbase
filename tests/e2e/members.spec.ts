import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  mailpit,
  newEmail,
} from './auth-helpers.js';

async function createWorkspace(page: Page, name: string) {
  const response = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { workspaceId: string }).workspaceId;
}

async function invite(page: Page, workspaceId: string, email: string) {
  const response = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        { name: 'identity.invite_member', input: { email, role: 'staff' } },
      ],
    },
  });
  expect(response.ok()).toBe(true);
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

function actions(page: Page, email: string) {
  return page.getByRole('button', {
    name: vi['members.actions_for'].replace(
      '{name}',
      email.split('@')[0] ?? email,
    ),
    exact: true,
  });
}

for (const otherWorkspace of [true, false]) {
  test(`S06: role changes and removal with ${otherWorkspace ? 'another workspace' : 'no workspace left'}`, async ({
    page,
    browser,
  }, info) => {
    const ownerEmail = newEmail();
    const guestEmail = `${'thanh-vien-ten-dai-'.repeat(3)}${crypto.randomUUID()}@example.test`;
    const guestContext = await browser.newContext({
      viewport: page.viewportSize(),
    });
    try {
      const guest = await guestContext.newPage();
      await loginByUI(page, ownerEmail);
      await loginByUI(guest, guestEmail);
      const workspaceName =
        'Doanh nghiệp tên dài kiểm tra gỡ thành viên trên điện thoại';
      const workspaceId = await createWorkspace(page, workspaceName);
      const otherId = otherWorkspace
        ? await createWorkspace(guest, 'Doanh nghiệp còn lại')
        : undefined;
      await guest.goto(await invite(page, workspaceId, guestEmail));
      await guest
        .getByRole('button', { name: vi['invite.page.accept'], exact: true })
        .click();
      await expect(guest).toHaveURL(new RegExp(`/w/${workspaceId}$`));
      await page.goto(`/w/${workspaceId}/members`);
      await guest.goto(`/w/${workspaceId}/members`);
      await expect(actions(guest, guestEmail)).toHaveCount(0);

      // The last owner's actions remain discoverable by keyboard, with a reason.
      const ownerActions = actions(page, ownerEmail);
      await ownerActions.click();
      for (const key of ['members.change_role', 'members.remove'] as const)
        await expect(
          page.getByRole('menuitem', { name: vi[key], exact: true }),
        ).toHaveAttribute('aria-disabled', 'true');
      await expect(
        page.getByText(vi['members.error_last_owner'], { exact: true }),
      ).toBeVisible();
      await expectNoOverflow(page);
      await page.screenshot({
        path: info.outputPath('last-owner-menu.png'),
        fullPage: true,
      });
      await page.keyboard.press('Escape');
      await expect(ownerActions).toBeFocused();

      await actions(page, guestEmail).click();
      await page
        .getByRole('menuitem', { name: vi['members.change_role'], exact: true })
        .click();
      const dialog = page.getByRole('dialog', {
        name: vi['members.change_role'],
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await expectNoOverflow(page);
      await page.screenshot({
        path: info.outputPath('change-role.png'),
        fullPage: true,
      });
      await dialog.getByRole('radio', { name: /^Chủ/ }).click();
      await expect(dialog).toHaveCount(0);
      const promoted = await guest.request.get(`/api/w/${workspaceId}/me`);
      expect(((await promoted.json()) as { role: string }).role).toBe('owner');

      // A self-demotion refreshes the shell and removes the management controls.
      await guest.reload();
      await actions(guest, guestEmail).click();
      await guest
        .getByRole('menuitem', { name: vi['members.change_role'], exact: true })
        .click();
      await guest
        .getByRole('dialog', { name: vi['members.change_role'], exact: true })
        .getByRole('radio', { name: /^Nhân viên/ })
        .click();
      await expect(actions(guest, guestEmail)).toHaveCount(0);
      await expect(
        guest.getByRole('heading', { name: vi['members.title'], exact: true }),
      ).toBeVisible();

      await page.reload();
      await actions(page, guestEmail).click();
      await page
        .getByRole('menuitem', { name: vi['members.remove'], exact: true })
        .click();
      const confirmation = page.getByRole('dialog');
      await expect(confirmation).toContainText(workspaceName);
      await expectNoOverflow(page);
      await page.screenshot({
        path: info.outputPath('remove-confirmation.png'),
        fullPage: true,
      });
      await confirmation
        .getByRole('button', { name: vi['common.later'], exact: true })
        .click();
      await expect(actions(page, guestEmail)).toBeVisible();
      await actions(page, guestEmail).click();
      await page
        .getByRole('menuitem', { name: vi['members.remove'], exact: true })
        .click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: vi['members.remove'], exact: true })
        .click();
      await expect(actions(page, guestEmail)).toHaveCount(0);
      await guest.reload();
      if (otherId) {
        await expect(
          guest.getByRole('heading', {
            name: vi['workspace.removed.title'].replace(
              '{name}',
              workspaceName,
            ),
            exact: true,
          }),
        ).toBeVisible();
        await expectNoOverflow(guest);
        await guest.screenshot({
          path: info.outputPath('removed-workspace.png'),
          fullPage: true,
        });
        expect((await guest.request.get(`/api/w/${otherId}/me`)).status()).toBe(
          200,
        );
      } else {
        await expect(
          guest.getByRole('heading', {
            name: 'Đăng nhập Kitbase',
            exact: true,
          }),
        ).toBeVisible();
        expect((await guest.request.get('/api/me')).status()).toBe(401);
      }
    } finally {
      await guestContext.close();
    }
  });
}
