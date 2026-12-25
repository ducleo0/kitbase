// K01-P1: money, whole numbers and Có/Không on the generated admin (ADR-026
// §7; flow C05 "Hiện và sửa theo kiểu"). Metadata is the real platform
// projection of a neutral fixture manifest; the HTTP data plane is an
// in-memory fake that follows the collection contract. Runs at 1280px
// (desktop) and 360px (mobile).
// AC4: C05-S18 (edit on a table cell) is not merged, so the immediate save
// and undo toast of a Có/Không change is checked through the form.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { expectNoOverflow } from './auth-helpers.js';
import { stockModule, stockRegistry } from './fixtures/stock-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000031';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const createdId = id(900);
const entity = 'stock_sample.item';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const longName =
  'Bánh bông lan trứng muối phô mai tan chảy hộp quà Tết đặc biệt cỡ lớn nhiều tầng';
type Item = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  tracked: boolean;
  available: number;
};
interface Fake {
  reads: { name: string; input: Record<string, unknown> }[][];
  commands: { name: string; input: Record<string, unknown> }[];
  items: Item[];
  undo?: () => void;
}
const metadata = workspaceSchema(
  stockRegistry.list().filter((module) => module.id === stockModule.id),
  {
    kind: 'user',
    accountId: workspaceId,
    role: 'owner',
    permissions: new Set(['stock_sample.view', 'stock_sample.edit']),
  },
);
const condition = z
  .object({
    eq: z.union([z.number(), z.boolean()]),
    gt: z.number(),
    gte: z.number(),
    lt: z.number(),
    lte: z.number(),
    isNull: z.boolean(),
  })
  .partial()
  .strict();
const matches = (value: unknown, ops: z.infer<typeof condition>) =>
  (ops.eq === undefined || value === ops.eq) &&
  (ops.isNull === undefined || (value === null) === ops.isNull) &&
  (ops.gt === undefined || (typeof value === 'number' && value > ops.gt)) &&
  (ops.gte === undefined || (typeof value === 'number' && value >= ops.gte)) &&
  (ops.lt === undefined || (typeof value === 'number' && value < ops.lt)) &&
  (ops.lte === undefined || (typeof value === 'number' && value <= ops.lte));

async function fake(page: Page): Promise<Fake> {
  const state: Fake = {
    reads: [],
    commands: [],
    items: [
      [longName, 1_250_000, 1096, true],
      ['Bánh mì que', 15_000, 0, false],
      ['Kẹo dừa', 3_000_000_000, null, true],
    ].map(([name, price, stock, tracked], index) => ({
      id: id(index + 1),
      name: String(name),
      price: Number(price),
      stock: stock as number | null,
      tracked: Boolean(tracked),
      available: Number(stock ?? 0),
    })),
  };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'stock@example.test' },
        session: { id: 'stock-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'stock@example.test',
        workspaces: [{ id: workspaceId, name: 'Tiệm thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Tiệm thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/queries`, async (route) => {
    const { queries } = z
      .object({
        queries: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON());
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: { results: [{ ok: true, data: metadata }] },
      });
    state.reads.push(queries);
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name !== 'stock_sample.items')
            return { ok: false, code: 'query.not_found' };
          const filter = z
            .record(z.string(), condition)
            .parse(input.filter ?? {});
          const ids = z.array(z.string()).optional().parse(input.ids);
          const found = state.items
            .filter(
              (item) =>
                (!ids || ids.includes(item.id)) &&
                Object.entries(filter).every(([field, ops]) =>
                  matches(item[field as keyof Item], ops),
                ),
            )
            .sort((a, b) => a.name.localeCompare(b.name));
          return {
            ok: true,
            data: {
              items: found,
              nextCursor: null,
              total: { value: found.length, capped: false },
            },
          };
        }),
      },
    });
  });
  await page.route(`**/api/w/${workspaceId}/commands`, async (route) => {
    const call = z
      .object({
        commands: z.array(
          z.object({
            name: z.string(),
            input: z.record(z.string(), z.unknown()),
          }),
        ),
      })
      .parse(route.request().postDataJSON()).commands[0];
    if (!call) throw new Error('missing call');
    state.commands.push(call);
    const applied = (output: Record<string, unknown>) =>
      route.fulfill({
        json: {
          status: 'applied',
          runId: '00000000-0000-4000-8000-000000000700',
          outputs: [output],
        },
      });
    if (call.name === 'stock_sample.create_item') {
      const input = z
        .object({
          name: z.string(),
          price: z.number().int(),
          stock: z.number().int().nullable().optional(),
          tracked: z.boolean().optional(),
        })
        .strict()
        .parse(call.input);
      state.items.push({
        id: createdId,
        name: input.name,
        price: input.price,
        stock: input.stock ?? null,
        tracked: input.tracked ?? false,
        available: input.stock ?? 0,
      });
      state.undo = () => {
        state.items = state.items.filter((item) => item.id !== createdId);
      };
      return applied({ itemId: createdId });
    }
    if (call.name === 'stock_sample.update_item') {
      const input = z
        .object({
          itemId: z.string(),
          price: z.number().int().optional(),
          stock: z.number().int().nullable().optional(),
          tracked: z.boolean().optional(),
        })
        .strict()
        .parse(call.input);
      const item = state.items.find(
        (candidate) => candidate.id === input.itemId,
      );
      if (!item) throw new Error('missing item');
      const before = { ...item };
      Object.assign(item, {
        ...(input.price !== undefined ? { price: input.price } : {}),
        ...(input.stock !== undefined ? { stock: input.stock } : {}),
        ...(input.tracked !== undefined ? { tracked: input.tracked } : {}),
      });
      item.available = item.stock ?? 0;
      state.undo = () => {
        Object.assign(item, before);
      };
      return applied({ itemId: item.id });
    }
    return route.fulfill({
      status: 400,
      json: { status: 'rejected', code: 'command.invalid_input' },
    });
  });
  await page.route(`**/api/w/${workspaceId}/runs/*/undo`, (route) =>
    route.fulfill({
      json: { id: '00000000-0000-4000-8000-000000000800', status: 'draft' },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/changesets/*/apply`, (route) => {
    state.undo?.();
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000801',
        outputs: [],
      },
    });
  });
  return state;
}
const lastFilter = (state: Fake) =>
  state.reads.at(-1)?.[0]?.input.filter as Record<string, unknown> | undefined;

test('K01-P1 AC2, AC6: money, numbers and Có/Không on list and detail', async ({
  page,
}, info) => {
  await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(3);
  const first = rows.filter({ hasText: longName });
  // AC2: 1.250.000 ₫ with a no-break space, 1.096, Có with a ticked box.
  await expect(first).toContainText('1.250.000\u00a0₫');
  await expect(first).toContainText('1.096');
  const mid = rows.filter({ hasText: 'Bánh mì que' });
  await expect(mid).toContainText('15.000\u00a0₫');
  await expect(mid.locator('.bool-value.off')).toHaveText(vi['admin.bool_no']);
  await expect(rows.filter({ hasText: 'Kẹo dừa' })).toContainText(
    '3.000.000.000\u00a0₫',
  );
  await expect(first.locator('.num-value').first()).toHaveCSS(
    'font-variant-numeric',
    'tabular-nums',
  );
  if (info.project.name === 'desktop') {
    await expect(first.locator('.bool-value')).toHaveText(vi['admin.bool_yes']);
    await expect(first.locator('.bool-value path')).toHaveCount(1);
    // Numbers right-aligned in table cells, headers too.
    const priceCell = first.locator('.collection-number').first();
    await expect(priceCell).toHaveCSS('text-align', 'right');
    await expect(
      page.locator('.collection-table-head .collection-number').first(),
    ).toHaveCSS('text-align', 'right');
  }
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`number-kinds-list-${info.project.name}.png`),
    fullPage: true,
  });

  // Detail (phone page at 360px) shows the same values. From 768px the name
  // cell opens the quick view (C05-S17) and the other cells edit in place
  // (C05-S18): the row edge opens the page.
  await first.click({ position: { x: 2, y: 2 } });
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(1)}$`));
  const detail = page.locator('.record-detail dl');
  const value = (label: string) =>
    detail
      .locator('div')
      .filter({ has: page.getByText(label, { exact: true }) });
  await expect(value(vi['admin.demo.retail.products.price'])).toContainText(
    '1.250.000\u00a0₫',
  );
  await expect(value(vi['admin.demo.retail.products.stock'])).toContainText(
    '1.096',
  );
  await expect(
    value(vi['admin.demo.retail.products.selling']).locator('.bool-value'),
  ).toHaveText(vi['admin.bool_yes']);
  // AC6: the derived column is shown, read-only.
  await expect(value(vi['inventory.field.available'])).toContainText('1.096');
  await expect(detail.locator('input, select, textarea, button')).toHaveCount(
    0,
  );
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`number-kinds-detail-${info.project.name}.png`),
    fullPage: true,
  });
});

test('K01-P1 AC5: Lọc by money, int and Có/Không sends the declared operators', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const rows = page.locator('.collection-row');
  await expect(rows).toHaveCount(3);
  const filters = page.getByLabel(vi['admin.filter'], { exact: true });
  const price = vi['admin.demo.retail.products.price'];
  // Bằng…: invalid text stays in the dialog and sends nothing.
  await filters.getByRole('button', { name: price, exact: true }).click();
  const dialog = page.getByRole('dialog');
  const equals = dialog.getByLabel(vi['admin.filter_equals']);
  await expect(equals).toHaveAttribute('inputmode', 'numeric');
  const reads = state.reads.length;
  await equals.fill('1,5');
  await dialog
    .getByRole('button', { name: vi['admin.filter_apply'], exact: true })
    .click();
  await expect(dialog.getByText(vi['admin.invalid_money'])).toBeVisible();
  expect(state.reads.length).toBe(reads);
  await equals.fill('1.250.000');
  await dialog
    .getByRole('button', { name: vi['admin.filter_apply'], exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(longName);
  expect(lastFilter(state)).toEqual({ price: { eq: 1_250_000 } });
  const chip = fill(vi['admin.filter_chip'], {
    field: price,
    value: '1.250.000\u00a0₫',
  });
  await expect(
    filters.getByRole('button', { name: chip, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Trống / Có giá trị on an int column.
  await filters
    .getByRole('button', { name: vi['admin.clear'], exact: true })
    .click();
  await expect(rows).toHaveCount(3);
  const stock = vi['admin.demo.retail.products.stock'];
  await filters.getByRole('button', { name: stock, exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: vi['admin.filter_empty'], exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Kẹo dừa');
  expect(lastFilter(state)).toEqual({ stock: { isNull: true } });
  await filters
    .getByRole('button', {
      name: fill(vi['admin.filter_chip'], {
        field: stock,
        value: vi['admin.filter_empty'],
      }),
      exact: true,
    })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: vi['admin.filter_not_empty'], exact: true })
    .click();
  await expect(rows).toHaveCount(2);
  expect(lastFilter(state)).toEqual({ stock: { isNull: false } });
  // An int value that is not a whole number reports admin.invalid_int.
  await filters
    .getByRole('button', {
      name: fill(vi['admin.filter_chip'], {
        field: stock,
        value: vi['admin.filter_not_empty'],
      }),
      exact: true,
    })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel(vi['admin.filter_equals'])
    .fill('abc');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: vi['admin.filter_apply'], exact: true })
    .click();
  await expect(
    page.getByRole('dialog').getByText(vi['admin.invalid_int']),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Có/Không: eq true / false, combined with the int condition (AND).
  const selling = vi['admin.demo.retail.products.selling'];
  await filters
    .getByRole('button', {
      name: fill(vi['admin.filter_chip'], {
        field: selling,
        value: vi['admin.bool_yes'],
      }),
      exact: true,
    })
    .click();
  await expect(rows).toHaveCount(1);
  expect(lastFilter(state)).toEqual({
    stock: { isNull: false },
    tracked: { eq: true },
  });
  await filters
    .getByRole('button', {
      name: fill(vi['admin.filter_chip'], {
        field: selling,
        value: vi['admin.bool_no'],
      }),
      exact: true,
    })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Bánh mì que');
  expect(lastFilter(state)).toEqual({
    stock: { isNull: false },
    tracked: { eq: false },
  });
  await expectNoOverflow(page);
});

test('K01-P1 AC3, AC4, AC6: form takes 1250000 or 1.250.000, rejects text, Có/Không saves with undo', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  await page
    .getByRole('button', { name: vi['admin.create'], exact: true })
    .click();
  // AC6: the derived column is not a form field.
  await expect(page.locator('.record-field > label')).toHaveText([
    fill(vi['admin.required'], {
      field: vi['admin.demo.retail.products.name'],
    }),
    fill(vi['admin.required'], {
      field: vi['admin.demo.retail.products.price'],
    }),
    vi['admin.demo.retail.products.stock'],
    vi['admin.demo.retail.products.selling'],
  ]);
  const price = page.locator('#record-field-price');
  const stock = page.locator('#record-field-stock');
  await expect(price).toHaveAttribute('inputmode', 'numeric');
  await expect(stock).toHaveAttribute('inputmode', 'numeric');
  await expect(page.locator('#record-field-tracked')).toHaveAttribute(
    'type',
    'checkbox',
  );
  await page.locator('#record-field-name').fill(longName);
  // AC3: letters or decimals stay at the field, nothing is sent.
  await price.fill('12.500,50');
  await stock.fill('abc');
  const save = page.getByRole('button', {
    name: vi['admin.save'],
    exact: true,
  });
  await save.click();
  await expect(page.locator('#record-field-price-error')).toHaveText(
    vi['admin.invalid_money'],
  );
  await expect(page.locator('#record-field-stock-error')).toHaveText(
    vi['admin.invalid_int'],
  );
  await expect(price).toBeFocused();
  expect(state.commands).toHaveLength(0);
  await price.fill('1.250.000');
  await stock.fill('1096');
  await page.locator('#record-field-tracked').check();
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`number-kinds-form-${info.project.name}.png`),
    fullPage: true,
  });
  await save.click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/${entity}/${createdId}$`),
  );
  expect(state.commands[0]).toEqual({
    name: 'stock_sample.create_item',
    input: { name: longName, price: 1_250_000, stock: 1096, tracked: true },
  });

  // Edit: 1250000 typed without dots is the same number (no change sent for
  // it); unticking Có/Không saves at once and the toast undoes it (AC4).
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(1)}/edit`);
  await expect(price).toHaveValue('1.250.000');
  await expect(stock).toHaveValue('1.096');
  await expect(page.locator('#record-field-tracked')).toBeChecked();
  await price.fill('1250000');
  await page.locator('#record-field-tracked').uncheck();
  await save.click();
  expect(state.commands.at(-1)).toEqual({
    name: 'stock_sample.update_item',
    input: { itemId: id(1), tracked: false },
  });
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${id(1)}$`));
  const selling = page.locator('.record-detail dl div').filter({
    has: page.getByText(vi['admin.demo.retail.products.selling'], {
      exact: true,
    }),
  });
  await expect(selling.locator('.bool-value')).toHaveText(vi['admin.bool_no']);
  const toast = page.getByRole('status').filter({ hasText: vi['admin.saved'] });
  await toast.getByRole('button', { name: vi['admin.undo'] }).click();
  await expect(
    page.getByRole('status').filter({ hasText: vi['admin.undone'] }),
  ).toBeVisible();
  await expect(selling.locator('.bool-value')).toHaveText(vi['admin.bool_yes']);
  expect(state.items.find((item) => item.id === id(1))?.tracked).toBe(true);
});
