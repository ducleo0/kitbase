import { expect, test } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { loginByUI, newEmail } from './auth-helpers.js';

test('C06-S08 moves keyboard focus into the draft after preview navigation', async ({
  page,
}) => {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill('Kiểm tra bàn phím');
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['workspace.home.open_apps'], exact: true })
    .click();
  // K01-S03: two kits are offered; take the starter card's action.
  const preview = page
    .getByRole('region', { name: vi['kits.starter.name'], exact: true })
    .getByRole('button', { name: vi['apps.kit.preview'], exact: true });
  await preview.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', {
      name: vi['commands.draft.title'],
      exact: true,
    }),
  ).toBeVisible();
  // C06 flow: screen changes put focus in the content so keyboard and screen
  // reader users receive the draft before reaching its approval actions.
  await expect(page.locator('main:focus, main :focus')).toHaveCount(1);
});
