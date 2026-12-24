// C05-S16: sort the generated contact list in Vietnamese order, end to end
// against the real API and Postgres (vi-x-icu), at 360px and 1280px.
import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  expectNoOverflow,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const chip = (field: string, dir: 'asc' | 'desc') =>
  vi['admin.sort_chip']
    .replace('{field}', field)
    .replace(
      '{direction}',
      vi[dir === 'asc' ? 'admin.sort_asc' : 'admin.sort_desc'],
    );
const longName = `Ánh ${'Nguyễn Thị Phương Thảo '.repeat(5)}`.trim();
// 30 rows: more than one page, accented names on both sides of the page edge.
const stems = ['Đặng', 'Ấn', 'Duy', 'Anh', 'Dũng', 'Ánh'];
const names = [
  ...Array.from(
    { length: 29 },
    (_, index) =>
      `${stems[index % stems.length] ?? 'Anh'} ${String(index).padStart(2, '0')}`,
  ),
  longName,
];
const collator = new Intl.Collator('vi');

async function setup(page: Page) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name: 'Sắp xếp tên', idempotencyKey: crypto.randomUUID() },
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
    names.map((name) => ({ name: 'contacts.create_contact', input: { name } })),
  ]) {
    const response = await page.request.post(`${base}/commands`, {
      headers: jsonHeaders,
      data: { idempotencyKey: crypto.randomUUID(), commands },
    });
    expect(response.ok()).toBe(true);
  }
  return workspaceId;
}
async function openContacts(page: Page) {
  const toggle = page.getByRole('button', {
    name: vi['admin.navigation'],
    exact: true,
  });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) !== 'true'
  )
    await toggle.click();
  await page
    .getByRole('navigation', { name: vi['commands.nav.label'] })
    .getByRole('button', { name: vi['contacts.module.label'], exact: true })
    .click();
}
const titles = async (page: Page) =>
  (
    await page.locator('.collection-row .collection-title').allTextContents()
  ).map((text) => text.trim());

test('C05-S16 AC1-3: sorts contacts by name in Vietnamese order and pages without gaps', async ({
  page,
}, info) => {
  // 30 creates through the command layer plus two full sort round trips.
  test.setTimeout(180_000);
  const workspaceId = await setup(page);
  await page.goto(`/w/${workspaceId}`);
  await openContacts(page);
  await expect(page.locator('.collection-row')).toHaveCount(25);

  // AC1: the Sắp xếp menu lists only the query's sorts (name, last update).
  await page
    .getByRole('button', { name: vi['admin.sort'], exact: true })
    .click();
  const menu = page.getByRole('menu', { name: vi['admin.sort_by'] });
  await expect(menu.getByRole('menuitemradio')).toHaveCount(4);
  for (const field of [vi['contacts.field.name'], vi['admin.updated_at']])
    for (const dir of ['asc', 'desc'] as const)
      await expect(
        menu.getByRole('menuitemradio', {
          name: chip(field, dir),
          exact: true,
        }),
      ).toBeVisible();
  await expect(menu.getByText(vi['contacts.field.phone'])).toHaveCount(0);
  await menu
    .getByRole('menuitemradio', {
      name: chip(vi['contacts.field.name'], 'asc'),
      exact: true,
    })
    .click();
  await expect(
    page.getByText(chip(vi['contacts.field.name'], 'asc'), { exact: true }),
  ).toBeVisible();

  // AC2/AC3: Vietnamese order across the page edge, no duplicate or gap.
  const ascending = [...names].sort(collator.compare);
  await expect.poll(() => titles(page)).toEqual(ascending.slice(0, 25));
  await page
    .getByRole('button', { name: vi['admin.more'], exact: true })
    .click();
  await expect.poll(() => titles(page)).toEqual(ascending);
  await expect(page.getByText(longName, { exact: true })).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath('sort-asc.png'),
    fullPage: true,
  });

  // T14: from 768px the Tên column title opens Tăng dần / Giảm dần;
  // phone is not in sorts, so its title is not a control.
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await expect(
      page.getByRole('button', {
        name: vi['contacts.field.phone'],
        exact: true,
      }),
    ).toHaveCount(0);
    await page
      .getByRole('button', { name: vi['contacts.field.name'], exact: true })
      .click();
    const column = page.getByRole('menu', {
      name: vi['contacts.field.name'],
    });
    await expect(column.getByRole('menuitemradio')).toHaveCount(2);
    await expect(
      column.getByRole('menuitemradio', {
        name: chip(vi['contacts.field.name'], 'asc'),
        exact: true,
      }),
    ).toHaveAttribute('aria-checked', 'true');
    await column
      .getByRole('menuitemradio', {
        name: chip(vi['contacts.field.name'], 'desc'),
        exact: true,
      })
      .click();
    const descending = [...ascending].reverse();
    await expect.poll(() => titles(page)).toEqual(descending.slice(0, 25));
    await expectNoOverflow(page);
  }

  // Removing the sort returns to the query default with a fresh first page.
  await page
    .getByRole('button', { name: vi['admin.sort_remove'], exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: vi['admin.sort_remove'], exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.collection-row')).toHaveCount(25);
});
