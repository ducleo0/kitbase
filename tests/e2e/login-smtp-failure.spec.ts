import { expect, test } from '@playwright/test';
import { expectNoOverflow, newEmail } from './auth-helpers.js';

// C15-S03 AC7: when the customer's SMTP fails the API answers
// EMAIL_SEND_FAILED (apps/api/src/auth.test.ts proves that with a failing
// mailer). Here the screen shows the existing message and a second try works.
test('C15-S03 AC7: a login email that could not be sent can be requested again', async ({
  page,
}) => {
  const email = newEmail();
  let failed = 0;
  await page.route('**/api/auth/login/start', async (route) => {
    if (failed > 0) return route.continue();
    failed += 1;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'EMAIL_SEND_FAILED' }),
    });
  });
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  const submit = page.getByRole('button', {
    name: 'Gửi mã đăng nhập',
    exact: true,
  });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Thử lại');
  await expect(
    page.getByRole('heading', { name: 'Kiểm tra email', exact: true }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  await submit.click();
  await expect(
    page.getByRole('heading', { name: 'Kiểm tra email', exact: true }),
  ).toBeVisible();
  expect(failed).toBe(1);
});
