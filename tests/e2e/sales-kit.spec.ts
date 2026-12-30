// K01-S03: install kit "Quản lý bán hàng" from the Ứng dụng screen (C06
// pattern) against the real API and database, then check the navigation at
// 1280px and 360px. Also the one-kit rule when another kit was installed
// after the screen loaded.
import { expect, test, type Page } from '@playwright/test';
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

const longName =
  'Tiệm quần áo Lan Anh chi nhánh đường Nguyễn Thị Minh Khai quận Ba';
const copy = vi as Readonly<Record<string, string>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const salesName = vi['kits.sales.name'];
const salesCard = (page: Page) =>
  page.getByRole('region', { name: salesName, exact: true });

async function openApplications(page: Page) {
  await loginByUI(page, newEmail());
  await page
    .getByRole('textbox', {
      name: vi['workspace.create.name_label'],
      exact: true,
    })
    .fill(longName);
  await page
    .getByRole('button', { name: vi['workspace.create.submit'], exact: true })
    .click();
  await page
    .getByRole('button', { name: vi['workspace.home.open_apps'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: salesName, exact: true }),
  ).toBeVisible();
  const workspaceId = /\/w\/([^/]+)/.exec(page.url())?.[1];
  if (!workspaceId) throw new Error('Missing workspace');
  return `/api/w/${workspaceId}`;
}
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
const navigation = (page: Page) =>
  page.getByRole('navigation', { name: vi['commands.nav.label'] });
async function openNav(page: Page, label: string) {
  await showNav(page);
  await navigation(page)
    .getByRole('button', { name: label, exact: true })
    .click();
}

test('K01-S03 AC1, AC7: owner previews and installs the sales kit, then sees its modules with icons', async ({
  page,
}, info) => {
  await openApplications(page);
  // #324: Khởi đầu leads the card list; the others keep the API order.
  await expect(page.locator('.apps-card > header > h2')).toHaveText([
    vi['kits.starter.name'],
    salesName,
  ]);
  const card = salesCard(page);
  await expect(
    card.getByText(vi['kits.sales.summary'], { exact: true }),
  ).toBeVisible();
  for (const key of [
    'catalog.module.summary',
    'inventory.module.summary',
    'orders.module.summary',
    'contacts.module.summary',
    'tasks.module.summary',
  ])
    await expect(
      card.getByText(copy[key] ?? key, { exact: true }),
    ).toBeVisible();
  await expect(
    card.getByText(
      fill(vi['apps.module.staff_can'], {
        permissions: vi['permissions.catalog.view'],
      }),
      { exact: true },
    ),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`sales-kit-available-${info.project.name}.png`),
    fullPage: true,
  });

  await card
    .getByRole('button', { name: vi['apps.kit.preview'], exact: true })
    .click();
  const approve = page.getByRole('button', {
    name: fill(vi['apps.draft.approve'], { kit: salesName }),
    exact: true,
  });
  await expect(approve).toBeVisible();
  // Draft rows: the kit, each module (Chưa cài → Đang bật), staff grants.
  const row = (label: string) =>
    page.locator('.apps-diff').filter({
      has: page.getByRole('heading', { name: label, exact: true }),
    });
  await expect(
    row(vi['apps.draft.field_kit']).getByText(salesName, { exact: true }),
  ).toBeVisible();
  for (const key of [
    'catalog.module.label',
    'inventory.module.label',
    'orders.module.label',
    'contacts.module.label',
    'tasks.module.label',
  ]) {
    await expect(
      row(copy[key] ?? key).getByText(vi['apps.module.not_installed'], {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      row(copy[key] ?? key).getByText(vi['apps.module.enabled'], {
        exact: true,
      }),
    ).toBeVisible();
  }
  await expect(
    row(vi['apps.draft.field_staff']).getByText(
      [
        // Grants follow module registry order, not the kit's listing.
        'permissions.catalog.view',
        'permissions.contacts.view',
        'permissions.contacts.edit',
        'permissions.inventory.view',
        'permissions.orders.view',
        'permissions.orders.edit',
        'permissions.tasks.view',
        'permissions.tasks.edit',
      ]
        .map((key) => copy[key] ?? key)
        .join(', '),
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    row(vi['apps.draft.field_staff']).getByText(vi['permissions.catalog.edit']),
  ).toHaveCount(0);
  await expect(
    row(vi['apps.draft.field_staff']).getByText(
      vi['permissions.inventory.adjust'],
    ),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`sales-kit-draft-${info.project.name}.png`),
    fullPage: true,
  });

  await approve.click();
  await expect(
    page.getByRole('heading', {
      name: fill(vi['apps.installed_toast'], { kit: salesName }),
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(`✓ ${vi['apps.module.enabled']}`, { exact: true }),
  ).toHaveCount(5);
  // Only the installed kit remains on the screen.
  await expect(
    page.getByRole('heading', { name: vi['kits.starter.name'], exact: true }),
  ).toHaveCount(0);

  await page.reload();
  await showNav(page);
  const nav = page.getByRole('navigation', { name: vi['commands.nav.label'] });
  for (const [key, icon] of [
    ['orders.module.label', 'receipt'],
    ['catalog.product', 'shopping-bag'],
    ['catalog.category', 'shopping-bag'],
    ['contacts.module.label', 'contact-round'],
    ['tasks.module.label', 'list-checks'],
  ] as const) {
    const button = nav.getByRole('button', { name: vi[key], exact: true });
    await expect(button).toBeVisible();
    await expect(button.locator(`svg[data-icon="${icon}"]`)).toHaveCount(1);
  }
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`sales-kit-nav-${info.project.name}.png`),
    fullPage: true,
  });
});

test('K01-S03 AC2: a kit installed in another session blocks the sales kit preview', async ({
  page,
}) => {
  const base = await openApplications(page);
  const installed = await page.request.post(`${base}/commands`, {
    headers: jsonHeaders,
    data: {
      commands: [
        {
          name: 'platform.install_kit',
          input: { kitId: 'starter', version: '1.0.0' },
        },
      ],
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(installed.ok()).toBe(true);
  await salesCard(page)
    .getByRole('button', { name: vi['apps.kit.preview'], exact: true })
    .click();
  await expect(
    page.getByText(vi['kits.sales.error.has_kit'], { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: fill(vi['apps.draft.approve'], { kit: salesName }),
      exact: true,
    }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  await page
    .getByRole('button', { name: vi['apps.view_installed'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: vi['kits.starter.name'], exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: salesName, exact: true }),
  ).toHaveCount(0);
});

test('K01 #324: a sales kit installed in another session blocks the starter kit preview', async ({
  page,
}) => {
  const base = await openApplications(page);
  await command(page, base, 'platform.install_kit', {
    kitId: 'sales',
    version: salesKit.version,
  });
  await page
    .getByRole('region', { name: vi['kits.starter.name'], exact: true })
    .getByRole('button', { name: vi['apps.kit.preview'], exact: true })
    .click();
  await expect(
    page.getByText(vi['kits.starter.error.has_kit'], { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: fill(vi['apps.draft.approve'], { kit: vi['kits.starter.name'] }),
      exact: true,
    }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  await page
    .getByRole('button', { name: vi['apps.view_installed'], exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: salesName, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: vi['kits.starter.name'], exact: true }),
  ).toHaveCount(0);
});

test('K01 #324: sales kit staff see products without Giá vốn, add or edit', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const base = await openApplications(page);
  const workspaceId = base.split('/').at(-1);
  if (!workspaceId) throw new Error('Missing workspace');
  await command(page, base, 'platform.install_kit', {
    kitId: 'sales',
    version: salesKit.version,
  });
  const productName = 'Áo thun kiểm tra';
  const created = await command(page, base, 'catalog.create_product', {
    name: productName,
    price: 120_000,
    cost: 70_000,
  });
  const productId = (created.outputs[0] as { productId?: string }).productId;
  if (!productId) throw new Error('Missing productId');

  const createButton = (target: Page) =>
    target.getByRole('button', { name: vi['admin.create'], exact: true });
  const editLink = (target: Page) =>
    target.getByRole('link', { name: vi['admin.edit'], exact: true });
  const costLabel = (target: Page) =>
    target.getByText(vi['catalog.field.cost'], { exact: true });
  const productRow = (target: Page) =>
    target.locator('.collection-row').filter({ hasText: productName });

  // The owner sees the add button and cost, so the staff checks are not vacuous.
  await page.goto(`/w/${workspaceId}/collections/catalog.product`);
  await expect(productRow(page)).toHaveCount(1);
  await expect(createButton(page)).toBeVisible();
  if (info.project.name === 'desktop')
    await expect(costLabel(page).first()).toBeVisible();
  await page.goto(`/w/${workspaceId}/collections/catalog.product/${productId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: productName, exact: true }),
  ).toBeVisible();
  await expect(editLink(page)).toBeVisible();
  await expect(
    page.locator('.record-detail dl').getByText(vi['catalog.field.cost'], {
      exact: true,
    }),
  ).toBeVisible();

  const { staff, context } = await joinStaff(page, browser, base);
  try {
    await staff.goto(`/w/${workspaceId}`);
    await openNav(staff, vi['catalog.product']);
    await expect(
      staff.getByRole('heading', {
        level: 1,
        name: vi['catalog.product'],
        exact: true,
      }),
    ).toBeVisible();
    await expect(productRow(staff)).toHaveCount(1);
    await expect(createButton(staff)).toHaveCount(0);
    await expect(costLabel(staff)).toHaveCount(0);
    await expect(staff.getByText('70.000\u00a0₫')).toHaveCount(0);
    await expectNoOverflow(staff);
    await staff.screenshot({
      path: info.outputPath(`sales-kit-staff-list-${info.project.name}.png`),
      fullPage: true,
    });

    await productRow(staff).click();
    await expect(staff).toHaveURL(
      new RegExp(`/collections/catalog\\.product/${productId}$`),
    );
    await expect(
      staff.getByRole('heading', { level: 1, name: productName, exact: true }),
    ).toBeVisible();
    await expect(editLink(staff)).toHaveCount(0);
    await expect(costLabel(staff)).toHaveCount(0);
    await expect(staff.locator('.record-detail dl')).not.toContainText(
      vi['catalog.field.cost'],
    );
    await expectNoOverflow(staff);
    await staff.screenshot({
      path: info.outputPath(`sales-kit-staff-detail-${info.project.name}.png`),
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});
