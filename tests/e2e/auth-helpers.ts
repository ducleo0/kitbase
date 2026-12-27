import { randomUUID } from 'node:crypto';
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';

export const origin = `http://127.0.0.1:${process.env.E2E_ADMIN_PORT ?? '5174'}`;
export const mailpit =
  process.env.E2E_MAILPIT_URL ??
  `http://127.0.0.1:${process.env.E2E_MAILPIT_PORT ?? '8026'}`;
export const newEmail = () => `qa-${randomUUID()}@example.com`;
export const jsonHeaders = {
  Origin: origin,
  'Content-Type': 'application/json',
};

interface MailSummary {
  ID: string;
  To: { Address: string }[];
  Subject: string;
}
interface MailMessage extends MailSummary {
  HTML: string;
  Text: string;
}
interface MailSearch {
  messages: MailSummary[];
}
export interface Session {
  user: { id: string; email: string };
  session: { id: string; expiresAt: string };
}

export async function getSession(request: APIRequestContext) {
  const response = await request.get('/api/auth/get-session');
  expect(response.ok()).toBe(true);
  return (await response.json()) as Session | null;
}

export async function startLogin(request: APIRequestContext, email: string) {
  const response = await request.post('/api/auth/login/start', {
    headers: jsonHeaders,
    data: { email },
  });
  expect(response.ok()).toBe(true);
}

export async function loginEmail(
  request: APIRequestContext,
  email: string,
  expectedCount = 1,
) {
  let messages: MailSummary[] = [];
  await expect
    .poll(
      async () => {
        const response = await request.get(`${mailpit}/api/v1/search`, {
          params: { query: `to:${email}` },
        });
        expect(response.ok()).toBe(true);
        const body = (await response.json()) as MailSearch;
        messages = body.messages.filter((message) =>
          message.To.some((recipient) => recipient.Address === email),
        );
        return messages.length;
      },
      { message: 'One login email must reach Mailpit', timeout: 30_000 },
    )
    .toBe(expectedCount);
  const summary = messages[0];
  expect(summary).toBeDefined();
  if (!summary) throw new Error('Missing login email');
  const response = await request.get(`${mailpit}/api/v1/message/${summary.ID}`);
  expect(response.ok()).toBe(true);
  const message = (await response.json()) as MailMessage;
  const digits = /(?:^|[^0-9])([0-9]{3})\s?([0-9]{3})(?:[^0-9]|$)/.exec(
    message.Subject,
  );
  expect(digits, 'Email subject contains a six digit code').not.toBeNull();
  const code = `${digits?.[1] ?? ''}${digits?.[2] ?? ''}`;
  expect(code).toMatch(/^[0-9]{6}$/);
  const href = /href=["']([^"']*\/login\/verify[^"']*)["']/i.exec(
    message.HTML,
  )?.[1];
  expect(href, 'The same email includes a login link').toBeDefined();
  if (!href) throw new Error('Missing login link');
  const link = new URL(href.replaceAll('&amp;', '&'));
  expect(link.origin).toBe(origin);
  expect(link.searchParams.get('email')).toBe(email);
  expect(link.searchParams.get('code')).toBe(code);
  expect(`${message.Text} ${message.HTML}`).toContain('15 phút');
  return { code, link: link.href };
}

export async function verifyCode(
  request: APIRequestContext,
  email: string,
  otp: string,
) {
  return request.post('/api/auth/sign-in/email-otp', {
    headers: jsonHeaders,
    data: { email, otp },
  });
}

export async function loginByUI(page: Page, email: string) {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page
    .getByRole('button', { name: 'Gửi mã đăng nhập', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Kiểm tra email', exact: true }),
  ).toBeVisible();
  const message = await loginEmail(page.request, email);
  await page
    .getByRole('textbox', { name: 'Mã đăng nhập', exact: true })
    .fill(message.code);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Tạo doanh nghiệp của bạn',
      exact: true,
    }),
  ).toBeVisible();
  const session = await getSession(page.request);
  expect(session?.user.email).toBe(email);
  expect(session?.user.id).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  return { ...message, session };
}

export async function command(
  page: Page,
  base: string,
  name: string,
  input: object,
) {
  const response = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: { idempotencyKey: crypto.randomUUID(), commands: [{ name, input }] },
  });
  expect(response.ok(), name).toBe(true);
  const body = (await response.json()) as {
    status: string;
    code?: string;
    runId?: string;
    outputs?: Record<string, unknown>[];
  };
  expect(body.status, `${name}: ${body.code ?? ''}`).toBe('applied');
  return { runId: body.runId ?? '', outputs: body.outputs ?? [] };
}

/** A real staff member: invitation e-mail, sign-in by code, accept. */
export async function joinStaff(owner: Page, browser: Browser, base: string) {
  const email = `nhan-vien-${crypto.randomUUID()}@example.test`;
  await command(owner, base, 'identity.invite_member', {
    email,
    role: 'staff',
  });
  let link = '';
  await expect
    .poll(async () => {
      const search = await owner.request.get(`${mailpit}/api/v1/search`, {
        params: { query: `to:${email}` },
      });
      const found = (await search.json()) as { messages: { ID: string }[] };
      if (!found.messages[0]) return false;
      const message = (await (
        await owner.request.get(
          `${mailpit}/api/v1/message/${found.messages[0].ID}`,
        )
      ).json()) as { Text: string };
      link = /http[^\s]+\/invite\/[^\s]+/.exec(message.Text)?.[0] ?? '';
      return !!link;
    })
    .toBe(true);
  const viewport = owner.viewportSize();
  const context = await browser.newContext(viewport ? { viewport } : {});
  const staff = await context.newPage();
  await staff.goto(link);
  await staff
    .getByRole('button', { name: vi['auth.login.submit'], exact: true })
    .click();
  const message = await loginEmail(staff.request, email, 2);
  await staff
    .getByRole('textbox', { name: vi['auth.code.label'], exact: true })
    .fill(message.code);
  await staff
    .getByRole('button', { name: vi['auth.code.submit'], exact: true })
    .click();
  await expect(staff).toHaveURL(/\/w\//);
  return { staff, context };
}

export async function expectNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        Math.max(
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
        ) <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
}
