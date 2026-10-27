import { expect, test } from '@playwright/test';
import { loginByUI, newEmail } from './auth-helpers.js';

test('QA S04: invalid email, keyboard menu and long email fit the invite surfaces', async ({
  page,
}, testInfo) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', { name: 'Tên doanh nghiệp', exact: true })
    .fill('Doanh nghiệp QA 🌿');
  await page
    .getByRole('button', { name: 'Tạo doanh nghiệp', exact: true })
    .click();
  await page.getByRole('button', { name: 'Thành viên', exact: true }).click();
  const invite = page.getByRole('button', {
    name: 'Mời thành viên',
    exact: true,
  });
  await invite.click();
  const email = page.getByRole('textbox', {
    name: 'Email người được mời',
    exact: true,
  });
  await expect(email).toBeFocused();
  for (const invalid of ['', 'lan🌿@example.test', 'không-phải-email']) {
    await email.fill(invalid);
    await page
      .getByRole('button', { name: 'Gửi lời mời', exact: true })
      .click();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toBeVisible();
  }
  // Every label is within RFC DNS limits and the local part is below 64 bytes.
  const longEmail = `${'l'.repeat(60)}@${'a'.repeat(60)}.${'b'.repeat(60)}.test`;
  await email.fill(longEmail);
  await page.getByRole('button', { name: 'Gửi lời mời', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const toast = page.getByRole('status');
  await expect(toast).toContainText(longEmail);
  await page.screenshot({
    path: testInfo.outputPath('qa-long-email-toast.png'),
    fullPage: true,
  });
  expect
    .soft(
      await toast.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
      'Long email must fit the success toast',
    )
    .toBe(true);
  const actions = page.getByRole('button', {
    name: `Thao tác với lời mời gửi ${longEmail}`,
    exact: true,
  });
  await actions.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('menuitem', { name: 'Gửi lại', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('menuitem', { name: 'Huỷ lời mời', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(longEmail);
  await page.screenshot({
    path: testInfo.outputPath('qa-long-email-revoke.png'),
    fullPage: true,
  });
  expect
    .soft(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
      'Long email must fit the revoke confirmation',
    )
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(actions).toBeVisible();
});
