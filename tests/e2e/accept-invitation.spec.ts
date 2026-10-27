import { expect, test, type Page } from '@playwright/test';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  loginEmail,
  mailpit,
  newEmail,
} from './auth-helpers.js';
import { vi } from '../../apps/admin/src/i18n/vi.js';

async function invitation(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: {
      name: 'Doanh nghiệp nhận lời mời với tên rất dài để kiểm tra bố cục trên điện thoại',
      idempotencyKey: crypto.randomUUID(),
    },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const email = `${'nguoi-duoc-moi-'.repeat(3)}${crypto.randomUUID()}@example.test`;
  const sent = await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        { name: 'identity.invite_member', input: { email, role: 'staff' } },
      ],
    },
  });
  expect(sent.ok()).toBe(true);
  const body = (await sent.json()) as { outputs: { invitationId: string }[] };
  let link = '';
  await expect
    .poll(async () => {
      const search = await page.request.get(`${mailpit}/api/v1/search`, {
        params: { query: `to:${email}` },
      });
      const found = (await search.json()) as { messages: { ID: string }[] };
      if (!found.messages[0]) return false;
      const message = (await (
        await page.request.get(
          `${mailpit}/api/v1/message/${found.messages[0].ID}`,
        )
      ).json()) as { Text: string };
      link = /http[^\s]+\/invite\/[^\s]+/.exec(message.Text)?.[0] ?? '';
      return !!link;
    })
    .toBe(true);
  return {
    email,
    link,
    workspaceId,
    invitationId: body.outputs[0]?.invitationId ?? '',
  };
}

test('S05: signed-out recipient logs in by code and joins directly; used link has its own reason', async ({
  page,
  browser,
}, info) => {
  const invite = await invitation(page);
  const recipient = await browser.newContext({ viewport: page.viewportSize() });
  const guest = await recipient.newPage();
  await guest.goto(invite.link);
  const field = guest.getByRole('textbox', {
    name: vi['auth.login.email_label'],
    exact: true,
  });
  await expect(field).toHaveValue(invite.email);
  await expect(field).toHaveAttribute('readonly', '');
  await expectNoOverflow(guest);
  await guest.screenshot({
    path: info.outputPath('invitation-login.png'),
    fullPage: true,
  });
  await guest
    .getByRole('button', { name: vi['auth.login.submit'], exact: true })
    .click();
  const message = await loginEmail(guest.request, invite.email, 2);
  expect(new URL(message.link).searchParams.get('returnTo')).toBe(
    new URL(invite.link).pathname,
  );
  await guest
    .getByRole('textbox', { name: vi['auth.code.label'], exact: true })
    .fill(message.code);
  await guest
    .getByRole('button', { name: vi['auth.code.submit'], exact: true })
    .click();
  await expect(guest).toHaveURL(new RegExp(`/w/${invite.workspaceId}$`));
  await expect(
    guest.getByRole('status').filter({ hasText: 'Chào mừng bạn' }),
  ).toBeVisible();
  await expectNoOverflow(guest);
  await guest.screenshot({
    path: info.outputPath('invitation-welcome.png'),
    fullPage: true,
  });
  const members = await page.request.get(
    `/api/w/${invite.workspaceId}/members`,
  );
  const list = (await members.json()) as {
    active: { email: string; role: string }[];
  };
  expect(
    list.active.find((member) => member.email === invite.email)?.role,
  ).toBe('staff');
  await guest
    .getByRole('button', { name: vi['auth.account.menu'], exact: true })
    .click();
  await guest
    .getByRole('menuitem', { name: vi['auth.account.logout'], exact: true })
    .click();
  await expect(guest).toHaveURL(/\/login$/);
  await guest.goto(invite.link);
  await expect(guest.getByText(/Lời mời này đã được dùng/)).toBeVisible();
  await recipient.close();
});

test('S05: wrong account, superseded, revoked and tampered links give distinct screens', async ({
  page,
}, info) => {
  const invite = await invitation(page);
  await page.goto(invite.link);
  await expect(
    page.getByRole('heading', { name: vi['invite.wrong_account.title'] }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('invitation-wrong-account.png'),
    fullPage: true,
  });
  const change = async (name: string) => {
    const response = await page.request.post(
      `/api/w/${invite.workspaceId}/commands`,
      {
        headers: jsonHeaders,
        data: {
          idempotencyKey: crypto.randomUUID(),
          commands: [
            {
              name: `identity.${name}`,
              input: { invitationId: invite.invitationId },
            },
          ],
        },
      },
    );
    expect(response.ok()).toBe(true);
  };
  await change('resend_invitation');
  await page.reload();
  await expect(page.getByText(vi['invite.invalid.superseded'])).toBeVisible();
  await page.screenshot({
    path: info.outputPath('invitation-superseded.png'),
    fullPage: true,
  });
  await page.goto(`${invite.link}x`);
  await expect(page.getByText(vi['invite.invalid.unknown'])).toBeVisible();
  await expect(page.getByText(invite.email, { exact: false })).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('invitation-invalid.png'),
    fullPage: true,
  });
  let newestLink = '';
  await expect
    .poll(async () => {
      const search = (await (
        await page.request.get(`${mailpit}/api/v1/search`, {
          params: { query: `to:${invite.email}` },
        })
      ).json()) as { messages: { ID: string }[] };
      if (search.messages.length !== 2 || !search.messages[0]) return false;
      const message = (await (
        await page.request.get(
          `${mailpit}/api/v1/message/${search.messages[0].ID}`,
        )
      ).json()) as { Text: string };
      newestLink = /http[^\s]+\/invite\/[^\s]+/.exec(message.Text)?.[0] ?? '';
      return !!newestLink;
    })
    .toBe(true);
  await change('revoke_invitation');
  await page.goto(newestLink);
  await expect(page.getByText(/Lời mời đã bị huỷ/)).toBeVisible();
  await page.screenshot({
    path: info.outputPath('invitation-revoked.png'),
    fullPage: true,
  });
  // Only the expired-screen rendering uses a controlled clock result; the
  // contract suite checks expiry against a real invitation in Postgres.
  const details = (await (
    await page.request.get(
      `/api/invitations/${new URL(newestLink).pathname.split('/').at(-1) ?? ''}`,
    )
  ).json()) as Record<string, unknown>;
  await page.route('**/api/invitations/*', async (route) =>
    route.fulfill({ json: { ...details, status: 'expired' } }),
  );
  await page.reload();
  await expect(page.getByText(/Lời mời đã hết hạn ngày/)).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('invitation-expired.png'),
    fullPage: true,
  });
});

test('S05: login email link returns to invitation and an existing session confirms explicitly', async ({
  page,
  browser,
}, info) => {
  const invite = await invitation(page);
  const recipient = await browser.newContext({ viewport: page.viewportSize() });
  const guest = await recipient.newPage();
  await guest.goto(invite.link);
  await guest
    .getByRole('button', { name: vi['auth.login.submit'], exact: true })
    .click();
  const message = await loginEmail(guest.request, invite.email, 2);
  await guest.goto(message.link);
  await guest
    .getByRole('button', { name: vi['auth.code.submit'], exact: true })
    .click();
  await expect(guest).toHaveURL(new RegExp(`/w/${invite.workspaceId}$`));
  await guest.close();
  // Invite the same signed-in recipient to another workspace, then confirm D2a.
  const workspace = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Doanh nghiệp thứ hai', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await workspace.json()) as { workspaceId: string };
  await page.request.post(`/api/w/${workspaceId}/commands`, {
    headers: jsonHeaders,
    data: {
      idempotencyKey: crypto.randomUUID(),
      commands: [
        {
          name: 'identity.invite_member',
          input: { email: invite.email, role: 'owner' },
        },
      ],
    },
  });
  let secondLink = '';
  await expect
    .poll(async () => {
      const search = (await (
        await page.request.get(`${mailpit}/api/v1/search`, {
          params: { query: `to:${invite.email}` },
        })
      ).json()) as { messages: { ID: string }[] };
      if (search.messages.length !== 3 || !search.messages[0]) return false;
      const mail = (await (
        await page.request.get(
          `${mailpit}/api/v1/message/${search.messages[0].ID}`,
        )
      ).json()) as { Text: string };
      secondLink = /http[^\s]+\/invite\/[^\s]+/.exec(mail.Text)?.[0] ?? '';
      return !!secondLink;
    })
    .toBe(true);
  const existing = await recipient.newPage();
  await existing.goto(secondLink);
  await expect(
    existing.getByRole('button', {
      name: vi['invite.page.accept'],
      exact: true,
    }),
  ).toBeVisible();
  await expectNoOverflow(existing);
  await existing.screenshot({
    path: info.outputPath('invitation-confirm.png'),
    fullPage: true,
  });
  await existing
    .getByRole('button', { name: vi['invite.page.accept'], exact: true })
    .click();
  await expect(existing).toHaveURL(new RegExp(`/w/${workspaceId}$`));
  const me = await existing.request.get(`/api/w/${workspaceId}/me`);
  expect(await me.json()).toMatchObject({ role: 'owner' });
  await recipient.close();
});
