import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

export const origin = 'http://127.0.0.1:5174';
export const mailpit = process.env.E2E_MAILPIT_URL ?? 'http://127.0.0.1:8026';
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
      { message: 'One login email must reach Mailpit', timeout: 10_000 },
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
  const submit = async () => {
    const response = page.waitForResponse(
      (result) =>
        new URL(result.url()).pathname === '/api/auth/sign-in/email-otp' &&
        result.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    return response;
  };
  let response = await submit();
  if (response.status() === 429) {
    // All e2e clients share one API/IP. Respect the real OTP budget rather than
    // disabling it; Better Auth may omit Retry-After, so use its 60s window.
    const retryAfter = response.headers()['retry-after'];
    const delay = (retryAfter ? Number(retryAfter) : 60) * 1000;
    expect(Number.isFinite(delay) && delay > 0 && delay <= 60_000).toBe(true);
    test.setTimeout(test.info().timeout + delay);
    await page.waitForTimeout(delay);
    response = await submit();
  }
  expect(response.status(), 'The real OTP sign-in must succeed').toBe(200);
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
