// C05-S17: quick-view panel on the generated admin, against the real API and
// Postgres. The panel exists from 768px; below it a row still opens the page.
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
    data: { name: 'Xem nhanh', idempotencyKey: crypto.randomUUID() },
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
        input: { name: 'Lê Văn Xem Nhanh', phone: '0901234567' },
      },
      {
        name: 'contacts.create_contact',
        input: { name: 'Trần Thị Thứ Hai', phone: '0907654321' },
      },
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
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
const panel = (page: Page) =>
  page.getByRole('complementary', {
    name: vi['admin.quick_view'].replace('{name}', '').trim(),
  });
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

test('C05-S17 AC1-4: name cell opens the panel, switch, close, full page and back', async ({
  page,
}) => {
  test.skip(!wide(page), 'Xem nhanh chỉ từ 768px');
  const workspaceId = await setup(page);
  const list = `/w/${workspaceId}/collections/contacts.contact`;
  await page.goto(list);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(2);

  // AC1 + AC4: one read request for the record, id only on the URL.
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/queries') && request.method() === 'POST')
      reads.push(request.postData() ?? '');
  });
  const first = rows.filter({ hasText: 'Lê Văn Xem Nhanh' });
  await first.locator('.collection-title').click();
  await expect(panel(page)).toBeVisible();
  await expect(
    panel(page).getByRole('heading', { name: 'Lê Văn Xem Nhanh' }),
  ).toBeVisible();
  expect(reads.filter((body) => body.includes('"ids"'))).toHaveLength(1);
  await expect(page).toHaveURL(new RegExp(`\\?open=${uuid.source}$`));
  expect(page.url()).not.toContain('Xem');
  await expect(rows).toHaveCount(2);
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    const table = await page.locator('.collection-grid').boundingBox();
    const side = await panel(page).boundingBox();
    expect((table?.x ?? 0) + (table?.width ?? 0)).toBeLessThanOrEqual(
      side?.x ?? 0,
    );
  }

  // AC2: another name replaces the panel content; Esc closes, focus returns.
  await rows
    .filter({ hasText: 'Trần Thị Thứ Hai' })
    .locator('.collection-title')
    .click();
  await expect(
    panel(page).getByRole('heading', { name: 'Trần Thị Thứ Hai' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/open=/);
  // Focus returns to the name cell (the cell of an editable grid, C05-S18).
  await expect(
    page.locator('[data-row-id]').filter({ hasText: 'Trần Thị Thứ Hai' }),
  ).toBeFocused();
  // Enter on the focused name cell opens it again.
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await panel(page)
    .getByRole('button', { name: vi['admin.close_quick_view'] })
    .click();
  await expect(panel(page)).toHaveCount(0);

  // AC3: full page, then Về danh sách restores the list with the panel open.
  await first.locator('.collection-title').click();
  await page
    .getByRole('button', { name: vi['admin.open_full'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`${list}/${uuid.source}$`));
  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`${list}\\?open=${uuid.source}$`));
  await expect(panel(page)).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expectNoOverflow(page);
});

test('C05-S17 AC6: an unknown record in the URL shows a notice, the table stays', async ({
  page,
}) => {
  test.skip(!wide(page), 'Xem nhanh chỉ từ 768px');
  const workspaceId = await setup(page);
  await page.goto(
    `/w/${workspaceId}/collections/contacts.contact?open=00000000-0000-4000-8000-000000000099`,
  );
  await expect(
    panel(page).getByRole('heading', { name: vi['admin.missing'] }),
  ).toBeVisible();
  await expect(page.locator('.collection-row')).toHaveCount(2);
});

test('C05-S17: below 768px a row opens the page, no panel', async ({
  page,
}) => {
  test.skip(wide(page), 'Chỉ điện thoại');
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}/collections/contacts.contact`);
  await page
    .locator('.collection-row')
    .filter({ hasText: 'Lê Văn Xem Nhanh' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/contacts.contact/${uuid.source}$`));
  await expect(panel(page)).toHaveCount(0);
  await expectNoOverflow(page);
});
