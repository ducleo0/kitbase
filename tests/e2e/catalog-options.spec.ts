// K01-S02: the Thuộc tính form (components/K01.md §8, flows/K01.md Luồng 10,
// ADR-026 §6.7). Metadata is the real platform projection of the catalog
// manifest for an owner; the HTTP data plane is an in-memory fake whose
// option query, preview and command run the catalog's own rules
// (currentOptions, quoteOptions, planOptions). Runs at 1280px and 360px.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { catalogManifest } from '../../packages/modules/catalog/src/manifest.js';
import {
  characterCount,
  NAME_MAX,
  normalizeText,
} from '../../packages/modules/catalog/src/fields.js';
import {
  currentOptions,
  planOptions,
  quoteOptions,
  variantName,
  type ExistingVariant,
  type OptionValues,
  type ProductOption,
} from '../../packages/modules/catalog/src/options.js';
import { expectNoOverflow } from './auth-helpers.js';

const workspaceId = '00000000-0000-4000-8000-000000000053';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const productId = id(1);
const longName =
  'Áo thun basic cổ tròn cotton 100% may sẵn nhiều màu size từ S đến XXL cho cả nam và nữ';
const owner = workspaceSchema(createModuleRegistry([catalogManifest]).list(), {
  kind: 'user',
  accountId: workspaceId,
  role: 'owner',
  permissions: new Set([
    'catalog.view_products',
    'catalog.view_cost',
    'catalog.edit_products',
  ]),
});
const call = z.object({
  name: z.string(),
  input: z.record(z.string(), z.unknown()),
});
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const limits = {
  clean: normalizeText,
  tooLong: (value: string) => characterCount(value) > NAME_MAX,
};

interface State {
  names: (string | null)[];
  variants: (ExistingVariant & { name: string })[];
  commands: z.infer<typeof call>[];
  reject?: string;
  undone: number;
}

function apply(state: State, next: ProductOption[]) {
  const plan = planOptions(
    currentOptions(state.names, state.variants),
    state.variants,
    next,
  );
  const named = (values: OptionValues) => variantName(longName, values);
  state.variants = [
    ...plan.keep.map((keep) => ({ ...keep, name: named(keep.values) })),
    ...plan.create.map((create, index) => ({
      id: id(200 + state.variants.length + index),
      values: create.values,
      position: create.position,
      name: named(create.values),
    })),
  ].sort((a, b) => a.position - b.position);
  state.names = [next[0]?.name ?? null, next[1]?.name ?? null];
}

async function fake(page: Page, options: ProductOption[] = []) {
  const state: State = {
    names: [null, null],
    variants: [
      { id: id(101), values: [null, null], position: 1, name: longName },
    ],
    commands: [],
    undone: 0,
  };
  if (options.length) apply(state, options);
  const initial = structuredClone({
    names: state.names,
    variants: state.variants,
  });
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'lan@example.test' },
        session: { id: 'options-fixture' },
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
        role: 'owner',
        permissions: [],
      },
    }),
  );
  const product = () => ({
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
    option_mode: state.names[0] === null ? 'single' : 'options',
    variant_count: state.variants.length,
  });
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({ queries: z.array(call) })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({ json: { results: [{ ok: true, data: owner }] } });
    const list = (items: Record<string, unknown>[]) => ({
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
          if (name.startsWith('catalog.search_products'))
            return list([product()]);
          if (name.startsWith('catalog.search_variants'))
            return list(
              state.variants.map((variant) => ({
                id: variant.id,
                product_id: productId,
                name: variant.name,
                price: 150_000,
                cost: 80_000,
                sku: null,
                status: 'selling',
              })),
            );
          if (name === 'catalog.get_product_options')
            return {
              ok: true,
              data: { options: currentOptions(state.names, state.variants) },
            };
          if (name === 'catalog.quote_product_options') {
            const next = z
              .array(
                z.object({ name: z.string(), values: z.array(z.string()) }),
              )
              .parse(input.options);
            return {
              ok: true,
              data: {
                values: {},
                lines: [],
                ...quoteOptions(
                  longName,
                  currentOptions(state.names, state.variants),
                  state.variants,
                  next,
                  limits,
                ),
              },
            };
          }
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
    state.commands.push(sent);
    if (sent.name !== 'catalog.set_product_options')
      return route.fulfill({
        status: 409,
        json: { status: 'rejected', code: 'command.invalid_input' },
      });
    if (state.reject)
      return route.fulfill({
        status: 409,
        json: {
          status: 'rejected',
          code: state.reject,
          details: { field: 'options', referencedBy: ['inventory.movement'] },
        },
      });
    apply(
      state,
      z
        .array(z.object({ name: z.string(), values: z.array(z.string()) }))
        .parse(sent.input.options),
    );
    return route.fulfill({
      json: {
        status: 'applied',
        runId: id(700),
        outputs: [
          {
            productId,
            snapshotId: id(800),
            variantIds: state.variants.map((variant) => variant.id),
          },
        ],
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/runs/*/undo`, (route) =>
    route.fulfill({ json: { id: id(900), status: 'draft' } }),
  );
  await page.route(`**/api/w/${workspaceId}/changesets/*/apply`, (route) => {
    state.undone += 1;
    state.names = structuredClone(initial.names);
    state.variants = structuredClone(initial.variants);
    return route.fulfill({
      json: { status: 'applied', runId: id(901), outputs: [] },
    });
  });
  return state;
}

const variantsBlock = (page: Page) =>
  page.getByRole('region', { name: vi['catalog.variant'] });
const valueBox = (page: Page, n: number, group = 0) =>
  page
    .locator('.record-value-line')
    .nth(group)
    .getByRole('textbox', {
      name: fill(vi['catalog.option.value_label'], { n: String(n) }),
      exact: true,
    });
const preview = (page: Page) => page.locator('.record-preview');

test('K01-S02 AC1: Thêm thuộc tính splits "S, M, L", previews, saves and undoes', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/catalog.product/${productId}`);
  await expect(variantsBlock(page).getByRole('link')).toHaveCount(1);
  // Luồng 10 step 1: in "…", never the main action; Sửa stays a link.
  await expect(
    page.getByRole('button', { name: vi['catalog.option.add'] }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: vi['admin.edit'], exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: vi['admin.page_more'] }).click();
  await expect(
    page.getByRole('menuitem', { name: vi['catalog.option.edit'] }),
  ).toHaveCount(0);
  await page.getByRole('menuitem', { name: vi['catalog.option.add'] }).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/catalog.product/${productId}/act/add_options$`),
  );
  await expect(
    page.getByRole('heading', { level: 1, name: vi['catalog.option.add'] }),
  ).toBeVisible();
  await expect(page.locator('.record-page-subtitle')).toHaveText(longName);
  // One blank block, the cursor in Tên thuộc tính (KF10).
  const name = page.getByLabel(vi['catalog.option.name'], { exact: true });
  await expect(name).toBeFocused();
  await expect(
    page.getByRole('group', {
      name: fill(vi['catalog.option.legend'], { n: '1' }),
    }),
  ).toBeVisible();
  await expect(page.locator('.record-form')).toContainText(
    vi['catalog.option.name_hint'],
  );
  await expect(page.locator('.record-form')).toContainText(
    vi['catalog.option.values_hint'],
  );
  await name.fill('Size');
  // Typing or pasting commas splits the values into rows.
  await valueBox(page, 1).fill('S, M, L');
  await expect(valueBox(page, 1)).toHaveValue('S');
  await expect(valueBox(page, 2)).toHaveValue('M');
  await expect(valueBox(page, 3)).toHaveValue('L');
  await expect(valueBox(page, 3)).toBeFocused();
  await expect(preview(page)).toContainText(
    fill(vi['catalog.option.preview'], { total: '3', added: '2', kept: '1' }),
  );
  await expect(preview(page)).toContainText(
    fill(vi['catalog.option.first_variant'], {
      name: variantName(longName, ['S', null]),
    }),
  );
  await expect(preview(page)).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('.record-form')).not.toContainText('·');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`options-add-${info.project.name}.png`),
    fullPage: true,
  });
  await page
    .locator('.record-savebar')
    .getByRole('button', { name: vi['catalog.option.add'] })
    .click();
  await expect
    .poll(() => state.commands.at(-1))
    .toEqual({
      name: 'catalog.set_product_options',
      input: {
        productId,
        options: [{ name: 'Size', values: ['S', 'M', 'L'] }],
      },
    });
  // Back on the product page: three variants and the shared toast with Hoàn tác.
  await expect(page).toHaveURL(
    new RegExp(`/collections/catalog.product/${productId}$`),
  );
  await expect(variantsBlock(page).getByRole('link')).toHaveCount(3);
  const toast = page.locator('.record-toast');
  await expect(toast).toContainText(vi['admin.saved']);
  await toast.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(toast).toContainText(vi['admin.undone']);
  expect(state.undone).toBe(1);
  await expect(variantsBlock(page).getByRole('link')).toHaveCount(1);
});

test('K01-S02 AC3, AC4: Sửa thuộc tính keeps saved values read-only, previews removal and shows a refusal in place of the preview', async ({
  page,
}, info) => {
  const state = await fake(page, [
    { name: 'Màu', values: ['Trắng', 'Đen'] },
    { name: 'Size', values: ['M', 'L'] },
  ]);
  await page.goto(`/w/${workspaceId}/collections/catalog.product/${productId}`);
  await page.getByRole('button', { name: vi['admin.page_more'] }).click();
  await expect(
    page.getByRole('menuitem', { name: vi['catalog.option.add'] }),
  ).toHaveCount(0);
  await page.getByRole('menuitem', { name: vi['catalog.option.edit'] }).click();
  await expect(page).toHaveURL(/\/act\/options$/);
  // Saved values: read-only text, only a remove button.
  const saved = valueBox(page, 1);
  await expect(saved).toHaveText('Trắng');
  await expect(saved).toHaveAttribute('aria-readonly', 'true');
  await expect(page.locator('.record-value-line').first()).toContainText(
    vi['catalog.option.saved_hint'],
  );
  // Two options: no Thêm thuộc tính button (hidden, not disabled).
  await expect(
    page
      .locator('.record-values-add')
      .getByRole('button', { name: vi['catalog.option.add'] }),
  ).toHaveCount(0);
  // The preview speaks from the start (Luồng 10 step 6).
  await expect(preview(page)).toContainText(
    fill(vi['catalog.option.preview'], { total: '4', added: '0', kept: '4' }),
  );
  // Removing a saved value: the preview says which variants go (AC4).
  await page
    .getByRole('button', {
      name: fill(vi['catalog.option.remove_value'], { value: 'Đen' }),
      exact: true,
    })
    .click();
  await expect(
    page
      .locator('.record-value-line')
      .first()
      .getByRole('button', { name: vi['catalog.option.add_value'] }),
  ).toBeFocused();
  await expect(preview(page)).toContainText(
    fill(vi['catalog.option.preview_removed'], {
      total: '2',
      added: '0',
      kept: '2',
      removed: '2',
    }),
  );
  // A repeated value is marked on its row; the message sits under the group.
  const sizes = page.locator('.record-value-line').nth(1);
  await sizes
    .getByRole('button', { name: vi['catalog.option.add_value'] })
    .click();
  await valueBox(page, 3, 1).fill('m');
  await expect(valueBox(page, 3, 1)).toHaveAttribute('aria-invalid', 'true');
  await expect(sizes).toContainText(vi['catalog.error.value_dup']);
  await sizes
    .getByRole('button', {
      name: fill(vi['catalog.option.remove_value'], { value: 'm' }),
      exact: true,
    })
    .click();
  await expect(sizes).not.toContainText(vi['catalog.error.value_dup']);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`options-edit-${info.project.name}.png`),
    fullPage: true,
  });
  // A variant in use: the refusal replaces the preview and takes focus.
  state.reject = 'catalog.variant.in_use';
  await page
    .locator('.record-savebar')
    .getByRole('button', { name: vi['catalog.option.edit'] })
    .click();
  await expect
    .poll(() => state.commands.at(-1)?.input)
    .toEqual({
      productId,
      options: [
        { name: 'Màu', values: ['Trắng'] },
        { name: 'Size', values: ['M', 'L'] },
      ],
    });
  await expect(preview(page)).toHaveAttribute('role', 'alert');
  await expect(preview(page)).toHaveText(vi['catalog.variant.in_use']);
  await expect(preview(page)).toBeFocused();
  // What was typed stays; nothing was saved.
  await expect(valueBox(page, 1)).toHaveText('Trắng');
  expect(state.variants).toHaveLength(4);
  await expectNoOverflow(page);
});
