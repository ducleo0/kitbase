// K01-S02: variants on the generated admin (C05 related block on the product
// page, variant detail and edit form). Metadata is the real platform
// projection of the catalog manifest for an owner and for staff holding only
// the view key; the HTTP data plane is an in-memory fake that follows the
// collection and command contracts. Runs at 1280px (desktop) and 360px (mobile).
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import { variantName } from '../../packages/modules/catalog/src/options.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000052';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const productId = id(1);
const longName =
  'Áo thun basic cổ tròn cotton 100% may sẵn nhiều màu size từ S đến XXL cho cả nam và nữ';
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

interface Variant {
  id: string;
  product_id: string;
  name: string;
  option1: string;
  option2: string;
  position: number;
  status: 'selling' | 'stopped';
  sku: string | null;
  barcode: string | null;
  price: number;
  cost: number | null;
  track_stock: boolean;
  allow_backorder: boolean;
}
const combos = [
  ['Trắng', 'M'],
  ['Trắng', 'L'],
  ['Đen', 'M'],
  ['Đen', 'L'],
] as const;
const blackM = id(103);
const call = z.object({
  name: z.string(),
  input: z.record(z.string(), z.unknown()),
});

async function fake(page: Page, schema = owner) {
  const commands: z.infer<typeof call>[] = [];
  const variants: Variant[] = combos.map(([color, size], index) => ({
    id: id(101 + index),
    product_id: productId,
    name: variantName(longName, [color, size]),
    option1: color,
    option2: size,
    position: index + 1,
    status: 'selling',
    sku: index === 0 ? 'AT-01' : null,
    barcode: null,
    price: 150_000,
    cost: 80_000,
    track_stock: true,
    allow_backorder: false,
  }));
  const product = {
    id: productId,
    name: longName,
    category_id: null,
    status: 'selling',
    sku: 'AT-01',
    barcode: null,
    price: 150_000,
    cost: 80_000,
    track_stock: true,
    allow_backorder: false,
    variant_count: 4,
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'lan@example.test' },
        session: { id: 'variant-fixture' },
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
  const reads: string[] = [];
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({ queries: z.array(call) })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: { results: [{ ok: true, data: schema }] },
      });
    reads.push(...queries.map((query) => query.name));
    const page = (items: Record<string, unknown>[]) => ({
      ok: true,
      data: {
        items,
        nextCursor: null,
        total: { value: items.length, capped: false },
      },
    });
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          const ids = z.array(z.string()).optional().parse(input.ids);
          const withCost = name.endsWith('_with_cost');
          const strip = <T extends { cost: number | null }>({
            cost,
            ...row
          }: T) => ({ ...row, ...(withCost ? { cost } : {}) });
          if (name.startsWith('catalog.search_products'))
            return page(
              [product]
                .filter((row) => !ids || ids.includes(row.id))
                .map(strip),
            );
          if (name.startsWith('catalog.search_variants'))
            return page(
              variants
                .filter((row) => !ids || ids.includes(row.id))
                .map((row) => ({
                  ...strip(row),
                  refs: {
                    product_id: {
                      id: productId,
                      title: longName,
                      hidden: false,
                    },
                  },
                })),
            );
          return { ok: false, code: 'query.not_found' };
        }),
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const sent = z
      .object({ commands: z.array(call) })
      .parse(route.request().postDataJSON()).commands[0];
    if (!sent) throw new Error('missing call');
    commands.push(sent);
    const variant = variants.find((row) => row.id === sent.input.variantId);
    if (sent.name === 'catalog.update_variant' && variant) {
      if (typeof sent.input.price === 'number')
        variant.price = sent.input.price;
      return route.fulfill({
        json: {
          status: 'applied',
          runId: id(700),
          outputs: [{ productId, variantId: variant.id, snapshotId: id(800) }],
        },
      });
    }
    return route.fulfill({
      status: 409,
      json: { status: 'rejected', code: 'command.invalid_input' },
    });
  });
  return { commands, reads };
}

test('K01-S02 AC1, AC2, AC6: owner sees the variants on the product page and edits one price', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/catalog.product/${productId}`);
  const block = page.getByRole('region', { name: vi['catalog.variant'] });
  await expect(block.getByRole('link')).toHaveCount(4);
  // AC6: "Product (Value 1 / Value 2)", shown in full even when long.
  const name = variantName(longName, ['Đen', 'M']);
  await expect(block.getByRole('link', { name })).toBeVisible();
  await expect(block).not.toContainText('·');
  expect(state.reads).toContain('catalog.search_variants_with_cost');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`variants-product-${info.project.name}.png`),
    fullPage: true,
  });

  await block.getByRole('link', { name }).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/catalog.variant/${blackM}$`),
  );
  const details = page.locator('.record-detail dl');
  await expect(details).toContainText('150.000\u00a0₫');
  await expect(details).toContainText('80.000\u00a0₫');
  await expectNoOverflow(page);

  await page.getByRole('link', { name: vi['admin.edit'], exact: true }).click();
  await page.locator('#record-field-price').fill('170.000');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`variants-edit-${info.project.name}.png`),
    fullPage: true,
  });
  await page
    .getByRole('button', { name: vi['admin.save'], exact: true })
    .click();
  // AC2: the edit form sends only the changed price of this variant.
  await expect
    .poll(() => state.commands.at(-1))
    .toEqual({
      name: 'catalog.update_variant',
      input: { variantId: blackM, price: 170_000 },
    });
});

test('K01-S02: staff see variant prices without cost and cannot edit them', async ({
  page,
}, info) => {
  const state = await fake(page, staff);
  await page.goto(`/w/${workspaceId}/collections/catalog.variant/${blackM}`);
  const details = page.locator('.record-detail dl');
  await expect(details).toContainText('150.000\u00a0₫');
  await expect(details).not.toContainText('80.000\u00a0₫');
  await expect(details).not.toContainText(vi['catalog.field.cost']);
  await expect(
    page.getByRole('link', { name: vi['admin.edit'], exact: true }),
  ).toHaveCount(0);
  expect(state.reads).not.toContain('catalog.search_variants_with_cost');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`variants-staff-${info.project.name}.png`),
    fullPage: true,
  });
});
