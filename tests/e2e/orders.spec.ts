// K01-S06: orders on the generated admin with the sales kit, end to end
// against the real API and database. Owner creates a two-variant product,
// creates an order with the item picker at 360px, finds it on the list,
// filters and searches, edits a line; another case undoes a new order; staff
// create an order without seeing cost.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { salesKit } from '../../packages/kits/sales/manifest.js';
import {
  command,
  expectNoOverflow,
  joinStaff,
  jsonHeaders,
  loginByUI,
  newEmail,
} from './auth-helpers.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

async function query(page: Page, base: string, name: string, input: object) {
  const response = await page.request.post(`${base}/queries`, {
    headers: jsonHeaders,
    data: { queries: [{ name, input }] },
  });
  expect(response.ok(), name).toBe(true);
  const body = (await response.json()) as {
    results: { ok: boolean; code?: string; data?: unknown }[];
  };
  const first = body.results[0];
  expect(first?.ok, `${name}: ${first?.code ?? ''}`).toBe(true);
  return first?.data;
}

async function ownerWorkspace(page: Page, name: string) {
  await loginByUI(page, newEmail());
  const created = await page.request.post('/api/workspaces', {
    headers: jsonHeaders,
    data: { name, idempotencyKey: crypto.randomUUID() },
  });
  expect(created.ok()).toBe(true);
  const { workspaceId } = (await created.json()) as { workspaceId: string };
  const base = `/api/w/${workspaceId}`;
  await command(page, base, 'platform.install_kit', {
    kitId: 'sales',
    version: salesKit.version,
  });
  return { workspaceId, base };
}

/** A product with two 150,000đ variants and their own SKUs. */
async function productWithVariants(
  page: Page,
  base: string,
  name: string,
  values: [string, string],
  skus: [string, string],
  cost?: number,
) {
  const created = await command(page, base, 'catalog.create_product', {
    name,
    price: 150_000,
    ...(cost === undefined ? {} : { cost }),
  });
  const productId = (created.outputs[0] as { productId?: string }).productId;
  if (!productId) throw new Error('Missing productId');
  const options = await command(page, base, 'catalog.set_product_options', {
    productId,
    options: [{ name: 'Màu', values }],
  });
  const variantIds =
    (options.outputs[0] as { variantIds?: string[] }).variantIds ?? [];
  if (variantIds.length !== 2) throw new Error('Missing variants');
  for (const [index, variantId] of variantIds.entries()) {
    const sku = skus[index];
    if (!sku) throw new Error('Missing sku');
    await command(page, base, 'catalog.update_variant', { variantId, sku });
  }
  const resolved = (await query(page, base, 'catalog.resolve_variants', {
    ids: variantIds,
  })) as { items: { id: string; displayName: string }[] };
  return {
    productId,
    variantIds,
    names: Object.fromEntries(
      resolved.items.map((item) => [item.id, item.displayName]),
    ) as Record<string, string>,
  };
}

const navigation = (page: Page) =>
  page.getByRole('navigation', { name: vi['commands.nav.label'] });
/** On a phone the navigation sits behind a toggle. */
async function showNav(page: Page) {
  const toggle = page.getByRole('button', {
    name: vi['admin.navigation'],
    exact: true,
  });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) !== 'true'
  )
    await toggle.click();
}
async function openNav(page: Page, label: string) {
  await showNav(page);
  await navigation(page)
    .getByRole('button', { name: label, exact: true })
    .click();
}

const lineCards = (page: Page) => page.locator('.record-line');
const total = (page: Page) =>
  page.locator('.record-quote [data-quote="total"] dd');
const pickRow = (dialog: Locator, title: string) =>
  dialog.locator('.line-pick-row').filter({ hasText: title });
const submitPicker = (dialog: Locator, n: number) =>
  dialog.getByRole('button', {
    name: fill(vi['orders.pick_submit'], { n: String(n) }),
  });
async function openPicker(page: Page) {
  await page
    .locator('.record-lines-add')
    .getByRole('button', { name: vi['orders.pick_items'], exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: vi['orders.pick_items'] });
  await expect(dialog).toBeVisible();
  return dialog;
}
const detailValue = (page: Page, label: string) =>
  page
    .locator('.record-detail dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

test('K01-S06 AC1, AC3, AC9, AC10, AC11: owner creates an order with the picker, finds it on the list, filters, searches and edits it', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm áo thun');
  const product = await productWithVariants(
    page,
    base,
    'Áo thun',
    ['Đen', 'Trắng'],
    ['AT-DEN', 'AT-TRANG'],
  );
  const [firstId, secondId] = product.variantIds;
  const firstName = product.names[firstId ?? ''] ?? '';
  const secondName = product.names[secondId ?? ''] ?? '';

  await page.goto(`/w/${workspaceId}`);
  await openNav(page, vi['orders.module.label']);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: vi['orders.module.label'],
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.collection-row')).toHaveCount(0);
  await page
    .getByRole('button', { name: vi['orders.create'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: vi['orders.create'],
      exact: true,
    }),
  ).toBeVisible();

  const dialog = await openPicker(page);
  const search = dialog.getByRole('searchbox');
  // Search by name without diacritics: both variants show.
  await search.fill('ao thun');
  await expect(dialog.locator('.line-pick-row')).toHaveCount(2);
  await expect(pickRow(dialog, firstName)).toBeVisible();
  await expect(pickRow(dialog, secondName)).toBeVisible();
  // Search by SKU: only B matches.
  await search.fill('AT-TRANG');
  await expect(dialog.locator('.line-pick-row')).toHaveCount(1);
  await expect(pickRow(dialog, secondName)).toBeVisible();
  await expect(
    pickRow(dialog, secondName).locator('.line-pick-code'),
  ).toHaveText('AT-TRANG');
  // Back to the name search, then tap A twice and B once.
  await search.fill('ao thun');
  await expect(dialog.locator('.line-pick-row')).toHaveCount(2);
  await pickRow(dialog, firstName).click();
  await pickRow(dialog, firstName).click();
  await expect(pickRow(dialog, firstName)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    pickRow(dialog, firstName).locator('.line-pick-count'),
  ).toHaveText('2');
  await pickRow(dialog, secondName).click();
  await expect(
    pickRow(dialog, secondName).locator('.line-pick-count'),
  ).toHaveText('1');
  await expect(dialog.locator('[aria-live="polite"]')).toHaveText(
    fill(vi['orders.picked'], { n: '1' }),
  );
  await expect(submitPicker(dialog, 3)).not.toHaveAttribute('aria-disabled');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`orders-picker-${info.project.name}.png`),
    fullPage: true,
  });
  await submitPicker(dialog, 3).click();
  await expect(dialog).toBeHidden();

  await expect(lineCards(page)).toHaveCount(2);
  const firstLine = lineCards(page).nth(0);
  const secondLine = lineCards(page).nth(1);
  await expect(firstLine.locator('.record-line-item')).toHaveText(firstName);
  await expect(firstLine.locator('[data-field="quantity"] input')).toHaveValue(
    '2',
  );
  await expect(firstLine.locator('[data-field="unitPrice"] input')).toHaveValue(
    '150.000',
  );
  await expect(secondLine.locator('.record-line-item')).toHaveText(secondName);
  await expect(secondLine.locator('[data-field="quantity"] input')).toHaveValue(
    '1',
  );
  await expect(
    secondLine.locator('[data-field="unitPrice"] input'),
  ).toHaveValue('150.000');
  await expect(total(page)).toHaveText('450.000\u00a0₫');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`orders-create-${info.project.name}.png`),
    fullPage: true,
  });

  await page
    .getByRole('button', { name: vi['orders.create'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/orders\\.sales_order/[0-9a-f-]+$`),
  );
  const orderId =
    /\/collections\/orders\.sales_order\/([^/]+)$/.exec(page.url())?.[1] ?? '';
  if (!orderId) throw new Error('Missing order id');
  const toast = page.locator('.record-toast');
  await expect(toast).toContainText(
    fill(vi['orders.done.created'], { code: 'DH000001' }),
  );
  await expect(
    toast.getByRole('button', { name: vi['admin.undo'], exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'DH000001',
      exact: true,
    }),
  ).toBeVisible();
  await expect(detailValue(page, vi['orders.field.total'])).toHaveText(
    '450.000\u00a0₫',
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`orders-detail-${info.project.name}.png`),
    fullPage: true,
  });

  await page
    .getByRole('button', { name: vi['admin.back'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/orders\\.sales_order$`),
  );
  const row = page.locator('.collection-row').filter({ hasText: 'DH000001' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(vi['orders.buyer.walk_in']);
  await expect(row).toContainText(vi['orders.payment.unpaid']);
  await expect(row).toContainText(vi['orders.status.new']);
  await expect(row).toContainText('450.000\u00a0₫');

  // Filter by payment: only Chưa thanh toán holds the new order.
  const chips = page.locator('.collection-filters');
  const paid = chips.getByRole('button', {
    name: vi['orders.payment.paid'],
    exact: true,
  });
  await paid.click();
  await expect(paid).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.collection-row')).toHaveCount(0);
  const unpaid = chips.getByRole('button', {
    name: vi['orders.payment.unpaid'],
    exact: true,
  });
  await unpaid.click();
  await expect(unpaid).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveCount(1);

  // Search by order code.
  const listSearch = page.getByRole('textbox', {
    name: vi['admin.search'],
    exact: true,
  });
  await listSearch.fill('DH000001');
  await expect(page.locator('.collection-row')).toHaveCount(1);
  await expect(
    page.locator('.collection-row').filter({ hasText: 'DH000001' }),
  ).toHaveCount(1);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`orders-list-${info.project.name}.png`),
    fullPage: true,
  });

  // Edit the order: change quantity and unit price of the first line.
  await page.goto(
    `/w/${workspaceId}/collections/orders.sales_order/${orderId}/edit`,
  );
  await expect(lineCards(page)).toHaveCount(2);
  const editLine = lineCards(page).filter({ hasText: firstName });
  const quantity = editLine.locator('[data-field="quantity"] input');
  await expect(quantity).toHaveValue('2');
  await quantity.fill('3');
  await editLine.locator('[data-field="unitPrice"] input').fill('140000');
  await expect(total(page)).toHaveText('570.000\u00a0₫');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`orders-edit-${info.project.name}.png`),
    fullPage: true,
  });
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/orders\\.sales_order/${orderId}$`),
  );
  await expect(page.locator('.record-toast')).toContainText(
    fill(vi['orders.done.saved'], { code: 'DH000001' }),
  );
  await expect(detailValue(page, vi['orders.field.total'])).toHaveText(
    '570.000\u00a0₫',
  );
  await expectNoOverflow(page);
});

test('K01-S06 AC8: undoing a new order removes it from the list', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm hoàn tác');
  const product = await productWithVariants(
    page,
    base,
    'Áo thun',
    ['Đen', 'Trắng'],
    ['AT-DEN', 'AT-TRANG'],
  );
  const firstId = product.variantIds[0] ?? '';
  const firstName = product.names[firstId] ?? '';

  await page.goto(`/w/${workspaceId}/collections/orders.sales_order/new`);
  const dialog = await openPicker(page);
  await expect(pickRow(dialog, firstName)).toBeVisible();
  await pickRow(dialog, firstName).click();
  await submitPicker(dialog, 1).click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole('button', { name: vi['orders.create'], exact: true })
    .click();
  const toast = page.locator('.record-toast');
  await expect(toast).toContainText(
    fill(vi['orders.done.created'], { code: 'DH000001' }),
  );
  await toast
    .getByRole('button', { name: vi['admin.undo'], exact: true })
    .click();
  await expect(toast).toContainText(vi['admin.undone']);
  await expect(page).toHaveURL(
    new RegExp(`/collections/orders\\.sales_order$`),
  );
  await expect(page.locator('.collection-row')).toHaveCount(0);
  await expect(page.getByText('DH000001')).toHaveCount(0);
  const remaining = (await query(page, base, 'orders.search_orders', {})) as {
    items: unknown[];
  };
  expect(remaining.items).toEqual([]);
  await expectNoOverflow(page);
});

test('K01-S06 AC12: staff create an order and never see cost', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const { workspaceId, base } = await ownerWorkspace(page, 'Tiệm nhân viên');
  const product = await productWithVariants(
    page,
    base,
    'Áo thun',
    ['Đen', 'Trắng'],
    ['AT-DEN', 'AT-TRANG'],
    80_000,
  );
  const firstId = product.variantIds[0] ?? '';
  const firstName = product.names[firstId] ?? '';
  const { staff, context } = await joinStaff(page, browser, base);
  try {
    await staff.goto(`/w/${workspaceId}`);
    await openNav(staff, vi['orders.module.label']);
    await expect(
      staff.getByRole('heading', {
        level: 1,
        name: vi['orders.module.label'],
        exact: true,
      }),
    ).toBeVisible();
    await expect(staff.getByText(vi['catalog.field.cost'])).toHaveCount(0);
    await expect(staff.getByText('80.000\u00a0₫')).toHaveCount(0);
    await staff
      .getByRole('button', { name: vi['orders.create'], exact: true })
      .click();
    const dialog = await openPicker(staff);
    await expect(pickRow(dialog, firstName)).toBeVisible();
    await expect(
      pickRow(dialog, firstName).locator('[data-column="price"]'),
    ).toHaveText('150.000\u00a0₫');
    await expect(dialog.getByText(vi['catalog.field.cost'])).toHaveCount(0);
    await expect(dialog.getByText('80.000\u00a0₫')).toHaveCount(0);
    await pickRow(dialog, firstName).click();
    await submitPicker(dialog, 1).click();
    await expect(dialog).toBeHidden();
    await expect(total(staff)).toHaveText('150.000\u00a0₫');
    await expect(staff.getByText(vi['catalog.field.cost'])).toHaveCount(0);
    await expect(staff.getByText('80.000\u00a0₫')).toHaveCount(0);
    await staff
      .getByRole('button', { name: vi['orders.create'], exact: true })
      .click();
    await expect(staff.locator('.record-toast')).toContainText(
      fill(vi['orders.done.created'], { code: 'DH000001' }),
    );
    await expect(
      staff.getByRole('heading', {
        level: 1,
        name: 'DH000001',
        exact: true,
      }),
    ).toBeVisible();
    await expect(staff.getByText(vi['catalog.field.cost'])).toHaveCount(0);
    await expect(staff.getByText('80.000\u00a0₫')).toHaveCount(0);
    await expectNoOverflow(staff);
  } finally {
    await context.close();
  }
});
