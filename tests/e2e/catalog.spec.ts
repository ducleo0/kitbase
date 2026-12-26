// K01-S01: Sản phẩm and Nhóm hàng on the generated admin (C05 list + form).
// Metadata is the real platform projection of the catalog manifest for an
// owner and for staff holding only the view key; the HTTP data plane is an
// in-memory fake that follows the collection and command contracts. Runs at
// 1280px (desktop) and 360px (mobile).
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000051';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'catalog.product';
const createdId = id(900);
const categoryId = id(500);
const longName =
  'Áo thun basic cổ tròn cotton 100% may sẵn nhiều màu size từ S đến XXL cho cả nam và nữ';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const registry = createModuleRegistry([catalogManifest]);
const metadata = (permissions: string[]) =>
  workspaceSchema(registry.list(), {
    kind: 'user',
    accountId: workspaceId,
    role: permissions.length > 1 ? 'owner' : 'staff',
    permissions: new Set(permissions),
  });
const owner = metadata([
  'catalog.view_products',
  'catalog.view_cost',
  'catalog.edit_products',
]);
const staff = metadata(['catalog.view_products']);

interface Product {
  id: string;
  name: string;
  category_id: string | null;
  status: 'selling' | 'stopped';
  sku: string | null;
  barcode: string | null;
  price: number;
  cost: number | null;
  track_stock: boolean;
  allow_backorder: boolean;
}
interface Fake {
  reads: { name: string; input: Record<string, unknown> }[];
  commands: { name: string; input: Record<string, unknown> }[];
}
const call = z.object({
  name: z.string(),
  input: z.record(z.string(), z.unknown()),
});

async function fake(page: Page, schema = owner): Promise<Fake> {
  const state: Fake = { reads: [], commands: [] };
  const products: Product[] = [
    {
      id: id(1),
      name: longName,
      category_id: categoryId,
      status: 'selling',
      sku: 'AT-01',
      barcode: '8934567890123',
      price: 150_000,
      cost: 80_000,
      track_stock: true,
      allow_backorder: false,
    },
    {
      id: id(2),
      name: 'Gói quà',
      category_id: null,
      status: 'stopped',
      sku: null,
      barcode: null,
      price: 0,
      cost: null,
      track_stock: false,
      allow_backorder: false,
    },
  ];
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'lan@example.test' },
        session: { id: 'catalog-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'lan@example.test',
        workspaces: [{ id: workspaceId, name: 'Tiệm Lan', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Tiệm Lan' },
        role: schema === owner ? 'owner' : 'staff',
        permissions: [],
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({ queries: z.array(call) })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: { results: [{ ok: true, data: schema }] },
      });
    state.reads.push(...queries);
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          const ids = z.array(z.string()).optional().parse(input.ids);
          if (name === 'catalog.search_categories')
            return {
              ok: true,
              data: {
                items: [{ id: categoryId, name: 'Áo' }].filter(
                  (row) => !ids || ids.includes(row.id),
                ),
                nextCursor: null,
              },
            };
          // K01-S02: the product page also lists its variants (none here).
          if (name.startsWith('catalog.search_variants'))
            return { ok: true, data: { items: [], nextCursor: null } };
          const withCost = name === 'catalog.search_products_with_cost';
          if (!withCost && name !== 'catalog.search_products')
            return { ok: false, code: 'query.not_found' };
          const items = products
            .filter((row) => !ids || ids.includes(row.id))
            .map(({ cost, ...row }) => ({
              ...row,
              ...(withCost ? { cost } : {}),
              ...(row.category_id
                ? {
                    refs: {
                      category_id: {
                        id: row.category_id,
                        title: 'Áo',
                        hidden: false,
                      },
                    },
                  }
                : {}),
            }));
          return {
            ok: true,
            data: {
              items,
              nextCursor: null,
              total: { value: items.length, capped: false },
            },
          };
        }),
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const sent = z
      .object({ commands: z.array(call) })
      .parse(route.request().postDataJSON()).commands[0];
    if (!sent) throw new Error('missing call');
    state.commands.push(sent);
    // The real command rejects a SKU another variant holds, naming its product.
    if (sent.name === 'catalog.create_product' && sent.input.sku === 'AT-01')
      return route.fulfill({
        status: 409,
        json: {
          status: 'rejected',
          code: 'catalog.sku_taken',
          details: {
            field: 'sku',
            reference: { entity: 'catalog.product', id: id(1) },
          },
        },
      });
    if (sent.name === 'catalog.create_product') {
      products.push({
        id: createdId,
        name: String(sent.input.name),
        category_id: null,
        status: 'selling',
        sku: typeof sent.input.sku === 'string' ? sent.input.sku : null,
        barcode: null,
        price: Number(sent.input.price),
        cost: typeof sent.input.cost === 'number' ? sent.input.cost : null,
        track_stock: true,
        allow_backorder: false,
      });
      return route.fulfill({
        json: {
          status: 'applied',
          runId: id(700),
          outputs: [{ productId: createdId, variantId: id(901) }],
        },
      });
    }
    return route.fulfill({
      status: 409,
      json: { status: 'rejected', code: 'command.invalid_input' },
    });
  });
  return state;
}

test('K01-S01 AC1, AC3, AC5: owner lists products with cost and saves a product', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(2);
  const first = rows.filter({ hasText: longName });
  await expect(first).toContainText('150.000\u00a0₫');
  await expect(first).toContainText('AT-01');
  // The cost view is the one the owner opens (ADR-026 §1).
  expect(state.reads.at(-1)?.name).toBe('catalog.search_products_with_cost');
  if (info.project.name === 'desktop') {
    await expect(first).toContainText('80.000\u00a0₫');
    // One sidebar entry per entity although the owner holds two lists.
    const nav = page.getByRole('navigation', {
      name: vi['commands.nav.label'],
    });
    await expect(
      nav.getByRole('button', { name: vi['catalog.product'], exact: true }),
    ).toHaveCount(1);
    await expect(
      nav.getByRole('button', { name: vi['catalog.category'], exact: true }),
    ).toHaveCount(1);
  }
  await expect(page.getByText(longName)).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`catalog-list-${info.project.name}.png`),
    fullPage: true,
  });

  await page
    .getByRole('button', { name: vi['admin.create'], exact: true })
    .click();
  await page.locator('#record-field-name').fill('Áo thun basic');
  await page.locator('#record-field-price').fill('150.000');
  await page.locator('#record-field-cost').fill('80000');
  await page.locator('#record-field-sku').fill('AT-01');
  const save = page.getByRole('button', {
    name: vi['admin.save'],
    exact: true,
  });
  await save.click();
  // AC3: the error sits under SKU and names the product holding the code.
  await expect(page.locator('#record-field-sku-error')).toContainText(
    fill(vi['catalog.error.sku_taken'], { name: longName }),
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`catalog-form-error-${info.project.name}.png`),
    fullPage: true,
  });
  await page.locator('#record-field-sku').fill('AT-02');
  await save.click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/${entity}/${createdId}$`),
  );
  expect(state.commands.at(-1)).toMatchObject({
    name: 'catalog.create_product',
    input: {
      name: 'Áo thun basic',
      price: 150_000,
      cost: 80_000,
      sku: 'AT-02',
    },
  });
});

test('K01-S01 AC7: staff see prices but no cost and cannot add products', async ({
  page,
}, info) => {
  const state = await fake(page, staff);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: longName })).toContainText(
    '150.000\u00a0₫',
  );
  await expect(page.getByText('80.000\u00a0₫')).toHaveCount(0);
  await expect(page.getByText(vi['catalog.field.cost'])).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: vi['admin.create'], exact: true }),
  ).toHaveCount(0);
  expect(state.reads.map((read) => read.name)).not.toContain(
    'catalog.search_products_with_cost',
  );
  await rows.filter({ hasText: longName }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(1)}$`));
  await expect(page.locator('.record-detail dl')).toContainText(
    '150.000\u00a0₫',
  );
  await expect(page.locator('.record-detail dl')).not.toContainText(
    vi['catalog.field.cost'],
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`catalog-staff-detail-${info.project.name}.png`),
    fullPage: true,
  });
});
