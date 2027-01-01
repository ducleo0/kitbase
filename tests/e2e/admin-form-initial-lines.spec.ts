// K01-P7 (PR b): prefilled lines of a parent create form, typed line inputs
// and keyboard-only line editing (ADR-026 §6.9 B, #298, #302;
// components/K01.md §1). The metadata is the real platform projection of
// neutral fixtures; the HTTP data plane is a fake. Runs at 1280px and 360px.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import {
  defineCollectionQuery,
  defineCommand,
  defineQuery,
} from '../../packages/sdk/src/index.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  auxModule,
  cartLineMax,
  cartModule,
} from '../contract/fixtures/cart-module.js';
import {
  computeSlip,
  slipModule,
  type SlipItem,
} from '../contract/fixtures/slip-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000081';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'cart_sample.cart';
const cartId = id(500);
const CART_TITLE = 'Đơn thử';
const PREFILL = 'prefill';
const TYPED = 'typed';
const INITIAL_QUERY = 'cart_sample.initial_lines';
const LINES_QUERY = 'cart_sample.cart_lines_full';
const CREATE_CMD = 'cart_sample.create_cart_full';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
const LONG =
  'Áo thun basic đen size M dành cho khách sỉ Nguyễn Thị Phương Thảo Hoàng Long Biên';

type View = NonNullable<ModuleManifest['admin']>['views'][number];

const lineInput = z.strictObject({
  lineId: z.uuid().optional(),
  itemId: z.uuid(),
  quantity: z.number().int().min(0),
  unitPrice: z.number().int().min(0).optional(),
  gift: z.boolean().optional(),
});
const createCart = defineCommand({
  name: CREATE_CMD,
  permission: 'cart_sample.edit',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  input: z.strictObject({
    parentCartId: z.uuid(),
    title: z.string().min(1).max(200),
    channel: z.enum(['counter', 'website']).nullable().optional(),
    lines: z.array(lineInput).max(cartLineMax),
  }),
  output: z.object({ cartId: z.uuid() }),
  audit: { input: ['parentCartId', 'title'], output: ['cartId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  handler() {
    return Promise.resolve({ cartId: id(510) });
  },
});
const lineQuery = defineCollectionQuery({
  name: LINES_QUERY,
  entity: 'cart_sample.cart_line',
  permission: 'cart_sample.view',
  fields: [
    'cart_id',
    'item_id',
    'quantity',
    'unit_price',
    'gift',
    'position',
    'item_title',
    'amount',
  ],
  filters: ['cart_id'],
  sorts: ['position'],
  defaultSort: { field: 'position', dir: 'asc' },
});
const initialQuery = defineQuery({
  name: INITIAL_QUERY,
  permission: 'cart_sample.view',
  input: z.strictObject({ parentCartId: z.uuid() }),
  output: z.object({
    lines: z.array(
      z.object({
        title: z.string(),
        values: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
  handler() {
    return Promise.resolve({ lines: [] });
  },
});
const lineBindings: Record<string, string> = {
  itemId: 'item_id',
  quantity: 'quantity',
  unitPrice: 'unit_price',
  gift: 'gift',
};

/** Cart fixture manifest with one prefilled parent create form of `fields`. */
function manifestFor(fields: readonly string[], key: string): ModuleManifest {
  const cartLine = cartModule.tables.cart_line;
  const views: View[] = structuredClone([...cartModule.admin.views]);
  views.push({
    entity,
    kind: 'form',
    permission: 'cart_sample.view',
    command: createCart.name,
    fields: ['title', 'channel'],
    form: {
      mode: 'create',
      key,
      labelKey: 'orders.cmd.collect',
      bindings: { title: 'title', channel: 'channel' },
      idOutput: 'cartId',
      parent: { input: 'parentCartId', entity },
      lines: {
        input: 'lines',
        entity: 'cart_sample.cart_line',
        parentColumn: 'cart_id',
        query: LINES_QUERY,
        lineIdInput: 'lineId',
        fields: [...fields],
        bindings: Object.fromEntries(
          fields.map((field) => [field, lineBindings[field] ?? field]),
        ),
        min: 1,
        max: cartLineMax,
        initial: {
          query: INITIAL_QUERY,
          input: 'itemId',
          quantityInput: 'quantity',
        },
      },
    },
  });
  return {
    ...cartModule,
    tables: {
      ...cartModule.tables,
      cart_line: {
        ...cartLine,
        columns: {
          ...cartLine.columns,
          gift: {
            kind: 'bool',
            labelKey: 'admin.demo.retail.products.selling',
          },
        },
      },
    },
    commands: [...cartModule.commands, createCart],
    queries: [...cartModule.queries, lineQuery, initialQuery],
    admin: { ...cartModule.admin, views },
  };
}

const modulesOf = (manifest: ModuleManifest) =>
  createModuleRegistry([...platformModules, auxModule, manifest]);
const metadataOf = (
  modules: ReturnType<typeof modulesOf>,
  moduleId: string,
  permissions: readonly string[],
) =>
  workspaceSchema(
    modules.list().filter((module) => module.id === moduleId),
    {
      kind: 'user',
      accountId: workspaceId,
      role: 'owner',
      permissions: new Set(permissions),
    },
  );

interface InitialRow {
  title: string;
  values: Record<string, unknown>;
}
type Call = { name: string; input: Record<string, unknown> };
interface CartFake {
  initial: InitialRow[];
  initialFail: boolean;
  initialCalls: Record<string, unknown>[];
  replies: Record<string, unknown>[];
  commands: Call[];
}

async function cartFake(
  page: Page,
  manifest: ModuleManifest,
): Promise<CartFake> {
  const modules = modulesOf(manifest);
  const meta = metadataOf(modules, 'cart_sample', [
    'cart_sample.view',
    'cart_sample.edit',
  ]);
  const state: CartFake = {
    initial: [],
    initialFail: false,
    initialCalls: [],
    replies: [],
    commands: [],
  };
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
        workspaces: [{ id: workspaceId, name: 'Đơn thử', role: 'owner' }],
        lastWorkspaceId: workspaceId,
      },
    }),
  );
  await page.route(`**/api/w/${workspaceId}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: workspaceId, name: 'Đơn thử' },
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
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name === 'platform.get_workspace_schema')
            return { ok: true, data: meta };
          if (name === INITIAL_QUERY) {
            state.initialCalls.push(input);
            if (state.initialFail) return { ok: false, code: 'query.failed' };
            return { ok: true, data: { lines: state.initial } };
          }
          if (name === 'cart_sample.carts') {
            const ids = z.array(z.string()).optional().parse(input.ids);
            const row = {
              id: cartId,
              title: CART_TITLE,
              state: 'open',
              buyer: null,
              phone: null,
              channel: 'counter',
              party_code: null,
              total: 0,
            };
            return {
              ok: true,
              data: {
                items: !ids || ids.includes(cartId) ? [row] : [],
                nextCursor: null,
              },
            };
          }
          if (name === 'cart_sample.items')
            return { ok: true, data: { items: [], nextCursor: null } };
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
        runId: id(700),
        outputs: [{ cartId: id(510) }],
      },
    });
  });
  return state;
}

const label = (key: keyof typeof vi) => vi[key];
const lineCards = (page: Page) => page.locator('.record-line');
const quantityOf = (card: Locator) =>
  card.locator('[data-field="quantity"] input');
const priceOf = (card: Locator) =>
  card.locator('[data-field="unitPrice"] input');
const giftOf = (card: Locator) =>
  card.locator('[data-field="gift"] input[type="checkbox"]');
const saveButton = (page: Page) =>
  page
    .locator('.record-savebar')
    .getByRole('button', { name: label('orders.cmd.collect'), exact: true });
async function expectTouch(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
}
async function openDetail(page: Page) {
  await page.goto(`/w/${workspaceId}/collections/${entity}/${cartId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(CART_TITLE);
  const commands = page.locator('.record-commands');
  await commands.getByRole('button', { name: vi['admin.page_more'] }).click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: label('orders.cmd.collect') })
    .click();
  await expect(page).toHaveURL(
    new RegExp(
      `/collections/cart_sample\\.cart/${cartId}/add/cart_sample\\.cart/`,
    ),
  );
}
async function openPrefill(page: Page, key: string) {
  await openDetail(page);
  await expect(page).toHaveURL(new RegExp(`/${key}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    label('orders.cmd.collect'),
  );
}

const baseRows: InitialRow[] = [
  {
    title: 'Áo thun basic đen size M',
    values: { itemId: id(1), quantity: 1, unitPrice: 120_000, gift: true },
  },
  {
    title: 'Mũ lưỡi trai',
    values: { itemId: id(2), quantity: 1, unitPrice: 50_000, gift: false },
  },
  {
    title: 'Khăn lụa',
    values: { itemId: id(3), quantity: 1, unitPrice: 90_000, gift: false },
  },
];

test('K01-P7 AC4: prefilled lines keep query order, read-only names, steppers and no add/remove', async ({
  page,
}) => {
  const state = await cartFake(
    page,
    manifestFor(['itemId', 'quantity'], PREFILL),
  );
  state.initial = baseRows;
  await openPrefill(page, PREFILL);
  const cards = lineCards(page);
  await expect(cards).toHaveCount(3);
  await expect(cards.locator('h3')).toHaveText([
    fill(vi['admin.line_title'], { n: '1' }),
    fill(vi['admin.line_title'], { n: '2' }),
    fill(vi['admin.line_title'], { n: '3' }),
  ]);
  await expect(cards.locator('.record-line-item')).toHaveText(
    baseRows.map((row) => row.title),
  );
  for (const index of [0, 1, 2]) {
    const card = cards.nth(index);
    const item = card.locator('.record-line-item');
    await expect(item).toHaveAttribute('role', 'textbox');
    await expect(item).toHaveAttribute('aria-readonly', 'true');
    await expect(card.locator('[data-field="itemId"] input')).toHaveCount(0);
    await expect(quantityOf(card)).toHaveValue('1');
    await expect(card.locator('[data-field="quantity"] button')).toHaveCount(2);
  }
  const first = cards.first();
  const minus = first.locator('[data-field="quantity"] button').first();
  const plus = first.locator('[data-field="quantity"] button').last();
  await minus.click();
  await expect(quantityOf(first)).toHaveValue('0');
  // Zero is the floor of a prefilled line.
  await minus.click();
  await expect(quantityOf(first)).toHaveValue('0');
  await plus.click();
  await expect(quantityOf(first)).toHaveValue('1');
  await expect(page.locator('.record-line-remove')).toHaveCount(0);
  await expect(page.locator('.record-lines-add')).toHaveCount(0);
  await expectNoOverflow(page);
});

test('K01-P7 AC5: zero rows still go to the command; a line error stays on line 3 and keeps the data', async ({
  page,
}) => {
  const state = await cartFake(
    page,
    manifestFor(['itemId', 'quantity'], PREFILL),
  );
  state.initial = baseRows;
  await openPrefill(page, PREFILL);
  const cards = lineCards(page);
  await page.locator('#record-field-title').fill('Đơn khách sỉ');
  await cards.nth(0).locator('[data-field="quantity"] button').first().click();
  await cards.nth(1).locator('[data-field="quantity"] button').first().click();
  await cards.nth(2).locator('[data-field="quantity"] button').last().click();
  await expect(quantityOf(cards.nth(0))).toHaveValue('0');
  await expect(quantityOf(cards.nth(1))).toHaveValue('0');
  await expect(quantityOf(cards.nth(2))).toHaveValue('2');
  const expected = {
    parentCartId: cartId,
    title: 'Đơn khách sỉ',
    lines: [
      { itemId: id(1), quantity: 0 },
      { itemId: id(2), quantity: 0 },
      { itemId: id(3), quantity: 2 },
    ],
  };
  state.replies.push({
    status: 'rejected',
    code: 'command.invalid_input',
    details: {
      paths: ['lines.2.quantity'],
      fieldCodes: { 'lines.2.quantity': 'orders.error.qty' },
    },
  });
  await saveButton(page).click();
  await expect(cards.nth(2).locator('[data-field="quantity"]')).toContainText(
    vi['orders.error.qty'],
  );
  await expect(quantityOf(cards.nth(2))).toBeFocused();
  await expect(quantityOf(cards.nth(2))).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(state.commands[0]?.input).toEqual(expected);
  // The rejection keeps every typed value on screen.
  await expect(quantityOf(cards.nth(0))).toHaveValue('0');
  await expect(quantityOf(cards.nth(1))).toHaveValue('0');
  await expect(quantityOf(cards.nth(2))).toHaveValue('2');
  await expect(page.locator('#record-field-title')).toHaveValue('Đơn khách sỉ');
  await expect(cards).toHaveCount(3);
  await saveButton(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/cart_sample\\.cart/${cartId}$`),
  );
  expect(state.commands).toHaveLength(2);
  expect(state.commands[1]).toEqual({ name: CREATE_CMD, input: expected });
  await expectNoOverflow(page);
});

test('K01-P7 AC6: an empty prefilled query shows the empty line hint and the command refusal at the top of the form', async ({
  page,
}) => {
  const state = await cartFake(
    page,
    manifestFor(['itemId', 'quantity'], PREFILL),
  );
  state.initial = [];
  await openPrefill(page, PREFILL);
  await expect(lineCards(page)).toHaveCount(0);
  await expect(page.locator('.record-lines .record-hint')).toHaveText(
    vi['admin.lines_empty'],
  );
  const save = saveButton(page);
  await expect(save).toBeVisible();
  await expect(save).toBeEnabled();
  await page.locator('#record-field-title').fill('Đơn rỗng');
  state.replies.push({ status: 'rejected', code: 'orders.error.no_lines' });
  await save.click();
  const banner = page.locator('form .record-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText(vi['orders.error.no_lines']);
  expect(state.commands).toHaveLength(1);
  expect(state.commands[0]?.input).toEqual({
    parentCartId: cartId,
    title: 'Đơn rỗng',
    lines: [],
  });
  await expectNoOverflow(page);
});

test('K01-P7 AC6: a failed prefilled query shows the load error and retry, and cannot save', async ({
  page,
}) => {
  const state = await cartFake(
    page,
    manifestFor(['itemId', 'quantity'], PREFILL),
  );
  state.initial = baseRows;
  state.initialFail = true;
  await openDetail(page);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(vi['admin.load_error']);
  const retry = alert.getByRole('button', { name: vi['common.retry'] });
  await expect(retry).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: vi['admin.save'], exact: true }),
  ).toHaveCount(0);
  expect(state.commands).toHaveLength(0);
  expect(state.initialCalls).toHaveLength(1);
  state.initialFail = false;
  await retry.click();
  await expect(lineCards(page)).toHaveCount(3);
  await expect(saveButton(page)).toBeVisible();
  expect(state.initialCalls).toHaveLength(2);
  await expectNoOverflow(page);
});

test('K01-P7 AC7: typed line inputs read grouped numbers, refuse text and toggle bools with Space', async ({
  page,
}) => {
  const typed = manifestFor(['itemId', 'quantity', 'unitPrice', 'gift'], TYPED);
  const state = await cartFake(page, typed);
  state.initial = [
    {
      title: 'Áo thun basic đen size M',
      values: { itemId: id(1), quantity: 1, unitPrice: 120_000, gift: true },
    },
    {
      title: 'Mũ lưỡi trai',
      values: { itemId: id(2), quantity: 1, unitPrice: 50_000, gift: false },
    },
  ];
  await openPrefill(page, TYPED);
  const cards = lineCards(page);
  await expect(cards).toHaveCount(2);
  await page.locator('#record-field-title').fill('Đơn nhập kiểu');
  await expect(quantityOf(cards.nth(0))).toHaveValue('1');
  await expect(priceOf(cards.nth(0))).toHaveValue('120.000');
  await expect(giftOf(cards.nth(0))).toBeChecked();
  await expect(priceOf(cards.nth(1))).toHaveValue('50.000');
  await expect(giftOf(cards.nth(1))).not.toBeChecked();
  for (const index of [0, 1]) {
    await expect(quantityOf(cards.nth(index))).toHaveAttribute(
      'inputmode',
      'numeric',
    );
    await expect(priceOf(cards.nth(index))).toHaveAttribute(
      'inputmode',
      'numeric',
    );
  }
  // Text in an int or money input is refused under that input and not sent.
  await quantityOf(cards.nth(0)).fill('12a');
  await priceOf(cards.nth(0)).fill('1,5');
  await saveButton(page).click();
  await expect(cards.nth(0).locator('[data-field="quantity"]')).toContainText(
    vi['admin.invalid_int'],
  );
  await expect(cards.nth(0).locator('[data-field="unitPrice"]')).toContainText(
    vi['admin.invalid_money'],
  );
  expect(state.commands).toHaveLength(0);
  // Grouped numbers are shown as typed and sent as whole đồng.
  await quantityOf(cards.nth(0)).fill('1.250.000');
  await priceOf(cards.nth(0)).fill('2.500.000');
  await priceOf(cards.nth(1)).fill('1.250.000');
  await expect(giftOf(cards.nth(0))).toBeChecked();
  await giftOf(cards.nth(0)).focus();
  await page.keyboard.press('Space');
  await expect(giftOf(cards.nth(0))).not.toBeChecked();
  await giftOf(cards.nth(1)).focus();
  await page.keyboard.press('Space');
  await expect(giftOf(cards.nth(1))).toBeChecked();
  await saveButton(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/collections/cart_sample\\.cart/${cartId}$`),
  );
  expect(state.commands).toEqual([
    {
      name: CREATE_CMD,
      input: {
        parentCartId: cartId,
        title: 'Đơn nhập kiểu',
        lines: [
          {
            itemId: id(1),
            quantity: 1_250_000,
            unitPrice: 2_500_000,
            gift: false,
          },
          {
            itemId: id(2),
            quantity: 1,
            unitPrice: 1_250_000,
            gift: true,
          },
        ],
      },
    },
  ]);
  await expectNoOverflow(page);
});

test('K01-P7 AC14: at 360px the prefilled form does not scroll sideways and its controls are 44px', async ({
  page,
}) => {
  const state = await cartFake(
    page,
    manifestFor(['itemId', 'quantity', 'gift'], PREFILL),
  );
  state.initial = [
    { ...baseRows[0], title: LONG },
    ...baseRows.slice(1),
  ] as InitialRow[];
  await openPrefill(page, PREFILL);
  await expectNoOverflow(page);
  const buttons = page.locator('.record-form button');
  await expect(buttons).toHaveCount(8);
  for (let index = 0; index < 8; index += 1)
    await expectTouch(buttons.nth(index));
  // The line checkbox: its 44px hit area toggles it from the edge too.
  const hit = page.locator('.record-check-hit').first();
  await expectTouch(hit);
  const box = hit.locator('input[type="checkbox"]');
  // The first prefilled line is a gift, so the edge click unticks it.
  await expect(box).toBeChecked();
  await hit.click({ position: { x: 40, y: 40 } });
  await expect(box).not.toBeChecked();
  const channel = page.locator('#record-field-channel');
  await expect(channel).toBeVisible();
  await expectTouch(channel);
  await expectNoOverflow(page);
});

// --- Keyboard-only flow on a form with child lines (#298, AC12). ---

const slipId = id(520);
const slipItems: SlipItem[] = [
  {
    id: id(1),
    title: 'Áo thun basic đen size M',
    price: 120_000,
    active: true,
  },
  { id: id(2), title: 'Mũ lưỡi trai', price: 50_000, active: true },
];
const slipWorkspace = '00000000-0000-4000-8000-000000000082';

interface SlipFake {
  reads: Call[][];
  quotes: Record<string, unknown>[];
  commands: Call[];
}

async function slipFake(page: Page): Promise<SlipFake> {
  const modules = createModuleRegistry([...platformModules, slipModule]);
  const meta = workspaceSchema(
    modules.list().filter((module) => module.id === 'slip_sample'),
    {
      kind: 'user',
      accountId: slipWorkspace,
      role: 'owner',
      permissions: new Set(['slip_sample.view', 'slip_sample.edit']),
    },
  );
  const byId = new Map(slipItems.map((item) => [item.id, item]));
  const state: SlipFake = { reads: [], quotes: [], commands: [] };
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: slipWorkspace, email: 'keys@example.test' },
        session: { id: 'keys-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'keys@example.test',
        workspaces: [{ id: slipWorkspace, name: 'Phiếu thử', role: 'owner' }],
        lastWorkspaceId: slipWorkspace,
      },
    }),
  );
  await page.route(`**/api/w/${slipWorkspace}/me`, (route) =>
    route.fulfill({
      json: {
        workspace: { id: slipWorkspace, name: 'Phiếu thử' },
        role: 'owner',
        permissions: [],
      },
    }),
  );
  await page.route(`**/api/w/${slipWorkspace}/queries`, async (route) => {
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
      return route.fulfill({ json: { results: [{ ok: true, data: meta }] } });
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
            return {
              ok: true,
              data: computeSlip(
                { rush: z.string().optional().parse(input.rush), lines },
                byId,
              ),
            };
          }
          if (name === 'slip_sample.items')
            return { ok: true, data: { items: slipItems, nextCursor: null } };
          if (name === 'slip_sample.slips')
            return {
              ok: true,
              data: {
                items: [{ id: slipId, title: 'Phiếu có sẵn', rush: 'no' }],
                nextCursor: null,
              },
            };
          if (name === 'slip_sample.slip_lines')
            return { ok: true, data: { items: [], nextCursor: null } };
          return { ok: false, code: 'query.not_found' };
        }),
      },
    });
  });
  await page.route(`**/api/w/${slipWorkspace}/commands`, async (route) => {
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
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000701',
        outputs: [{ slipId }],
      },
    });
  });
  return state;
}

test('K01-P7 AC12: keyboard only adds a line, types, removes lines with focus kept in the list, and saves', async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 768,
    'keyboard flow is desktop',
  );
  const state = await slipFake(page);
  await page.goto(`/w/${slipWorkspace}/collections/slip_sample.slip/new`);
  const addButton = page
    .locator('.record-lines-add')
    .getByRole('button', { name: vi['admin.line_add'], exact: true });
  const title = page.locator('#record-field-title');
  await title.focus();
  await page.keyboard.type('Phiếu bàn phím');
  await expect(title).toHaveValue('Phiếu bàn phím');
  const itemLabel = vi['admin.demo.retail.products.name'];
  const pickName = fill(vi['admin.pick'], { field: itemLabel });
  const itemTitle = slipItems[0]?.title ?? '';
  // Add line 1: the first input of the new line takes the focus.
  await addButton.focus();
  await page.keyboard.press('Enter');
  await expect(lineCards(page)).toHaveCount(1);
  const firstCard = lineCards(page).nth(0);
  const firstItem = firstCard.getByRole('button', {
    name: pickName,
    exact: true,
  });
  await expect(firstItem).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await expect(dialog.getByRole('option', { name: itemTitle })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(firstItem).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(quantityOf(firstCard)).toBeFocused();
  await page.keyboard.type('2');
  await expect(quantityOf(firstCard)).toHaveValue('2');
  // Add line 2 and pick the same item.
  await addButton.focus();
  await page.keyboard.press('Enter');
  await expect(lineCards(page)).toHaveCount(2);
  const secondCard = lineCards(page).nth(1);
  const secondItem = secondCard.getByRole('button', {
    name: pickName,
    exact: true,
  });
  await expect(secondItem).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('option', { name: itemTitle }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(secondItem).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(quantityOf(secondCard)).toBeFocused();
  await page.keyboard.type('3');
  await expect(quantityOf(secondCard)).toHaveValue('3');
  const removeName = fill(vi['admin.line_remove_named'], { name: itemTitle });
  // Removing line 1 moves focus to the line that takes its place.
  await lineCards(page)
    .nth(0)
    .getByRole('button', { name: removeName, exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(lineCards(page)).toHaveCount(1);
  await expect(
    lineCards(page).nth(0).getByRole('button', { name: pickName, exact: true }),
  ).toBeFocused();
  // Removing the last line moves focus to the add button.
  await lineCards(page)
    .nth(0)
    .getByRole('button', { name: removeName, exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(lineCards(page)).toHaveCount(0);
  await expect(page.locator('.record-lines .record-hint')).toHaveText(
    vi['admin.lines_empty'],
  );
  await expect(addButton).toBeFocused();
  // Add one line again with Enter and save with the keyboard.
  await page.keyboard.press('Enter');
  await expect(lineCards(page)).toHaveCount(1);
  const finalCard = lineCards(page).nth(0);
  const finalItem = finalCard.getByRole('button', {
    name: pickName,
    exact: true,
  });
  await expect(finalItem).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(
    page.getByRole('dialog').getByRole('option', { name: itemTitle }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(quantityOf(finalCard)).toBeFocused();
  await page.keyboard.type('2');
  const save = page
    .locator('.record-savebar')
    .getByRole('button', { name: vi['admin.save'], exact: true });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => state.commands.length).toBe(1);
  expect(state.commands[0]).toEqual({
    name: 'slip_sample.create_slip',
    input: {
      title: 'Phiếu bàn phím',
      lines: [{ itemId: id(1), quantity: '2' }],
    },
  });
  await expect(page).toHaveURL(
    new RegExp(`/collections/slip_sample\\.slip/${slipId}$`),
  );
  await expectNoOverflow(page);
});
