import { expect, test, type Page } from '@playwright/test';
import {
  expectNoOverflow,
  loginByUI,
  mailpit,
  newEmail,
} from './auth-helpers.js';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import type { MemberList } from '../../packages/platform/identity/invitation-schema.js';
async function setup(page: Page) {
  const email = newEmail();
  await loginByUI(page, email);
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Cùng làm việc');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await expect(page).toHaveURL(/\/w\//);
  await page
    .getByRole('button', { name: vi['members.title'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: vi['members.title'], exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(vi['members.empty_pending'], { exact: true }),
  ).toBeVisible();
  return { email, workspaceId: /\/w\/([^/]+)/.exec(page.url())?.[1] ?? '' };
}
async function openForm(page: Page, email: string) {
  await page
    .getByRole('button', { name: vi['members.invite'], exact: true })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('textbox', { name: vi['invite.form.email_label'], exact: true })
    .fill(email);
}
async function submit(page: Page) {
  await page
    .getByRole('button', { name: vi['invite.form.submit'], exact: true })
    .click();
}
async function latestMail(page: Page, email: string, count: number) {
  let id = '';
  await expect
    .poll(async () => {
      const response = await page.request.get(`${mailpit}/api/v1/search`, {
        params: { query: `to:${email}` },
      });
      const body = (await response.json()) as {
        messages: { ID: string; To: { Address: string }[] }[];
      };
      const messages = body.messages.filter((message) =>
        message.To.some((to) => to.Address === email),
      );
      id = messages[0]?.ID ?? '';
      return messages.length;
    })
    .toBe(count);
  const response = await page.request.get(`${mailpit}/api/v1/message/${id}`);
  return (await response.json()) as {
    Text: string;
    HTML: string;
    Subject: string;
  };
}
const actions = (page: Page, email: string) =>
  page.getByRole('button', {
    name: vi['members.actions_for_invite'].replace('{email}', email),
    exact: true,
  });
test('C01-S04 AC1–5/8: invite, duplicate member, reuse with new role, resend and confirmed revoke', async ({
  page,
}, testInfo) => {
  const owner = await setup(page);
  const name = owner.email.split('@')[0] ?? '';
  await expect(
    page.locator('.member-name').filter({ hasText: name }),
  ).toBeVisible();
  await expect(
    page.locator('.member-email').filter({ hasText: owner.email }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('members-empty.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await openForm(page, owner.email);
  await page.screenshot({
    path: testInfo.outputPath('invite-form.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await submit(page);
  await expect(page.getByRole('alert')).toContainText(
    vi['invite.form.error_member'].replace('{email}', owner.email),
  );
  await page.screenshot({
    path: testInfo.outputPath('invite-member-error.png'),
    fullPage: true,
    animations: 'disabled',
  });
  const invited = `lan-${crypto.randomUUID()}@example.test`;
  await page
    .getByRole('textbox', { name: vi['invite.form.email_label'], exact: true })
    .fill(invited.toUpperCase());
  await submit(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(actions(page, invited)).toBeVisible();
  const first = await latestMail(page, invited, 1);
  expect(first.Subject).toBe(
    `${owner.email} mời bạn vào Cùng làm việc trên Kitbase`,
  );
  expect(first.Text).toContain('vai trò Nhân viên');
  expect(first.HTML).toContain(vi['invite.email.button']);
  const listBefore = await page.request.get(
    `/api/w/${owner.workspaceId}/members`,
  );
  const before = (await listBefore.json()) as MemberList;
  await page.screenshot({
    path: testInfo.outputPath('members-pending.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await openForm(page, invited);
  await submit(page);
  await expect(page.getByRole('status')).toContainText(
    'đã có lời mời đang chờ',
  );
  await openForm(page, invited);
  await page.getByRole('radio', { name: /Chủ/ }).check();
  await submit(page);
  await expect(page.getByRole('status')).toContainText('với vai trò Chủ');
  const third = await latestMail(page, invited, 3);
  expect(third.Text).toContain('vai trò Chủ');
  expect(third.Text).not.toBe(first.Text);
  const after = (await (
    await page.request.get(`/api/w/${owner.workspaceId}/members`)
  ).json()) as MemberList;
  expect(after.pending).toHaveLength(1);
  expect(after.pending[0]?.invitationId).toBe(before.pending[0]?.invitationId);
  expect(after.pending[0]?.role).toBe('owner');
  await actions(page, invited).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('invitation-menu.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page
    .getByRole('menuitem', { name: vi['members.resend'], exact: true })
    .click();
  await expect(page.getByRole('status')).toContainText('Đã gửi lại lời mời');
  await latestMail(page, invited, 4);
  await actions(page, invited).click();
  await page
    .getByRole('menuitem', { name: vi['members.revoke'], exact: true })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    vi['members.revoke_confirm_body'],
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('revoke-confirm.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page
    .getByRole('button', { name: vi['common.later'], exact: true })
    .click();
  await expect(actions(page, invited)).toBeVisible();
  await actions(page, invited).click();
  await page
    .getByRole('menuitem', { name: vi['members.revoke'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['members.revoke'], exact: true })
    .click();
  await expect(page.getByRole('status')).toHaveText(vi['members.revoked']);
  await expect(page.getByText(vi['members.empty_pending'])).toBeVisible();
  await page.reload();
  await expect(page.getByText(vi['members.empty_pending'])).toBeVisible();
});
test('C01-S04 C1k/C1x/C2f/C3f/C5: loading, retry, persistent email failure, read-only staff', async ({
  page,
}, testInfo) => {
  const owner = await setup(page);
  const endpoint = `**/api/w/${owner.workspaceId}/members`;
  await page.route(endpoint, (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(vi['members.load_error']);
  await page.screenshot({
    path: testInfo.outputPath('members-load-error.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.unroute(endpoint);
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    await gate;
    await route.continue();
  });
  await page
    .getByRole('button', { name: vi['common.retry'], exact: true })
    .click();
  await expect(page.locator('section[aria-busy="true"]')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('members-loading.png'),
    fullPage: true,
    animations: 'disabled',
  });
  const loaded = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/w/${owner.workspaceId}/members`) &&
      response.ok(),
  );
  release?.();
  await loaded;
  await page.unroute(endpoint);
  await expect(page.getByText(vi['members.empty_pending'])).toBeVisible();
  const commandEndpoint = `**/api/w/${owner.workspaceId}/commands`;
  // The contract suite causes a real SMTP rejection; this adapter isolates the
  // approved UI behavior while retaining real committed commands and list reads.
  await page.route(commandEndpoint, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as object;
    await route.fulfill({ response, json: { ...body, emailFailed: true } });
  });
  const invited = newEmail();
  await openForm(page, invited);
  await submit(page);
  await expect(page.getByRole('alert')).toContainText(
    vi['invite.email_failed'],
  );
  await expect(actions(page, invited)).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('invite-email-failed.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page
    .getByRole('button', { name: vi['members.resend'], exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    vi['members.resend_failed'],
  );
  await page.screenshot({
    path: testInfo.outputPath('resend-email-failed.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.unroute(commandEndpoint);
  await page
    .getByRole('button', { name: vi['members.resend'], exact: true })
    .click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Đã gửi lại lời mời');
  await page.route(`**/api/w/${owner.workspaceId}/me`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { permissions: string[] };
    await route.fulfill({
      response,
      json: {
        ...body,
        role: 'staff',
        permissions: body.permissions.filter(
          (key) => !key.startsWith('identity.manage_'),
        ),
      },
    });
  });
  await page.reload();
  await expect(page.getByText(vi['members.owner_only'])).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['members.invite'], exact: true }),
  ).toHaveCount(0);
  await expect(actions(page, invited)).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('members-staff.png'),
    fullPage: true,
    animations: 'disabled',
  });
});
