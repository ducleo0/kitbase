// K01-P6: neutral fixtures for the multi-pick of lines, header defaults of a
// quote, the toast after a command, the edit form by state and the command
// that runs at once (ADR-026 §6.8 A–E, §6.6; module-manifest.md §3.9).
//
// `aux_sample` is a dependency with two reads under two permissions: stock
// levels of item keys and a party found by code. `cart_sample` owns items,
// carts and lines. Its pick query reads its own items (stopped ones left
// out), then the levels once through `query(name, input)`; its quote fills
// the buyer and phone of a party code the same way. A viewer who may not run
// a dependency read gets `null` columns or no default, never an error.
import { sql } from 'kysely';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
  defineQuery,
  planLineChanges,
  type CommandContext,
} from '../../../packages/sdk/src/index.js';
import type { CommandActor } from '../../../packages/sdk/src/command.js';
import type { NestedQuery } from '../../../packages/sdk/src/query.js';
import type { StateMachineDef } from '../../../packages/sdk/src/state-machine.js';
import type { ModuleManifest } from '../../../packages/sdk/src/module.js';

type AdminView = NonNullable<ModuleManifest['admin']>['views'][number];
type Context = CommandContext<unknown>;
interface ReadContext {
  actor: CommandActor;
  db: Context['db'];
  workspaceId: string;
  query: NestedQuery;
}

// --- aux_sample: the dependency ---------------------------------------------

export const levelsInput = z.strictObject({
  keys: z.array(z.string().min(1)).max(50),
});
export const levelsOutput = z.object({
  levels: z.array(z.object({ key: z.string(), available: z.number().int() })),
});
const levels = defineQuery({
  name: 'aux_sample.levels',
  permission: 'aux_sample.stock',
  input: levelsInput,
  output: levelsOutput,
  async handler(context: ReadContext, input) {
    if (!input.keys.length) return { levels: [] };
    const rows = (
      await sql<{
        item_key: string;
        available: number;
      }>`select item_key, available from aux_sample.level where workspace_id=${context.workspaceId} and item_key = any(${input.keys}::text[])`.execute(
        context.db,
      )
    ).rows;
    return {
      levels: rows.map((row) => ({
        key: row.item_key,
        available: row.available,
      })),
    };
  },
});
export const partyOutput = z
  .object({
    party: z
      .object({
        name: z.string().meta({ pii: true }),
        phone: z.string().meta({ pii: true }),
      })
      .nullable(),
  })
  .meta({ pii: true });
const findParty = defineQuery({
  name: 'aux_sample.find_party',
  permission: 'aux_sample.people',
  input: z.strictObject({ code: z.string().min(1).max(50) }),
  output: partyOutput,
  async handler(context: ReadContext, input) {
    const row = (
      await sql<{
        name: string;
        phone: string;
      }>`select name, phone from aux_sample.party where workspace_id=${context.workspaceId} and code=${input.code}`.execute(
        context.db,
      )
    ).rows[0];
    return { party: row ?? null };
  },
});
const seed = {
  sources: ['admin'] as 'admin'[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'forbidden' as const,
  emits: [],
  inverse: { kind: 'none' as const, reason: 'fixture seed' },
};
const setLevel = defineCommand({
  ...seed,
  name: 'aux_sample.set_level',
  permission: 'aux_sample.stock',
  input: z.strictObject({
    key: z.string().min(1),
    available: z.number().int(),
  }),
  output: z.object({ key: z.string() }),
  audit: { input: ['key', 'available'], output: ['key'] },
  async handler(ctx: Context, input) {
    await sql`insert into aux_sample.level(workspace_id,id,item_key,available) values (${ctx.workspaceId},${ctx.newId()},${input.key},${input.available}) on conflict (workspace_id, item_key) do update set available=excluded.available`.execute(
      ctx.db,
    );
    return { key: input.key };
  },
});
const createParty = defineCommand({
  ...seed,
  name: 'aux_sample.create_party',
  permission: 'aux_sample.people',
  input: z.strictObject({
    code: z.string().min(1).max(50),
    name: z.string().min(1).max(200),
    phone: z.string().min(1).max(20),
  }),
  output: z.object({ partyId: z.uuid() }),
  audit: { input: ['code'], output: ['partyId'] },
  async handler(ctx: Context, input) {
    const partyId = ctx.newId();
    await sql`insert into aux_sample.party(workspace_id,id,code,name,phone) values (${ctx.workspaceId},${partyId},${input.code},${input.name},${input.phone})`.execute(
      ctx.db,
    );
    return { partyId };
  },
});
export const auxCommands = [setLevel, createParty] as const;
export const auxModule = defineModule({
  id: 'aux_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.items',
  dependsOn: {},
  permissions: [
    { key: 'aux_sample.stock', labelKey: 'admin.demo.reader' },
    { key: 'aux_sample.people', labelKey: 'admin.demo.reader' },
  ],
  tables: {
    level: {
      labelKey: 'admin.demo.items',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        item_key: { kind: 'text' },
        available: { kind: 'int' },
      },
    },
    party: {
      labelKey: 'admin.demo.items',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        code: { kind: 'text' },
        name: { kind: 'text', pii: true },
        phone: { kind: 'phone', pii: true },
      },
    },
  },
  commands: [...auxCommands],
  queries: [levels, findParty],
  events: [],
  migrations: './migrations',
});
export const auxMigrations = new URL('./module-aux/', import.meta.url);

// --- cart_sample: the document ----------------------------------------------

export const cartLineMax = 5;
export const cartStates = ['open', 'locked', 'void'] as const;
export interface CartItem {
  id: string;
  title: string;
  sku: string | null;
  price: number;
  active: boolean;
  tracked: boolean;
}
export interface PickValues {
  sku: string | null;
  price: number;
  available: number | null;
  stock: string | null;
}
/**
 * The values of one pick row (ADR-026 §6.8 A). `available` is the level read
 * from the dependency: `undefined` when the item has no level row yet (a
 * tracked item without one can sell 0), `null` when the viewer may not read
 * levels. An untracked item has no number and no label.
 */
export function pickValues(
  item: CartItem,
  available: number | null | undefined,
): PickValues {
  const base = { sku: item.sku, price: item.price };
  if (!item.tracked || available === null)
    return { ...base, available: null, stock: null };
  const count = available ?? 0;
  return {
    ...base,
    available: count,
    stock: count <= 0 ? 'out' : count <= 3 ? 'low' : null,
  };
}
export interface CartQuote {
  values: { total: number };
  lines: {
    values: { amount: number; item_title: string | null };
    defaults?: { unitPrice: number };
  }[];
  issues: { code: string; field: string }[];
  defaults?: { buyer?: string; phone?: string; channel?: string };
}
interface QuoteSource {
  partyCode?: string | undefined;
  lines?:
    | readonly {
        itemId?: string | undefined;
        quantity?: number | undefined;
        unitPrice?: number | undefined;
      }[]
    | undefined;
}
/**
 * The one calculation of a cart (ADR-026 §6.2): the quote shows it, the
 * commands store it. A party code suggests the channel; the buyer and phone
 * come from the party only when the viewer may read it (ADR-026 §6.8 B).
 */
export function computeCart(
  input: QuoteSource,
  items: ReadonlyMap<string, CartItem>,
  party: { name: string; phone: string } | null | undefined,
): CartQuote {
  const issues: CartQuote['issues'] = [];
  const lines = (input.lines ?? []).map((entry, index) => {
    const item = entry.itemId ? items.get(entry.itemId) : undefined;
    if (entry.itemId && !item?.active)
      issues.push({
        code: 'cart_sample.error.item_unavailable',
        field: `lines.${String(index)}.itemId`,
      });
    const usable = item?.active ? item : undefined;
    const price = entry.unitPrice ?? usable?.price ?? 0;
    return {
      values: {
        amount: usable ? price * (entry.quantity ?? 0) : 0,
        item_title: item?.title ?? null,
      },
      ...(usable && entry.unitPrice === undefined
        ? { defaults: { unitPrice: usable.price } }
        : {}),
    };
  });
  const code = input.partyCode?.trim();
  return {
    values: { total: lines.reduce((sum, line) => sum + line.values.amount, 0) },
    lines,
    issues,
    ...(code
      ? {
          defaults: {
            channel: 'website',
            ...(party ? { buyer: party.name, phone: party.phone } : {}),
          },
        }
      : {}),
  };
}

async function readItems(
  db: Context['db'],
  workspaceId: string,
  ids: readonly (string | undefined)[],
) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map<string, CartItem>();
  const rows = (
    await sql<CartItem>`select id, title, sku, price, active, tracked from cart_sample.item where workspace_id=${workspaceId} and id = any(${wanted}::uuid[])`.execute(
      db,
    )
  ).rows;
  return new Map(rows.map((row) => [row.id, row]));
}
/** A dependency read the viewer may not run is "no value", not a failure. */
async function readOrHide<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Error && error.message === 'workspace.forbidden')
      return null;
    throw error;
  }
}

const write = {
  permission: 'cart_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const cartOutput = z.object({ cartId: z.uuid() });
const line = z.strictObject({
  lineId: z.uuid().optional(),
  itemId: z.uuid(),
  quantity: z.number().int().min(1).max(9999),
  unitPrice: z.number().int().min(0).optional(),
});
const lines = z.array(line).max(cartLineMax);
const channel = z.enum(['counter', 'website']);
const header = {
  title: z.string().trim().min(1).max(200),
  partyCode: z.string().max(50).optional(),
  buyer: z.string().max(200).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  channel: channel.nullable().optional(),
};
type LineInput = z.infer<typeof line>;
function rejectIssues(ctx: Context, quote: CartQuote) {
  const issue = quote.issues[0];
  if (issue) ctx.reject(issue.code, [issue.field], { field: issue.field });
}
async function insertLine(
  ctx: Context,
  cartId: string,
  index: number,
  entry: LineInput,
  items: ReadonlyMap<string, CartItem>,
  values: CartQuote['lines'][number]['values'],
) {
  const price = entry.unitPrice ?? items.get(entry.itemId)?.price ?? 0;
  await sql`insert into cart_sample.cart_line(workspace_id,id,cart_id,item_id,quantity,unit_price,position,item_title,amount) values (${ctx.workspaceId},${ctx.newId()},${cartId},${entry.itemId},${entry.quantity},${price},${index},${values.item_title ?? ''},${values.amount})`.execute(
    ctx.db,
  );
}
const createCart = defineCommand({
  ...write,
  name: 'cart_sample.create_cart',
  input: z.strictObject({ ...header, lines: lines.min(1) }),
  output: cartOutput,
  audit: { output: ['cartId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: Context, input) {
    const items = await readItems(
      ctx.db,
      ctx.workspaceId,
      input.lines.map((entry) => entry.itemId),
    );
    const quote = computeCart(input, items, undefined);
    rejectIssues(ctx, quote);
    const cartId = ctx.newId();
    await sql`insert into cart_sample.cart(workspace_id,id,title,party_code,buyer,phone,channel,total) values (${ctx.workspaceId},${cartId},${input.title},${input.partyCode ?? null},${input.buyer ?? null},${input.phone ?? null},${input.channel ?? null},${quote.values.total})`.execute(
      ctx.db,
    );
    for (const [index, entry] of input.lines.entries())
      await insertLine(
        ctx,
        cartId,
        index,
        entry,
        items,
        quote.lines[index]?.values ?? { amount: 0, item_title: null },
      );
    return { cartId };
  },
});
interface StoredLine {
  id: string;
  item_id: string;
  quantity: number;
  unit_price: number;
}
/** ADR-026 §6.8 D: the edit form hides outside `open`; the command decides. */
const updateCart = defineCommand({
  ...write,
  name: 'cart_sample.update_cart',
  input: z.strictObject({
    cartId: z.uuid(),
    title: header.title.optional(),
    buyer: header.buyer,
    phone: header.phone,
    channel: header.channel,
    lines: lines.min(1).optional(),
  }),
  output: cartOutput,
  audit: { input: ['cartId'], output: ['cartId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: Context, input) {
    const current = (
      await sql<{
        state: string;
      }>`select state from cart_sample.cart where workspace_id=${ctx.workspaceId} and id=${input.cartId} for update`.execute(
        ctx.db,
      )
    ).rows[0];
    if (!current) return ctx.reject('cart_sample.error.missing', ['cartId']);
    if (current.state !== 'open')
      return ctx.reject('cart_sample.error.locked', ['cartId']);
    const stored = (
      await sql<StoredLine>`select id, item_id, quantity, unit_price from cart_sample.cart_line where workspace_id=${ctx.workspaceId} and cart_id=${input.cartId} order by position, id`.execute(
        ctx.db,
      )
    ).rows;
    const next =
      input.lines ??
      stored.map((row) => ({
        lineId: row.id,
        itemId: row.item_id,
        quantity: row.quantity,
        unitPrice: row.unit_price,
      }));
    const items = await readItems(
      ctx.db,
      ctx.workspaceId,
      next.map((entry) => entry.itemId),
    );
    const quote = computeCart({ lines: next }, items, undefined);
    rejectIssues(ctx, quote);
    if (input.lines) {
      const planned = planLineChanges(
        stored.map((row) => row.id),
        input.lines,
        { input: 'lines', lineIdInput: 'lineId' },
      );
      if (!planned.ok)
        return ctx.reject(`cart_sample.error.${planned.reason}`, [
          planned.path,
        ]);
      for (const id of planned.plan.remove)
        await sql`delete from cart_sample.cart_line where workspace_id=${ctx.workspaceId} and id=${id}`.execute(
          ctx.db,
        );
      for (const kept of planned.plan.keep) {
        const values = quote.lines[kept.index]?.values;
        const price =
          kept.line.unitPrice ?? items.get(kept.line.itemId)?.price ?? 0;
        if (values)
          await sql`update cart_sample.cart_line set item_id=${kept.line.itemId}, quantity=${kept.line.quantity}, unit_price=${price}, position=${kept.index}, item_title=${values.item_title ?? ''}, amount=${values.amount} where workspace_id=${ctx.workspaceId} and id=${kept.id}`.execute(
            ctx.db,
          );
      }
      for (const added of planned.plan.insert)
        await insertLine(
          ctx,
          input.cartId,
          added.index,
          added.line,
          items,
          quote.lines[added.index]?.values ?? { amount: 0, item_title: null },
        );
    }
    await sql`update cart_sample.cart set title=coalesce(${input.title ?? null}::text, title), buyer=case when ${input.buyer !== undefined} then ${input.buyer ?? null}::text else buyer end, phone=case when ${input.phone !== undefined} then ${input.phone ?? null}::text else phone end, channel=case when ${input.channel !== undefined} then ${input.channel ?? null}::text else channel end, total=${quote.values.total} where workspace_id=${ctx.workspaceId} and id=${input.cartId}`.execute(
      ctx.db,
    );
    return { cartId: input.cartId };
  },
});
/** Undo of a move puts the previous state back (C03). */
const revertCart = defineCommand({
  name: 'cart_sample.revert_cart',
  permission: 'cart_sample.edit',
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.strictObject({ cartId: z.uuid(), state: z.enum(cartStates) }),
  output: cartOutput,
  audit: { input: ['cartId', 'state'], output: ['cartId'] },
  inverse: { kind: 'none', reason: 'fixture undo' },
  async handler(ctx: Context, input) {
    await sql`update cart_sample.cart set state=${input.state} where workspace_id=${ctx.workspaceId} and id=${input.cartId}`.execute(
      ctx.db,
    );
    return { cartId: input.cartId };
  },
});
/** One edge command; the state machine and the action forms share it. */
const moveCommand = <To extends string, From extends string>(
  name: string,
  to: To,
  from: From,
) =>
  defineCommand({
    ...write,
    name,
    input: z.strictObject({
      cartId: z.uuid(),
      to: z.literal(to),
      from: z.literal(from),
    }),
    output: cartOutput,
    audit: { input: ['cartId', 'to', 'from'], output: ['cartId'] },
    inverse: {
      kind: 'command',
      build: ({ input }) => [
        {
          name: 'cart_sample.revert_cart',
          input: { cartId: input.cartId, state: input.from },
        },
      ],
    },
    async handler(ctx: Context, input) {
      const current = (
        await sql<{
          state: string;
        }>`select state from cart_sample.cart where workspace_id=${ctx.workspaceId} and id=${input.cartId} for update`.execute(
          ctx.db,
        )
      ).rows[0];
      if (!current) return ctx.reject('cart_sample.error.missing', ['cartId']);
      // The button was only a hint (ADR-026 §6.3): the state decides.
      if (current.state !== input.from)
        return ctx.reject('cart_sample.error.state_changed', ['from']);
      await sql`update cart_sample.cart set state=${input.to} where workspace_id=${ctx.workspaceId} and id=${input.cartId}`.execute(
        ctx.db,
      );
      return { cartId: input.cartId };
    },
  });
const lockCart = moveCommand('cart_sample.lock_cart', 'locked', 'open');
const unlockCart = moveCommand('cart_sample.unlock_cart', 'open', 'locked');
const voidCart = moveCommand('cart_sample.void_cart', 'void', 'open');
const createItem = defineCommand({
  ...write,
  agent: 'forbidden',
  name: 'cart_sample.create_item',
  input: z.strictObject({
    title: z.string().min(1).max(200),
    sku: z.string().max(50).nullable(),
    price: z.number().int().min(0),
    active: z.boolean(),
    tracked: z.boolean(),
  }),
  output: z.object({ itemId: z.uuid() }),
  audit: { output: ['itemId'] },
  inverse: { kind: 'none', reason: 'fixture seed' },
  async handler(ctx: Context, input) {
    const itemId = ctx.newId();
    await sql`insert into cart_sample.item(workspace_id,id,title,sku,price,active,tracked) values (${ctx.workspaceId},${itemId},${input.title},${input.sku},${input.price},${input.active},${input.tracked})`.execute(
      ctx.db,
    );
    return { itemId };
  },
});
export const cartCommands = [
  createItem,
  createCart,
  updateCart,
  revertCart,
  lockCart,
  unlockCart,
  voidCart,
] as const;

export const pickInput = z.strictObject({
  q: z.string().max(200).optional(),
  cursor: z.string().nullable().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
export const pickOutput = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      values: z.object({
        sku: z.string().nullable(),
        price: z.number().int(),
        available: z.number().int().nullable(),
        stock: z.string().nullable(),
      }),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type PickOutput = z.infer<typeof pickOutput>;
/**
 * ADR-026 §6.8 A: the module's pick query. Selling items only, searched by
 * every word of `q` in the title or SKU, ordered by title; then one read of
 * the levels of the page from the dependency, under the viewer's permission.
 */
export const pickItems = defineQuery({
  name: 'cart_sample.pick_items',
  permission: 'cart_sample.view',
  input: pickInput,
  output: pickOutput,
  async handler(context: ReadContext, input) {
    const limit = input.limit ?? 25;
    const offset = /^(?:0|[1-9][0-9]{0,5})$/.test(input.cursor ?? '')
      ? Number(input.cursor)
      : 0;
    const words = (input.q ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 0);
    const match = words.length
      ? sql.join(
          words.map(
            (word) =>
              sql`position(${word} in lower(title || ' ' || coalesce(sku, ''))) > 0`,
          ),
          sql` and `,
        )
      : sql`true`;
    const rows = (
      await sql<CartItem>`select id, title, sku, price, active, tracked from cart_sample.item where workspace_id=${context.workspaceId} and active and ${match} order by title collate "vi-x-icu", id limit ${limit + 1} offset ${offset}`.execute(
        context.db,
      )
    ).rows;
    const page = rows.slice(0, limit);
    const read = await readOrHide(() =>
      context.query('aux_sample.levels', {
        keys: page.filter((item) => item.tracked).map((item) => item.id),
      }),
    );
    const found =
      read === null
        ? null
        : new Map(
            levelsOutput
              .parse(read)
              .levels.map((level) => [level.key, level.available]),
          );
    return {
      items: page.map((item) => ({
        id: item.id,
        title: item.title,
        values: pickValues(item, found === null ? null : found.get(item.id)),
      })),
      nextCursor: rows.length > limit ? String(offset + limit) : null,
    };
  },
});
const quoteLine = z.strictObject({
  lineId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  quantity: z.number().int().optional(),
  unitPrice: z.number().int().optional(),
});
export const quoteInput = z.strictObject({
  cartId: z.uuid().optional(),
  title: z.string().max(200).optional(),
  partyCode: z.string().max(50).optional(),
  buyer: z.string().max(200).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  channel: channel.nullable().optional(),
  lines: z.array(quoteLine).max(cartLineMax).optional(),
});
export const quoteOutput = z
  .object({
    values: z.object({ total: z.number().int() }),
    lines: z.array(
      z.object({
        values: z.object({
          amount: z.number().int(),
          item_title: z.string().nullable(),
        }),
        defaults: z.object({ unitPrice: z.number().int() }).optional(),
      }),
    ),
    issues: z.array(z.object({ code: z.string(), field: z.string() })),
    // ADR-026 §6.8 B: header values suggested to the create form.
    defaults: z
      .object({
        buyer: z.string().meta({ pii: true }).optional(),
        phone: z.string().meta({ pii: true }).optional(),
        channel: channel.optional(),
      })
      .optional(),
  })
  // ADR-026 §6.2, ADR-009 §7: the buyer is personal data.
  .meta({ pii: true });
export const quoteCart = defineQuery({
  name: 'cart_sample.quote_cart',
  permission: 'cart_sample.view',
  input: quoteInput,
  output: quoteOutput,
  async handler(context: ReadContext, input) {
    const code = input.partyCode?.trim();
    const party = code
      ? await readOrHide(async () =>
          partyOutput.parse(
            await context.query('aux_sample.find_party', { code }),
          ),
        )
      : null;
    return computeCart(
      input,
      await readItems(
        context.db,
        context.workspaceId,
        (input.lines ?? []).map((entry) => entry.itemId),
      ),
      party?.party,
    ) as z.infer<typeof quoteOutput>;
  },
});
const listItems = defineCollectionQuery({
  name: 'cart_sample.items',
  entity: 'cart_sample.item',
  permission: 'cart_sample.view',
  fields: ['title', 'sku', 'price', 'active'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
});
export const listCarts = defineCollectionQuery({
  name: 'cart_sample.carts',
  entity: 'cart_sample.cart',
  permission: 'cart_sample.view',
  fields: [
    'title',
    'party_code',
    'buyer',
    'phone',
    'channel',
    'state',
    'total',
  ],
  filters: ['state'],
  countsBy: ['state'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
});
export const listCartLines = defineCollectionQuery({
  name: 'cart_sample.cart_lines',
  entity: 'cart_sample.cart_line',
  permission: 'cart_sample.view',
  fields: [
    'cart_id',
    'item_id',
    'quantity',
    'unit_price',
    'position',
    'item_title',
    'amount',
  ],
  filters: ['cart_id'],
  sorts: ['position'],
  defaultSort: { field: 'position', dir: 'asc' },
});

/** Edges; `lock` opens a form with no field, so it runs at once (§6.8 E). */
export const cartFlow: StateMachineDef = {
  entity: 'cart_sample.cart',
  field: 'state',
  transitions: [
    {
      from: 'open',
      to: 'locked',
      command: 'cart_sample.lock_cart',
      idInput: 'cartId',
      toInput: 'to',
      expectedFromInput: 'from',
      form: 'lock',
    },
    {
      from: 'locked',
      to: 'open',
      command: 'cart_sample.unlock_cart',
      idInput: 'cartId',
      toInput: 'to',
      expectedFromInput: 'from',
    },
    {
      from: 'open',
      to: 'void',
      command: 'cart_sample.void_cart',
      idInput: 'cartId',
      toInput: 'to',
      expectedFromInput: 'from',
      form: 'void',
    },
  ],
};
export const cartPicker = {
  input: 'itemId',
  quantityInput: 'quantity',
  query: 'cart_sample.pick_items',
  columns: [
    { field: 'sku', kind: 'code' },
    { field: 'price', kind: 'money' },
    { field: 'available', kind: 'int', labelKey: 'inventory.available_short' },
  ],
  status: {
    field: 'stock',
    values: {
      low: { key: 'inventory.low', tone: 'warning' },
      out: { key: 'inventory.out', tone: 'danger' },
    },
  },
  keys: {
    title: 'orders.pick_items',
    hint: 'orders.pick_none',
    picked: 'orders.picked',
    submit: 'orders.pick_submit',
    empty: 'catalog.empty',
    emptyBody: 'catalog.empty_body',
  },
};
export const cartLines = {
  input: 'lines',
  entity: 'cart_sample.cart_line',
  parentColumn: 'cart_id',
  query: 'cart_sample.cart_lines',
  lineIdInput: 'lineId',
  fields: ['itemId', 'quantity', 'unitPrice'],
  bindings: {
    itemId: 'item_id',
    quantity: 'quantity',
    unitPrice: 'unit_price',
  },
  min: 1,
  max: cartLineMax,
  picker: cartPicker,
};
const formBase = {
  entity: 'cart_sample.cart',
  kind: 'form',
  permission: 'cart_sample.view',
} as const;
export const createForm: AdminView = {
  ...formBase,
  command: 'cart_sample.create_cart',
  fields: ['title', 'partyCode', 'buyer', 'phone', 'channel'],
  form: {
    mode: 'create',
    doneKey: 'orders.done.created',
    bindings: {
      title: 'title',
      partyCode: 'party_code',
      buyer: 'buyer',
      phone: 'phone',
      channel: 'channel',
    },
    idOutput: 'cartId',
    lines: cartLines,
    quote: 'cart_sample.quote_cart',
  },
};
export const editForm: AdminView = {
  ...formBase,
  query: 'cart_sample.carts',
  command: 'cart_sample.update_cart',
  fields: ['title', 'buyer', 'phone', 'channel'],
  form: {
    mode: 'edit',
    labelKey: 'orders.cmd.edit',
    doneKey: 'orders.done.saved',
    placement: 'menu',
    availableWhen: { field: 'state', in: ['open'] },
    bindings: {
      title: 'title',
      buyer: 'buyer',
      phone: 'phone',
      channel: 'channel',
    },
    idInput: 'cartId',
    idOutput: 'cartId',
    lines: cartLines,
    quote: 'cart_sample.quote_cart',
  },
};
/** No field, no lines, no sentence, no tone: runs at once (§6.8 E). */
export const lockForm: AdminView = {
  ...formBase,
  command: 'cart_sample.lock_cart',
  fields: [],
  form: {
    mode: 'action',
    key: 'lock',
    labelKey: 'orders.cmd.confirm',
    doneKey: 'orders.done.confirm',
    availableWhen: { field: 'state', in: ['open'] },
    bindings: {},
    idInput: 'cartId',
    idOutput: 'cartId',
  },
};
/** No field but a danger tone and a sentence: still a dialog (§6.8 E). */
export const voidForm: AdminView = {
  ...formBase,
  command: 'cart_sample.void_cart',
  fields: [],
  form: {
    mode: 'action',
    key: 'void',
    labelKey: 'orders.cmd.cancel',
    bodyKey: 'orders.cancel.body',
    tone: 'danger',
    doneKey: 'orders.done.cancel',
    availableWhen: { field: 'state', in: ['open'] },
    bindings: {},
    idInput: 'cartId',
    idOutput: 'cartId',
  },
};
export const cartModule = defineModule({
  id: 'cart_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.retail.orders',
  dependsOn: { aux_sample: '^1.0.0' },
  permissions: [
    { key: 'cart_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'cart_sample.edit', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    item: {
      labelKey: 'admin.demo.retail.products',
      titleField: 'title',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: { kind: 'text', labelKey: 'admin.demo.retail.products.name' },
        sku: { kind: 'text', labelKey: 'catalog.field.sku' },
        price: { kind: 'money', labelKey: 'admin.demo.retail.products.price' },
        active: {
          kind: 'bool',
          labelKey: 'admin.demo.retail.products.selling',
        },
        tracked: { kind: 'bool' },
      },
    },
    cart: {
      labelKey: 'admin.demo.retail.orders',
      titleField: 'title',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: { kind: 'text', labelKey: 'orders.field.code' },
        party_code: { kind: 'text', labelKey: 'orders.field.customer' },
        buyer: { kind: 'text', labelKey: 'orders.field.recipient', pii: true },
        phone: {
          kind: 'phone',
          labelKey: 'orders.field.recipient_phone',
          pii: true,
        },
        channel: {
          kind: 'enum',
          labelKey: 'orders.field.channel',
          enumValues: ['counter', 'website'],
        },
        state: {
          kind: 'enum',
          labelKey: 'orders.field.status',
          enumValues: [...cartStates],
          readOnly: true,
        },
        total: {
          kind: 'money',
          labelKey: 'orders.field.total',
          readOnly: true,
        },
      },
    },
    cart_line: {
      labelKey: 'orders.block.lines',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        cart_id: { kind: 'ref', ref: 'cart_sample.cart' },
        item_id: {
          kind: 'ref',
          labelKey: 'admin.demo.retail.products.name',
          ref: 'cart_sample.item',
        },
        quantity: { kind: 'int', labelKey: 'orders.line.qty' },
        unit_price: { kind: 'money', labelKey: 'orders.line.price' },
        position: { kind: 'int', readOnly: true },
        item_title: {
          kind: 'text',
          labelKey: 'admin.demo.retail.products.name',
          readOnly: true,
        },
        amount: {
          kind: 'money',
          labelKey: 'orders.line.amount',
          readOnly: true,
        },
      },
    },
  },
  stateMachines: { cart_flow: cartFlow },
  commands: [...cartCommands],
  queries: [listItems, listCarts, listCartLines, pickItems, quoteCart],
  events: [],
  migrations: './migrations',
  agent: {
    tools: [
      { use: 'cart_sample.quote_cart' },
      { use: 'cart_sample.pick_items' },
    ],
  },
  admin: {
    referenceQueries: { 'cart_sample.item': 'cart_sample.items' },
    views: [
      {
        entity: 'cart_sample.cart',
        kind: 'list',
        permission: 'cart_sample.view',
        query: 'cart_sample.carts',
        columns: ['title', 'state', 'total'],
        moveWith: 'stateMachine:cart_flow',
      },
      {
        entity: 'cart_sample.cart',
        kind: 'detail',
        permission: 'cart_sample.view',
        query: 'cart_sample.carts',
        columns: ['title', 'buyer', 'phone', 'channel', 'state', 'total'],
      },
      {
        entity: 'cart_sample.cart',
        kind: 'kanban',
        permission: 'cart_sample.view',
        query: 'cart_sample.carts',
        columns: ['title', 'state', 'total'],
        groupBy: 'state',
        moveWith: 'stateMachine:cart_flow',
      },
      createForm,
      editForm,
      lockForm,
      voidForm,
    ],
  },
});
export const cartMigrations = new URL('./module-cart/', import.meta.url);
