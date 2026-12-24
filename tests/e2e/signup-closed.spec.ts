import { expect, test } from '@playwright/test';
import { expectNoOverflow } from './auth-helpers.js';
import { vi } from '../../apps/admin/src/i18n/vi.js';

// C15-S04 AC2: on an install signup is closed (ADR-022 §6). The e2e server
// runs in dev mode with signup open (AC6), so the API refusal is stubbed here;
// the real refusal is covered by apps/api/src/install-admin.test.ts and
// infra/selfhost/smoke.sh.
test('C15-S04 AC2: a stranger sees the invitation-only notice, not the admin email', async ({
  page,
}, info) => {
  const stranger = `${'nguoi-la-chua-duoc-moi-'.repeat(3)}abc@gmail.com`;
  const requests: string[] = [];
  await page.route('**/api/auth/login/start', async (route) => {
    requests.push(route.request().postData() ?? '');
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'SIGNUP_NOT_ALLOWED' }),
    });
  });
  await page.goto('/login');
  await page
    .getByRole('textbox', { name: vi['auth.login.email_label'], exact: true })
    .fill(stranger);
  await page
    .getByRole('button', { name: vi['auth.login.submit'], exact: true })
    .click();

  await expect(
    page.getByRole('heading', {
      name: vi['auth.allowlist.title'],
      exact: true,
    }),
  ).toBeVisible();
  const body = page.getByText(
    vi['auth.allowlist.body'].replace('{email}', stranger),
    { exact: true },
  );
  await expect(body).toBeVisible();
  // The whole address is readable: nothing clipped or pushed off screen.
  const box = await body.boundingBox();
  const viewport = page.viewportSize();
  expect(
    box && viewport && box.x >= 0 && box.x + box.width <= viewport.width,
  ).toBe(true);
  await expectNoOverflow(page);
  expect(requests).toHaveLength(1);
  await page.screenshot({
    path: info.outputPath('signup-closed.png'),
    fullPage: true,
  });

  await page
    .getByRole('button', { name: vi['auth.code.change_email'], exact: true })
    .click();
  await expect(
    page.getByRole('textbox', {
      name: vi['auth.login.email_label'],
      exact: true,
    }),
  ).toBeVisible();
});
