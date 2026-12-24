// K01-P3: document form with lines and a live quote on a neutral fixture
// (ADR-026 §6.1, §6.2, §6.4, §6.5, §6.6). Metadata is the real platform
// projection of the fixture manifest; the HTTP data plane is a fake whose
// quote uses the fixture's own calculation. Runs at 1280px and 360px.
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  computeSlip,
  slipModule,
  type SlipItem,
} from '../contract/fixtures/slip-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000031';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'slip_sample.slip';
const slipId = id(500);
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const LONG =
  'Khách sỉ Nguyễn Thị Phương Thảo Hoàng Long Biên rất rất dài tên-email@example-company.test';
const items: SlipItem[] = [
  {
    id: id(1),
    title: 'Áo thun basic đen size M',
    price: 120_000,
    active: true,
  },
  { id: id(2), title: 'Mũ lưỡi trai', price: 50_000, active: true },
];
const registry = createModuleRegistry([...platformModules, slipModule]);
const metadata = workspaceSchema(
  registry.list().filter((module) => module.id === slipModule.id),
  {
    kind: 'user',
    accountId: workspaceId,
    role: 'owner',
    permissions: new Set(['slip_sample.view', 'slip_sample.edit']),
  },
);
type Call = { name: string; input: Record<string, unknown> };
interface Fake {
  reads: Call[][];
  quotes: Record<string, unknown>[];
  commands: Call[];
  /** Next command replies, in order; then applied. */
  replies: Record<string, unknown>[];
  /** Quote returns this default for every line, to prove user edits win. */
  forceDefault?: string | undefined;
}

async function fake(page: Page): Promise<Fake> {
  const state: Fake = { reads: [], quotes: [], commands: [], replies: [] };
  const byId = new Map(items.map((item) => [item.id, item]));
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'lines@example.test' },
        session: { id: 'lines-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'lines@example.test',
        workspaces: [{ id: workspaceId, name: 'Phiếu thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Phiếu thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  const savedLines = [
    {
      id: id(601),
      slip_id: slipId,
      item_id: id(1),
      quantity: '2',
      note: null,
      refs: { item_id: { id: id(1), title: items[0]?.title, hidden: false } },
    },
    {
      id: id(602),
      slip_id: slipId,
      item_id: id(2),
      quantity: '1',
      note: 'Gói quà',
      refs: { item_id: { id: id(2), title: items[1]?.title, hidden: false } },
    },
  ];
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
          if (name === 'slip_sample.quote_slip') {
            state.quotes.push(input);
            const lines = z
              .array(
                z.object({
                  itemId: z.string().optional(),
                  quantity: z.string().optional(),
                }),
              )
              .optional()
              .parse(input.lines);
            const quote = computeSlip(
              { rush: z.string().optional().parse(input.rush), lines },
              byId,
            );
            return {
              ok: true,
              data: state.forceDefault
                ? {
                    ...quote,
                    lines: quote.lines.map((line) => ({
                      ...line,
                      defaults: { quantity: state.forceDefault },
                    })),
                  }
                : quote,
            };
          }
          if (name === 'slip_sample.items')
            return {
              ok: true,
              data: { items, nextCursor: null },
            };
          if (name === 'slip_sample.slips')
            return {
              ok: true,
              data: {
                items: [{ id: slipId, title: 'Phiếu có sẵn', rush: 'no' }],
                nextCursor: null,
              },
            };
          if (name === 'slip_sample.slip_lines')
            return { ok: true, data: { items: savedLines, nextCursor: null } };
          return { ok: false, code: 'query.not_found' };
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
    const reply = state.replies.shift();
    if (reply) return route.fulfill({ status: 400, json: reply });
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000700',
        outputs: [{ slipId }],
      },
    });
  });
  return state;
}

const lineCards = (page: Page) => page.locator('.record-line');
async function addLine(page: Page, title: string) {
  // Pin the new card by index: `.last()` would follow later additions.
  const index = await lineCards(page).count();
  await page
    .locator('.record-lines-add')
    .getByRole('button', { name: vi['admin.create'], exact: true })
    .click();
  const card = lineCards(page).nth(index);
  await card
    .getByRole('button', {
      name: fill(vi['admin.pick'], {
        field: vi['admin.demo.retail.products.name'],
      }),
    })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) {
    // ADR-026 §6.6: the line picker takes the whole phone screen.
    const box = await dialog.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(box?.height).toBeGreaterThanOrEqual(viewport.height - 1);
  }
  await dialog.getByRole('option', { name: title }).click();
  await expect(dialog).toBeHidden();
  return card;
}

test('K01-P3 create: lines, quote, limits and line errors', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  const lines = page.locator('.record-lines');
  await expect(lines.getByRole('heading', { level: 2 })).toHaveText(
    vi['orders.block.lines'],
  );
  await expect(lines).toContainText(fill(vi['admin.lines_min'], { min: '1' }));
  // AC2: fewer than min lines is not sent; said at the form.
  await page.locator('#record-field-title').fill(LONG);
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(lines.getByRole('alert')).toHaveText(
    fill(vi['admin.lines_min'], { min: '1' }),
  );
  expect(state.commands).toHaveLength(0);
  // A new form sends no quote until the first change.
  expect(state.quotes).toHaveLength(0);

  // AC4: picking an item quotes once; the default quantity fills the empty input.
  const first = await addLine(page, items[0]?.title ?? '');
  await expect(first.getByRole('heading', { level: 3 })).toHaveText(
    fill(vi['admin.line_title'], { n: '1' }),
  );
  const quantity = first.locator('[data-field="quantity"] input');
  await expect(quantity).toHaveValue('1');
  await expect(first.locator('[data-quote="amount"] dd')).toHaveText(
    /120\.000\s₫/,
  );
  await expect(
    page.locator('.record-quote [data-quote="total"] dd'),
  ).toHaveText(/120\.000\s₫/);

  // Typing quickly sends one quote 300 ms after the last key.
  state.forceDefault = '1';
  const before = state.quotes.length;
  await quantity.fill('');
  await quantity.pressSequentially('12', { delay: 40 });
  await expect(
    page.locator('.record-quote [data-quote="total"] dd'),
  ).toHaveText(/1\.440\.000\s₫/);
  expect(state.quotes.length - before).toBe(1);
  // The user's value is never overwritten by defaults.
  await expect(quantity).toHaveValue('12');
  state.forceDefault = undefined;

  // Header input that the quote takes also requotes.
  await page.locator('#record-field-rush').selectOption('yes');
  await expect(
    page.locator('.record-quote [data-quote="total"] dd'),
  ).toHaveText(/1\.450\.000\s₫/);

  // AC2: more than max lines is not sent either.
  await addLine(page, items[1]?.title ?? '');
  await addLine(page, items[1]?.title ?? '');
  await addLine(page, items[0]?.title ?? '');
  await expect(lineCards(page)).toHaveCount(4);
  // Wait for the quote that fills the new lines' default quantity.
  for (const n of [1, 2, 3])
    await expect(
      lineCards(page).nth(n).locator('[data-field="quantity"] input'),
    ).toHaveValue('1');
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(lines.getByRole('alert')).toHaveText(
    fill(vi['admin.lines_max'], { max: '3' }),
  );
  expect(state.commands).toHaveLength(0);
  await lineCards(page)
    .nth(3)
    .getByRole('button', {
      name: `${vi['admin.remove_choice']} ${fill(vi['admin.line_title'], { n: '4' })}`,
    })
    .click();
  await expect(lineCards(page)).toHaveCount(3);

  // AC6: a rejected element focuses that input of line 2; data stays.
  state.replies.push({
    status: 'rejected',
    code: 'command.invalid_input',
    details: {
      paths: ['lines.1.quantity'],
      fieldCodes: { 'lines.1.quantity': 'orders.error.qty' },
    },
  });
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  const second = lineCards(page).nth(1);
  const secondQuantity = second.locator('[data-field="quantity"] input');
  await expect(second.locator('[data-field="quantity"]')).toContainText(
    vi['orders.error.qty'],
  );
  await expect(secondQuantity).toBeFocused();
  await expect(secondQuantity).toHaveAttribute('aria-invalid', 'true');
  await expect(quantity).toHaveValue('12');
  // A line-level error is shown under that line.
  state.replies.push({
    status: 'rejected',
    code: 'orders.error.counter_stock',
    details: { field: 'lines.0', paths: ['lines.0'] },
  });
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(lineCards(page).first()).toContainText(
    fill(vi['admin.line_error'], {
      n: '1',
      message: vi['orders.error.counter_stock'],
    }),
  );
  await expectNoOverflow(page);

  // AC2: one command with the whole array; new lines carry no id.
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${slipId}$`));
  const sent = state.commands.at(-1);
  expect(sent?.name).toBe('slip_sample.create_slip');
  expect(sent?.input).toEqual({
    title: LONG,
    rush: 'yes',
    lines: [
      { itemId: id(1), quantity: '12' },
      { itemId: id(2), quantity: '1' },
      { itemId: id(2), quantity: '1' },
    ],
  });
});

test('K01-P3 edit: one read, header patch without lines, whole array on line change', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${slipId}/edit`);
  await expect(lineCards(page)).toHaveCount(2);
  // AC3: header and lines in one batch, lines filtered by the parent column.
  const load = state.reads.find((batch) =>
    batch.some((call) => call.name === 'slip_sample.slip_lines'),
  );
  expect(load?.map((call) => call.name)).toEqual([
    'slip_sample.slips',
    'slip_sample.slip_lines',
  ]);
  expect(load?.[1]?.input.filter).toEqual({ slip_id: { eq: slipId } });
  // The saved document is quoted once loaded.
  await expect(
    page.locator('.record-quote [data-quote="total"] dd'),
  ).toHaveText(/290\.000\s₫/);
  await page.locator('#record-field-title').fill('Phiếu đã đổi tên');
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${slipId}$`));
  expect(state.commands.at(-1)?.input).toEqual({
    slipId,
    title: 'Phiếu đã đổi tên',
  });

  await page.goto(`/w/${workspaceId}/collections/${entity}/${slipId}/edit`);
  await expect(lineCards(page)).toHaveCount(2);
  await lineCards(page)
    .first()
    .locator('[data-field="quantity"] input')
    .fill('3');
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/${entity}/${slipId}$`));
  expect(state.commands.at(-1)?.input).toEqual({
    slipId,
    lines: [
      { lineId: id(601), itemId: id(1), quantity: '3', note: null },
      { lineId: id(602), itemId: id(2), quantity: '1', note: 'Gói quà' },
    ],
  });
  await expectNoOverflow(page);
});

test('K01-P3 AC7: a keyed form opens by its key; the plain route keeps the unkeyed form', async ({
  page,
}) => {
  await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new/quick`);
  await expect(page.locator('#record-field-title')).toBeVisible();
  await expect(page.locator('#record-field-rush')).toHaveCount(0);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  await expect(page.locator('#record-field-rush')).toBeVisible();
  await expect(page.locator('.record-quote')).toBeVisible();
  await page.goto(`/w/${workspaceId}/collections/${entity}/new/missing`);
  await expect(page.getByText(vi['admin.denied'])).toBeVisible();
});
