// C05-S15: grid table, view bar and Cột menu on the generated admin,
// against the real API and Postgres. Grid parts run from 768px only.
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

async function setup(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Bảng lưới', idempotencyKey: crypto.randomUUID() },
  });
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  for (const commands of [
    [
      {
        name: 'platform.install_kit',
        input: { kitId: 'starter', version: '1.0.0' },
      },
    ],
    [
      {
        name: 'contacts.create_contact',
        input: { name: 'Lê Văn Cột', phone: '0901234567', note: 'Ghi chú ẩn' },
      },
      { name: 'tasks.create_task', input: { title: 'Gọi khách' } },
    ],
  ]) {
    const response = await page.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
  }
  return workspaceId;
}
const heads = (page: Page) =>
  page.locator('.collection-table-head > span').allTextContents();
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;

test('C05-S15 AC1-4: grid, resize and Cột menu persist in this browser', async ({
  page,
}) => {
  test.skip(!wide(page), 'Bảng lưới chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const row = page.locator('.collection-row').first();
  await expect(row).toBeVisible();

  // AC1: icons on heads, sticky head and first column, scroll inside the frame.
  await expect(
    page.locator('.collection-table-head .field-kind-icon'),
  ).toHaveCount(3);
  expect(
    await page
      .locator('.collection-table-head')
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');
  expect(
    await row
      .locator('span')
      .first()
      .evaluate((element) => getComputedStyle(element).position),
  ).toBe('sticky');

  // AC2: keyboard resize, kept after reload; unknown saved columns ignored.
  const handle = page.getByRole('separator', {
    name: vi['admin.resize_column'].replace(
      '{field}',
      vi['contacts.field.phone'],
    ),
  });
  const before = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus();
  await handle.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', String(before + 16));
  await page.reload();
  await expect(
    page.getByRole('separator', {
      name: vi['admin.resize_column'].replace(
        '{field}',
        vi['contacts.field.phone'],
      ),
    }),
  ).toHaveAttribute('aria-valuenow', String(before + 16));
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('kitbase.grid/'))
        localStorage.setItem(
          key,
          JSON.stringify({
            widths: { gone: 300, phone: 5 },
            order: ['gone', 'email'],
            hidden: ['also_gone', 'note'],
          }),
        );
  });
  await page.reload();
  await expect(page.locator('.collection-row').first()).toBeVisible();
  expect(await heads(page)).toHaveLength(3);
  await expect(
    page.getByRole('separator', {
      name: vi['admin.resize_column'].replace(
        '{field}',
        vi['contacts.field.phone'],
      ),
    }),
  ).toHaveAttribute('aria-valuenow', '80');

  // AC4: hide, reorder by keyboard with the position announced, reset.
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: vi['admin.columns_title'] });
  await expect(dialog.getByText(vi['admin.column_fixed'])).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: vi['contacts.field.note'] }),
  ).not.toBeChecked();
  await dialog
    .getByRole('checkbox', { name: vi['contacts.field.note'] })
    .check();
  await dialog
    .getByRole('checkbox', { name: new RegExp(vi['contacts.field.phone']) })
    .uncheck();
  const handleOf = (name: string) =>
    dialog.getByRole('button', {
      name: vi['admin.column_drag'].replace('{name}', name),
    });
  await handleOf(vi['contacts.field.note']).focus();
  await handleOf(vi['contacts.field.note']).press('ArrowUp');
  await expect(
    dialog.getByText(
      vi['admin.column_moved']
        .replace('{name}', vi['contacts.field.note'])
        .replace('{n}', '2'),
    ),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect
    .poll(async () => (await heads(page)).map((text) => text.trim()))
    .toEqual([
      vi['contacts.field.name'],
      vi['contacts.field.note'],
      vi['contacts.field.email'],
    ]);
  await expect(page.locator('.collection-row').first()).toContainText(
    'Ghi chú ẩn',
  );
  await page.reload();
  await expect(page.locator('.collection-table-head > span')).toHaveCount(3);
  await page
    .getByRole('button', { name: vi['admin.columns'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['admin.columns_reset'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['common.close'], exact: true })
    .click();
  await expect(
    page.locator('.collection-table-head .field-kind-icon'),
  ).toHaveCount(3);
  await expect(page.locator('.collection-row').first()).not.toContainText(
    'Ghi chú ẩn',
  );
  await expectNoOverflow(page);

  // AC7: no selection column, no "Đã chọn" bar.
  await expect(
    page.locator('.collection-page input[type=checkbox]'),
  ).toHaveCount(0);
});

test('C05-S15 AC3, AC5: view bar, URL carries view and sort but not the search', async ({
  page,
}) => {
  const workspaceId = await setup(page);

  // Contacts has only "Tất cả": plain text with the total, no menu.
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  const bar = page.getByRole('group', { name: vi['admin.views'] });
  await expect(bar.getByText(vi['admin.all'])).toBeVisible();
  await expect(bar.getByText('1', { exact: true })).toBeVisible();
  await expect(
    bar.getByRole('button', { name: new RegExp(vi['admin.all']) }),
  ).toHaveCount(0);

  // A search term never reaches the URL.
  await page.getByLabel(vi['admin.search'], { exact: true }).fill('Lê Văn');
  await page.waitForTimeout(500);
  expect(page.url()).not.toContain('L%C3%AA');
  expect(page.url()).not.toContain('q=');

  // Tasks: menu of Tất cả / Của tôi / Trễ hạn.
  await page.goto(`/w/${workspaceId}/collections/tasks.task`);
  await bar.getByRole('button', { name: new RegExp(vi['admin.all']) }).click();
  const menu = page.getByRole('menu', { name: vi['admin.views'] });
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    vi['admin.all'],
    vi['admin.mine'],
    vi['tasks.due.overdue'],
  ]);
  await menu
    .getByRole('menuitemradio', { name: vi['tasks.due.overdue'] })
    .click();
  await expect.poll(() => page.url()).toContain('view=overdue');

  // The copied URL opens the same view in another tab.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(
    other
      .getByRole('group', { name: vi['admin.views'] })
      .getByRole('button', { name: new RegExp(vi['tasks.due.overdue']) }),
  ).toBeVisible();
  await expectNoOverflow(other);
});
