import { expect, test } from '@playwright/test';
import {
  expectNoOverflow,
  getSession,
  jsonHeaders,
  loginByUI,
  loginEmail,
  newEmail,
  origin,
  startLogin,
  verifyCode,
} from './auth-helpers.js';

test.describe('C01-S01 email login', () => {
  test('AC1/4/8: manual code creates a session; logout revokes it and the email cannot be reused', async ({
    page,
    browser,
  }) => {
    const email = newEmail();
    const { link, code } = await loginByUI(page, email);
    await expectNoOverflow(page);
    await page.getByRole('button', { name: 'Tài khoản', exact: true }).click();
    await page
      .getByRole('menuitem', { name: 'Đăng xuất', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Đăng nhập Kitbase', exact: true }),
    ).toBeVisible();
    expect(await getSession(page.request)).toBeNull();
    const replay = await verifyCode(page.request, email, code);
    expect(replay.ok()).toBe(false);
    const other = await browser.newContext({ baseURL: origin });
    try {
      const tab = await other.newPage();
      await tab.goto(link);
      const submit = tab.getByRole('button', {
        name: 'Đăng nhập',
        exact: true,
      });
      await expect(submit).toBeVisible();
      await submit.click();
      await expect(
        tab.getByRole('heading', {
          name: 'Liên kết này không còn dùng được',
          exact: true,
        }),
      ).toBeVisible();
      expect(await getSession(other.request)).toBeNull();
    } finally {
      await other.close();
    }
  });

  test('AC1/4: a scanner GET does not consume a link; a user can confirm it once', async ({
    page,
    request,
  }) => {
    const email = newEmail();
    await startLogin(request, email);
    const { link, code } = await loginEmail(request, email);
    const scanner = await request.get(link);
    expect(scanner.ok()).toBe(true);
    expect(scanner.headers()['referrer-policy']).toBe('no-referrer');
    expect(await getSession(request)).toBeNull();
    await page.goto(link);
    const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
    await expect(submit).toBeVisible();
    expect(await getSession(page.request)).toBeNull();
    await submit.click();
    await expect(
      page.getByRole('heading', {
        name: 'Tạo doanh nghiệp của bạn',
        exact: true,
      }),
    ).toBeVisible();
    expect((await getSession(page.request))?.user.email).toBe(email);
    expect((await verifyCode(request, email, code)).ok()).toBe(false);
  });

  test('AC5: five wrong codes invalidate even the correct code', async ({
    page,
  }) => {
    const email = newEmail();
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page
      .getByRole('button', { name: 'Gửi mã đăng nhập', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Kiểm tra email', exact: true }),
    ).toBeVisible();
    const { code } = await loginEmail(page.request, email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let attempt = 1; attempt <= 5; attempt++) {
      await page
        .getByRole('textbox', { name: 'Mã đăng nhập', exact: true })
        .fill(wrong);
      await page
        .getByRole('button', { name: 'Đăng nhập', exact: true })
        .click();
      if (attempt < 5)
        await expect(
          page.getByText(
            `Mã chưa đúng. Bạn còn ${String(5 - attempt)} lần thử.`,
            {
              exact: true,
            },
          ),
        ).toBeVisible();
    }
    await expect(
      page.getByText(
        'Bạn đã nhập sai 5 lần nên mã này bị khoá. Bấm "Gửi mã mới" để nhận mã khác.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Gửi mã mới', exact: true }),
    ).toBeVisible();
    expect((await verifyCode(page.request, email, code)).ok()).toBe(false);
    expect(await getSession(page.request)).toBeNull();
    await expectNoOverflow(page);
  });

  test('AC8: logout all requires confirmation and revokes a second independent device', async ({
    page,
    browser,
  }) => {
    // Real 60 s cooldown; the poll ends as soon as the API accepts, the margin
    // only absorbs timer starvation on a loaded machine (issue #235).
    test.setTimeout(120_000);
    const email = newEmail();
    const { link, session: firstSession } = await loginByUI(page, email);
    const second = await browser.newContext({ baseURL: origin });
    try {
      // Honor the real 60 second cooldown; do not copy the first device's cookie.
      await expect
        .poll(
          async () => {
            const response = await second.request.post(
              '/api/auth/login/start',
              {
                headers: jsonHeaders,
                data: { email },
              },
            );
            expect([200, 429]).toContain(response.status());
            return response.status();
          },
          { timeout: 90_000, intervals: [1_000] },
        )
        .toBe(200);
      const secondEmail = await loginEmail(second.request, email, 2);
      expect(
        (await verifyCode(second.request, email, secondEmail.code)).ok(),
      ).toBe(true);
      const secondSession = await getSession(second.request);
      expect(secondSession?.user.email).toBe(email);
      expect(secondSession?.session.id).not.toBe(firstSession?.session.id);
      await page
        .getByRole('button', { name: 'Tài khoản', exact: true })
        .click();
      await page
        .getByRole('menuitem', { name: 'Đăng xuất mọi thiết bị', exact: true })
        .click();
      await expect(
        page.getByRole('heading', {
          name: 'Đăng xuất mọi thiết bị?',
          exact: true,
        }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Để sau', exact: true }).click();
      expect((await getSession(second.request))?.user.email).toBe(email);
      await page
        .getByRole('button', { name: 'Tài khoản', exact: true })
        .click();
      await page
        .getByRole('menuitem', { name: 'Đăng xuất mọi thiết bị', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Đăng xuất hết', exact: true })
        .click();
      await expect(
        page.getByRole('heading', { name: 'Đăng nhập Kitbase', exact: true }),
      ).toBeVisible();
      expect(await getSession(page.request)).toBeNull();
      expect(await getSession(second.request)).toBeNull();
      await page.goto(link);
      const submit = page.getByRole('button', {
        name: 'Đăng nhập',
        exact: true,
      });
      await expect(submit).toBeVisible();
      await submit.click();
      expect(await getSession(page.request)).toBeNull();
    } finally {
      await second.close();
    }
  });

  test('A1/A2: keyboard navigation, six digit paste, cooldown and mobile layout', async ({
    page,
  }) => {
    await page.goto('/login');
    const email = newEmail();
    const input = page.getByRole('textbox', { name: 'Email', exact: true });
    await input.focus();
    await input.fill(email);
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('button', { name: 'Gửi mã đăng nhập', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    const code = page.getByRole('textbox', {
      name: 'Mã đăng nhập',
      exact: true,
    });
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(
      page.getByRole('button', { name: /Gửi lại mã sau [0-9]+ giây/ }),
    ).toBeDisabled();
    const response = await page.request.post('/api/auth/login/start', {
      headers: jsonHeaders,
      data: { email },
    });
    expect(response.status()).toBe(429);
    const { code: value } = await loginEmail(page.request, email);
    await code.fill(value);
    await expect(code).toHaveValue(value);
    await expectNoOverflow(page);
  });
  test('A5 recovery: a fresh manual code uses wrong-code feedback after an invalid link', async ({
    page,
  }) => {
    // Isolate UI recovery: API security/expiry are covered by real integration tests.
    await page.route('**/api/auth/get-session', (route) =>
      route.fulfill({ json: null }),
    );
    await page.route('**/api/auth/sign-in/email-otp', (route) =>
      route.fulfill({ status: 400, json: { code: 'INVALID_OTP' } }),
    );
    await page.goto('/login/verify?email=qa%40example.com&code=123456');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Liên kết này không còn dùng được',
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Nhận liên kết mới', exact: true })
      .click();
    await page.route('**/api/auth/login/start', (route) =>
      route.fulfill({ json: { ok: true, resendAt: Date.now() + 60_000 } }),
    );
    await page
      .getByRole('button', { name: 'Gửi mã đăng nhập', exact: true })
      .click();
    await page
      .getByRole('textbox', { name: 'Mã đăng nhập', exact: true })
      .fill('000000');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(
      page.getByText('Mã chưa đúng. Bạn còn 4 lần thử.', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Mã đăng nhập', exact: true }),
    ).toBeEnabled();
  });
});
