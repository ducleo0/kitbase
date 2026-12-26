// K01-P6: multi-pick, header defaults, done sentence, edit by state and
// forms that run at once, on a neutral fixture (ADR-026 §6.8). Metadata is the
// real platform projection of the fixture manifest; the HTTP data plane is a
// fake whose pick and quote use the fixture's own calculation. Runs at 1280px
// and 360px.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { expectNoOverflow } from './auth-helpers.js';
import {
  auxModule,
  cartModule,
  computeCart,
  pickValues,
  type CartItem,
} from '../contract/fixtures/cart-module.js';

const workspaceId = '00000000-0000-4000-8000-000000000061';
const id = (index: number) =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const entity = 'cart_sample.cart';
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_m, key: string) => values[key] ?? '');
// Long names prove rows, lines and toasts wrap at 360px.
const LONG =
  'Áo thun basic đen size M dành cho khách sỉ Nguyễn Thị Phương Thảo-ten-email@example-company.test';
const CODE = 'DH-0001-Khách-sỉ-Nguyễn-Thị-Phương-Thảo-ten@example-company.test';
const registry = createModuleRegistry([
  ...platformModules,
  auxModule,
  cartModule,
]);
const metadata = workspaceSchema(
  registry.list().filter((module) => module.id === cartModule.id),
  {
    kind: 'user',
    accountId: workspaceId,
    role: 'owner',
    permissions: new Set(['cart_sample.view', 'cart_sample.edit']),
  },
);
const named: CartItem[] = [
  {
    id: id(1),
    title: LONG,
    sku: 'AT-DEN-M',
    price: 120_000,
    active: true,
    tracked: true,
  },
  {
    id: id(2),
    title: 'Mũ lưỡi trai',
    sku: 'MU-01',
    price: 50_000,
    active: true,
    tracked: true,
  },
  {
    id: id(3),
    title: 'Khăn lụa',
    sku: 'KH-02',
    price: 90_000,
    active: true,
    tracked: true,
  },
  {
    id: id(4),
    title: 'Thiệp chúc mừng',
    sku: null,
    price: 10_000,
    active: true,
    tracked: false,
  },
  {
    id: id(5),
    title: 'Áo cũ ngừng bán',
    sku: 'AO-CU',
    price: 80_000,
    active: false,
    tracked: true,
  },
];
// Enough selling items for a second page of 25.
const fillers: CartItem[] = Array.from({ length: 26 }, (_, index) => ({
  id: id(100 + index),
  title: `Hàng mẫu số ${String(index + 10)}`,
  sku: `HM-${String(index + 10)}`,
  price: 1_000 * (index + 1),
  active: true,
  tracked: true,
}));
const items = [...named, ...fillers];
const levels: Record<string, number> = { [id(1)]: 12, [id(2)]: 2 };
for (const filler of fillers) levels[filler.id] = 50;
const party = { name: 'Chị Lan Nguyễn', phone: '0901234567' };
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
interface Cart {
  id: string;
  title: string;
  state: string;
  buyer: string | null;
  phone: string | null;
  channel: string | null;
}
type Call = { name: string; input: Record<string, unknown> };
interface Fake {
  carts: Cart[];
  picks: Record<string, unknown>[];
  quotes: Record<string, unknown>[];
  commands: Call[];
  /** Next command replies, in order; then applied. */
  replies: Record<string, unknown>[];
  /** Pick query: `none` has no item at all, `fail` errors once per flag. */
  pick: 'ok' | 'none' | 'fail';
  /** Held command replies: resolved by the test. */
  hold?: Promise<void> | undefined;
}

async function fake(page: Page): Promise<Fake> {
  const state: Fake = {
    carts: [
      {
        id: id(500),
        title: CODE,
        state: 'open',
        buyer: null,
        phone: null,
        channel: 'counter',
      },
      {
        id: id(501),
        title: 'DH-0002',
        state: 'locked',
        buyer: null,
        phone: null,
        channel: 'website',
      },
    ],
    picks: [],
    quotes: [],
    commands: [],
    replies: [],
    pick: 'ok',
  };
  const byId = new Map(items.map((item) => [item.id, item]));
  await page.route('**/api/auth/**', (route) =>
    route.fulfill({
      json: {
        user: { id: workspaceId, email: 'picker@example.test' },
        session: { id: 'picker-fixture' },
      },
    }),
  );
  await page.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        email: 'picker@example.test',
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
    if (queries[0]?.name === 'platform.get_workspace_schema')
      return route.fulfill({
        json: { results: [{ ok: true, data: metadata }] },
      });
    return route.fulfill({
      json: {
        results: queries.map(({ name, input }) => {
          if (name === 'cart_sample.pick_items') {
            state.picks.push(input);
            if (state.pick === 'fail') {
              state.pick = 'ok';
              return { ok: false, code: 'query.failed' };
            }
            const words = fold(z.string().optional().parse(input.q) ?? '')
              .split(/\s+/)
              .filter(Boolean);
            const found = (state.pick === 'none' ? [] : items).filter(
              (item) =>
                item.active &&
                words.every((word) =>
                  fold(`${item.title} ${item.sku ?? ''}`).includes(word),
                ),
            );
            const offset = Number(
              z.string().optional().parse(input.cursor) ?? '0',
            );
            const limit = z.number().optional().parse(input.limit) ?? 25;
            const page = found.slice(offset, offset + limit);
            return {
              ok: true,
              data: {
                items: page.map((item) => ({
                  id: item.id,
                  title: item.title,
                  values: pickValues(item, levels[item.id]),
                })),
                nextCursor:
                  offset + limit < found.length ? String(offset + limit) : null,
              },
            };
          }
          if (name === 'cart_sample.quote_cart') {
            state.quotes.push(input);
            const lines = z
              .array(
                z.object({
                  itemId: z.string().optional(),
                  quantity: z.number().optional(),
                  unitPrice: z.number().optional(),
                }),
              )
              .optional()
              .parse(input.lines);
            const partyCode = z.string().optional().parse(input.partyCode);
            return {
              ok: true,
              data: computeCart(
                { partyCode, lines },
                byId,
                partyCode === 'KH01' ? party : null,
              ),
            };
          }
          if (name === 'cart_sample.carts') {
            const ids = z.array(z.string()).optional().parse(input.ids);
            const rows = state.carts.filter(
              (cart) => !ids || ids.includes(cart.id),
            );
            return {
              ok: true,
              data: {
                items: rows.map((cart) => ({
                  ...cart,
                  party_code: null,
                  total: 0,
                })),
                nextCursor: null,
                ...(input.include &&
                typeof input.include === 'object' &&
                'countsBy' in input.include
                  ? {
                      counts: ['open', 'locked', 'void'].map((value) => ({
                        value,
                        count: rows.filter((row) => row.state === value).length,
                        capped: false,
                      })),
                    }
                  : {}),
              },
            };
          }
          if (name === 'cart_sample.cart_lines')
            return {
              ok: true,
              data: {
                // ca 4: a saved line on an item the pick query leaves out.
                items: [
                  {
                    id: id(601),
                    cart_id: id(500),
                    item_id: id(5),
                    quantity: 2,
                    unit_price: 80_000,
                    position: 1,
                    item_title: 'Áo cũ ngừng bán',
                    amount: 160_000,
                    refs: {
                      item_id: {
                        id: id(5),
                        title: 'Áo cũ ngừng bán',
                        hidden: false,
                      },
                    },
                  },
                ],
                nextCursor: null,
              },
            };
          if (name === 'cart_sample.items')
            return {
              ok: true,
              data: {
                items: items.map((item) => ({
                  id: item.id,
                  title: item.title,
                })),
                nextCursor: null,
              },
            };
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
    if (state.hold) await state.hold;
    const reply = state.replies.shift();
    if (reply) return route.fulfill({ status: 400, json: reply });
    let cartId = z.string().optional().parse(call.input.cartId);
    if (call.name === 'cart_sample.create_cart') {
      cartId = id(510);
      state.carts.push({
        id: cartId,
        title: z.string().parse(call.input.title),
        state: 'open',
        buyer: null,
        phone: null,
        channel: null,
      });
    }
    const cart = state.carts.find((row) => row.id === cartId);
    if (cart && call.name === 'cart_sample.lock_cart') cart.state = 'locked';
    return route.fulfill({
      json: {
        status: 'applied',
        runId: '00000000-0000-4000-8000-000000000700',
        outputs: [{ cartId }],
      },
    });
  });
  return state;
}

const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 768;
const header = (page: Page) => page.locator('.record-commands');
const lineCards = (page: Page) => page.locator('.record-line');
async function expectTouch(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
}
async function openPicker(page: Page) {
  await page
    .locator('.record-lines-add')
    .getByRole('button', { name: vi['orders.pick_items'] })
    .click();
  const dialog = page.getByRole('dialog', { name: vi['orders.pick_items'] });
  await expect(dialog).toBeVisible();
  return dialog;
}
const pickRow = (dialog: Locator, title: string) =>
  dialog.locator('.line-pick-row').filter({ hasText: title });
const submit = (dialog: Locator, n: number) =>
  dialog.getByRole('button', {
    name: fill(vi['orders.pick_submit'], { n: String(n) }),
  });

test('K01-P6 ca 2, 3, 12: the picker reads the pick query, adds picked items, keeps the rest', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  await page.locator('#record-field-title').fill(CODE);
  const dialog = await openPicker(page);
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 768) {
    // ca 12: the whole phone screen; from 768px a dialog.
    const box = await dialog.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(box?.height).toBeGreaterThanOrEqual(viewport.height - 1);
  }
  // ca 12: the search box takes the focus.
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  // ca 2: read at once on open, without q.
  await expect(pickRow(dialog, LONG)).toBeVisible();
  expect(state.picks[0]).toEqual({ limit: 25 });
  // Columns by kind; null drops the column with its label; status with text.
  const first = pickRow(dialog, LONG);
  await expect(first.locator('.line-pick-code')).toHaveText('AT-DEN-M');
  await expect(first.locator('[data-column="price"]')).toHaveText(
    /120\.000\s₫/,
  );
  await expect(first.locator('[data-column="available"]')).toHaveText(
    `12 ${vi['inventory.available_short']}`,
  );
  await expect(first.locator('.line-pick-status')).toHaveCount(0);
  const hat = pickRow(dialog, 'Mũ lưỡi trai');
  await expect(hat.locator('.line-pick-status.warning')).toHaveText(
    vi['inventory.low'],
  );
  await expect(hat.locator('[data-icon="clock"]')).toHaveCount(1);
  const scarf = pickRow(dialog, 'Khăn lụa');
  await expect(scarf.locator('.line-pick-status.danger')).toHaveText(
    vi['inventory.out'],
  );
  await expect(scarf.locator('[data-icon="circle-alert"]')).toHaveCount(1);
  const card = pickRow(dialog, 'Thiệp chúc mừng');
  await expect(card.locator('[data-column="available"]')).toHaveCount(0);
  await expect(card.locator('.line-pick-code')).toHaveCount(0);
  await expect(card.locator('.line-pick-status')).toHaveCount(0);
  // The stopped item is left out by the module's pick query.
  await expect(pickRow(dialog, 'Áo cũ ngừng bán')).toHaveCount(0);
  // Nothing picked: the submit button is off and the hint shows.
  await expect(submit(dialog, 0)).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog).toContainText(vi['orders.pick_none']);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`picker-${info.project.name}.png`),
  });

  // ca 2: the next page with nextCursor when scrolled to the end.
  await dialog.locator('.line-pick-row').last().scrollIntoViewIfNeeded();
  await expect(pickRow(dialog, 'Hàng mẫu số 35')).toBeVisible();
  expect(state.picks.at(-1)).toEqual({ limit: 25, cursor: '25' });

  // ca 2: typing waits 300 ms; one word of two characters before q is sent.
  const before = state.picks.length;
  await dialog.getByRole('searchbox').pressSequentially('khan', { delay: 40 });
  await expect(dialog.locator('.line-pick-row')).toHaveCount(1);
  expect(state.picks.slice(before)).toEqual([{ limit: 25, q: 'khan' }]);
  await dialog.getByRole('searchbox').fill('zzzz');
  await expect(dialog.getByRole('status')).toHaveText(vi['admin.pick_empty']);
  await dialog.getByRole('searchbox').fill('');
  await expect(pickRow(dialog, LONG)).toBeVisible();

  // ca 3: A twice, B once; the live region reads the count of the tap.
  await pickRow(dialog, LONG).click();
  await pickRow(dialog, 'Mũ lưỡi trai').click();
  await pickRow(dialog, LONG).click();
  await expect(dialog.locator('[aria-live="polite"]')).toHaveText(
    fill(vi['orders.picked'], { n: '2' }),
  );
  await expect(pickRow(dialog, LONG)).toHaveAttribute('aria-pressed', 'true');
  await expect(pickRow(dialog, LONG).locator('.line-pick-count')).toHaveText(
    '2',
  );
  await expect(submit(dialog, 3)).not.toHaveAttribute('aria-disabled');
  await expectNoOverflow(page);
  await submit(dialog, 3).click();
  await expect(dialog).toBeHidden();
  // Order of the first tap; the quote fills the unit price.
  await expect(lineCards(page)).toHaveCount(2);
  await expect(lineCards(page).nth(0).locator('.record-line-item')).toHaveText(
    LONG,
  );
  await expect(
    lineCards(page).nth(0).locator('[data-field="quantity"] input'),
  ).toHaveValue('2');
  await expect(lineCards(page).nth(1).locator('.record-line-item')).toHaveText(
    'Mũ lưỡi trai',
  );
  await expect(
    lineCards(page).nth(1).locator('[data-field="quantity"] input'),
  ).toHaveValue('1');
  await expect(
    lineCards(page).nth(0).locator('[data-field="unitPrice"] input'),
  ).toHaveValue('120.000');
  // ca 12: the quantity stepper has 44px buttons.
  const stepper = lineCards(page).nth(1).locator('.record-stepper .btn');
  await expect(stepper).toHaveCount(2);
  await expectTouch(stepper.first());
  await expectTouch(stepper.last());
  await stepper.last().click();
  await expect(
    lineCards(page).nth(1).locator('[data-field="quantity"] input'),
  ).toHaveValue('2');
  await stepper.first().click();
  await stepper.first().click();
  // Minus at 1 keeps 1; the trash button removes the line.
  await expect(
    lineCards(page).nth(1).locator('[data-field="quantity"] input'),
  ).toHaveValue('1');
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`picked-lines-${info.project.name}.png`),
    fullPage: true,
  });

  // ca 3: an item already on a line adds to its quantity, no new line.
  const again = await openPicker(page);
  await pickRow(again, LONG).click();
  await submit(again, 1).click();
  await expect(again).toBeHidden();
  await expect(lineCards(page)).toHaveCount(2);
  await expect(
    lineCards(page).nth(0).locator('[data-field="quantity"] input'),
  ).toHaveValue('3');

  // ca 3: closing without adding changes nothing.
  const closed = await openPicker(page);
  await pickRow(closed, 'Khăn lụa').click();
  await closed.getByRole('button', { name: vi['common.close'] }).click();
  await expect(closed).toBeHidden();
  await expect(lineCards(page)).toHaveCount(2);

  // ca 5: past max nothing is added; the picker keeps the picks and says so.
  const over = await openPicker(page);
  for (const title of [
    'Khăn lụa',
    'Thiệp chúc mừng',
    'Hàng mẫu số 10',
    'Hàng mẫu số 11',
  ])
    await pickRow(over, title).click();
  await submit(over, 4).click();
  await expect(over.getByRole('alert')).toHaveText(
    fill(vi['admin.lines_max'], { max: '5' }),
  );
  await expect(over).toBeVisible();
  await expect(submit(over, 4)).toBeVisible();
  await over.getByRole('button', { name: vi['common.close'] }).click();
  await expect(lineCards(page)).toHaveCount(2);
  // The typed header stays as it was.
  await expect(page.locator('#record-field-title')).toHaveValue(CODE);

  // The command gets the item, the quantity and the price the user saw.
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect.poll(() => state.commands.length).toBe(1);
  expect(state.commands[0]).toMatchObject({
    name: 'cart_sample.create_cart',
    input: {
      title: CODE,
      lines: [
        { itemId: id(1), quantity: 3, unitPrice: 120_000 },
        { itemId: id(2), quantity: 1, unitPrice: 50_000 },
      ],
    },
  });
});

test('K01-P6 ca 5: empty and failing pick query stay inside the picker', async ({
  page,
}) => {
  const state = await fake(page);
  state.pick = 'none';
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  await page.locator('#record-field-title').fill(CODE);
  const dialog = await openPicker(page);
  // No item before any search: the form's own empty sentences.
  await expect(dialog.getByRole('status')).toContainText(vi['catalog.empty']);
  await expect(dialog).toContainText(vi['catalog.empty_body']);
  await dialog.getByRole('button', { name: vi['common.close'] }).click();
  state.pick = 'fail';
  const failing = await openPicker(page);
  await expect(failing.getByRole('alert').first()).toContainText(
    vi['admin.load_error'],
  );
  await failing.getByRole('button', { name: vi['common.retry'] }).click();
  await expect(pickRow(failing, LONG)).toBeVisible();
  await expectNoOverflow(page);
  await failing.getByRole('button', { name: vi['common.close'] }).click();
  // What was typed on the form is still there.
  await expect(page.locator('#record-field-title')).toHaveValue(CODE);
});

test('K01-P6 ca 6, 7: header defaults fill empty and auto inputs, never typed ones', async ({
  page,
}) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  const buyer = page.locator('#record-field-buyer');
  const phone = page.locator('#record-field-phone');
  const channel = page.locator('#record-field-channel');
  await page.locator('#record-field-partyCode').fill('KH01');
  // A new quote output fills the empty inputs.
  await expect(buyer).toHaveValue(party.name);
  await expect(phone).toHaveValue(party.phone);
  await expect(channel).toHaveValue('website');
  // The user types the buyer: it is never refilled, even cleared.
  await buyer.fill('');
  await page.locator('#record-field-partyCode').fill('KH0');
  await expect.poll(() => state.quotes.at(-1)?.partyCode).toBe('KH0');
  // A key gone from defaults empties what defaults filled.
  await expect(phone).toHaveValue('');
  await expect(channel).toHaveValue('website');
  await expect(buyer).toHaveValue('');
  await page.locator('#record-field-partyCode').fill('');
  await expect(channel).toHaveValue('');
  await page.locator('#record-field-partyCode').fill('KH01');
  await expect(phone).toHaveValue(party.phone);
  await expect(buyer).toHaveValue('');
  await expectNoOverflow(page);
});

test('K01-P6 ca 4, 8, 9: done sentence on create and edit; edit by state in "…"', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/new`);
  await page.locator('#record-field-title').fill('DH-0009');
  const dialog = await openPicker(page);
  await pickRow(dialog, 'Mũ lưỡi trai').click();
  await submit(dialog, 1).click();
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  // ca 8: create without parent: the saved record's title.
  await expect(
    page.getByRole('status').filter({
      hasText: fill(vi['orders.done.created'], { code: 'DH-0009' }),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();

  // ca 9: an open record has "Sửa đơn" in "…", before the danger group; no link.
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(500)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(CODE);
  await expect(page.locator('.record-edit')).toHaveCount(0);
  await header(page)
    .getByRole('button', { name: vi['admin.page_more'] })
    .click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    vi['orders.cmd.edit'],
    vi['orders.cmd.cancel'],
  ]);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`edit-menu-${info.project.name}.png`),
  });
  await menu.getByRole('menuitem', { name: vi['orders.cmd.edit'] }).click();
  await expect(page).toHaveURL(new RegExp(`${id(500)}/edit$`));
  // ca 4: a saved line on an item the pick query leaves out keeps its name.
  await expect(lineCards(page).first().locator('.record-line-item')).toHaveText(
    'Áo cũ ngừng bán',
  );
  // The edit form sends the changed input as a patch.
  await page.locator('#record-field-buyer').fill('Anh Bình');
  await page.getByRole('button', { name: vi['admin.save'] }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: fill(vi['orders.done.saved'], { code: CODE }) }),
  ).toBeVisible();
  expect(state.commands.at(-1)).toEqual({
    name: 'cart_sample.update_cart',
    input: { cartId: id(500), buyer: 'Anh Bình' },
  });
  await expectNoOverflow(page);

  // ca 9: a locked record has no way in to edit, on the page or in "…".
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(501)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('DH-0002');
  await expect(page.locator('.record-edit')).toHaveCount(0);
  await expect(
    header(page).getByRole('button', { name: vi['admin.page_more'] }),
  ).toHaveCount(0);
});

test('K01-P6 ca 10: a form with nothing to fill runs at once, locks while running, says why on refusal', async ({
  page,
}, info) => {
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}/${id(500)}`);
  const lock = header(page).getByRole('button', {
    name: vi['orders.cmd.confirm'],
  });
  await expect(lock).toBeVisible();
  // Hold the reply: the button is locked and a second press sends nothing.
  let release = () => {};
  state.hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await lock.click();
  const saving = header(page).getByRole('button', { name: vi['admin.saving'] });
  await expect(saving).toHaveAttribute('aria-disabled', 'true');
  await saving.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  release();
  state.hold = undefined;
  await expect(
    page.getByRole('status').filter({
      hasText: fill(vi['orders.done.confirm'], { code: CODE }),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();
  expect(state.commands).toEqual([
    {
      name: 'cart_sample.lock_cart',
      input: { cartId: id(500), to: 'locked', from: 'open' },
    },
  ]);
  // Read again: now locked, the lock button is gone.
  await expect(
    header(page).getByRole('button', { name: vi['orders.cmd.confirm'] }),
  ).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: info.outputPath(`run-now-${info.project.name}.png`),
  });

  // A refusal after the state moved: the error box at the top, data unchanged.
  const open = state.carts[0];
  if (open) open.state = 'open';
  await page.reload();
  await expect(lock).toBeVisible();
  state.replies.push({
    status: 'rejected',
    code: 'cart_sample.error.state_changed',
  });
  if (open) open.state = 'void';
  await lock.click();
  const banner = page.locator('.record-banner[role="alert"]');
  await expect(banner).toContainText(vi['admin.save_error']);
  await expect(banner).toContainText(
    fill(vi['admin.action_conflict'], { name: CODE, status: '' })
      .split('{status}')[0]
      ?.slice(0, 20) ?? '',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoOverflow(page);

  // The danger form still opens its dialog, though it has no field.
  if (open) open.state = 'open';
  await page.reload();
  await header(page)
    .getByRole('button', { name: vi['admin.page_more'] })
    .click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: vi['orders.cmd.cancel'] })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    vi['orders.cancel.body'],
  );
});

test('K01-P6 ca 10: a status edge whose form runs at once needs no dialog', async ({
  page,
}) => {
  test.skip(!wide(page), 'Sửa trên ô và đổi trạng thái trên dòng chỉ từ 768px');
  const state = await fake(page);
  await page.goto(`/w/${workspaceId}/collections/${entity}`);
  const open = page.locator('.collection-row').filter({ hasText: CODE });
  const locked = page.locator('.collection-row').filter({ hasText: 'DH-0002' });
  await expect(open).toBeVisible();
  // ca 9 (cells of a row outside availableWhen) is covered by the unit test
  // of rowFields: the fixture's edit command has no command inverse, so the
  // grid has no editable cell here.
  await expect(locked).toBeVisible();
  // ca 10: the open → locked edge points at a form that runs at once.
  const cell = open.locator('[data-cell="state"]');
  await cell.click();
  const menu = page.getByRole('menu', { name: vi['orders.field.status'] });
  await expect(menu.getByRole('menuitemradio')).toHaveCount(3);
  await menu.getByRole('menuitemradio').nth(1).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => state.commands.length).toBe(1);
  expect(state.commands[0]).toEqual({
    name: 'cart_sample.lock_cart',
    input: { cartId: id(500), to: 'locked', from: 'open' },
  });
  // ca 10 + §6.8 C: the edge's form runs at once, so the toast says that
  // form's `doneKey` with the source title, and offers undo.
  await expect(
    page.getByRole('status').filter({
      hasText: fill(vi['orders.done.confirm'], { code: CODE }),
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: vi['admin.undo'] }),
  ).toBeVisible();
  await expectNoOverflow(page);
});
