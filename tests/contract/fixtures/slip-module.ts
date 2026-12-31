// K01-P3: neutral document fixture with child lines and a quote query
// (ADR-026 §6.1, §6.2, §6.4, §6.5). A "slip" has lines that pick an item and
// a quantity; one shared calculation serves both the quote and the commands.
// Quantities are digit strings only because the admin has no `int` input yet
// (K01-P1); the contract under test does not depend on the column kind.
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

export const slipLinesInput = 'lines';
export const slipLineMax = 20;
export const rushFee = 10_000;
const quantity = z
  .string()
  .regex(/^[1-9][0-9]{0,3}$/, 'slip_sample.error.quantity');
const rush = z.enum(['no', 'yes']);
const line = z.strictObject({
  lineId: z.uuid().optional(),
  itemId: z.uuid(),
  quantity,
  note: z.string().max(200).nullable().optional(),
});
export type SlipLineInput = z.infer<typeof line>;
const lines = z.array(line).max(slipLineMax);

export interface SlipItem {
  id: string;
  title: string;
  price: number;
  active: boolean;
}
export interface SlipQuote {
  values: { subtotal: number; total: number };
  lines: {
    values: { amount: number; item_title: string | null };
    defaults?: { quantity: string };
  }[];
  issues: { code: string; field: string }[];
}

/**
 * The one calculation of a slip (ADR-026 §6.2): the quote shows it while the
 * user types and the commands store it, so both always agree.
 */
export function computeSlip(
  input: {
    rush?: string | undefined;
    lines?:
      | readonly {
          itemId?: string | undefined;
          quantity?: string | undefined;
        }[]
      | undefined;
  },
  items: ReadonlyMap<string, SlipItem>,
): SlipQuote {
  const issues: SlipQuote['issues'] = [];
  const computed = (input.lines ?? []).map((entry, index) => {
    const item = entry.itemId ? items.get(entry.itemId) : undefined;
    if (entry.itemId && !item?.active)
      issues.push({
        code: 'slip_sample.error.item_unavailable',
        field: `${slipLinesInput}.${String(index)}.itemId`,
      });
    const count = /^[1-9][0-9]{0,3}$/.test(entry.quantity ?? '')
      ? Number(entry.quantity)
      : 0;
    const usable = item?.active ? item : undefined;
    return {
      values: {
        amount: usable ? usable.price * count : 0,
        item_title: item?.title ?? null,
      },
      ...(usable && !entry.quantity ? { defaults: { quantity: '1' } } : {}),
    };
  });
  const subtotal = computed.reduce((sum, row) => sum + row.values.amount, 0);
  return {
    values: {
      subtotal,
      total: subtotal + (input.rush === 'yes' ? rushFee : 0),
    },
    lines: computed,
    issues,
  };
}

type Context = CommandContext<unknown>;
async function readItems(
  db: Context['db'],
  workspaceId: string,
  ids: readonly (string | undefined)[],
) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map<string, SlipItem>();
  // One read for every line (ADR-026 §6.2 performance target).
  const rows = (
    await sql<SlipItem>`select id, title, price, active from slip_sample.item where workspace_id=${workspaceId} and id = any(${wanted}::uuid[])`.execute(
      db,
    )
  ).rows;
  return new Map(rows.map((row) => [row.id, row]));
}
/** The command re-checks what the quote only reported (ADR-026 §6.2). */
function rejectIssues(ctx: Context, quote: SlipQuote) {
  const issue = quote.issues[0];
  if (issue) ctx.reject(issue.code, [issue.field], { field: issue.field });
}
async function writeTotals(ctx: Context, slipId: string, quote: SlipQuote) {
  await sql`update slip_sample.slip set subtotal=${quote.values.subtotal}, total=${quote.values.total} where workspace_id=${ctx.workspaceId} and id=${slipId} and (subtotal, total) is distinct from (${quote.values.subtotal}::int, ${quote.values.total}::int)`.execute(
    ctx.db,
  );
}
async function insertLine(
  ctx: Context,
  slipId: string,
  index: number,
  entry: SlipLineInput,
  values: SlipQuote['lines'][number]['values'],
) {
  await sql`insert into slip_sample.slip_line(workspace_id,id,slip_id,item_id,quantity,note,position,item_title,amount) values (${ctx.workspaceId},${ctx.newId()},${slipId},${entry.itemId},${entry.quantity},${entry.note ?? null},${index},${values.item_title ?? ''},${values.amount})`.execute(
    ctx.db,
  );
}

const write = {
  permission: 'slip_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const createItem = defineCommand({
  ...write,
  name: 'slip_sample.create_item',
  input: z.strictObject({
    title: z.string().min(1).max(200),
    price: z.number().int().min(0),
    cost: z.number().int().min(0).optional(),
    active: z.boolean().optional(),
  }),
  output: z.object({ itemId: z.uuid() }),
  audit: { output: ['itemId'] },
  inverse: { kind: 'none', reason: 'fixture seed' },
  async handler(ctx: Context, input) {
    const itemId = ctx.newId();
    await sql`insert into slip_sample.item(workspace_id,id,title,price,cost,active) values (${ctx.workspaceId},${itemId},${input.title},${input.price},${input.cost ?? 0},${input.active ?? true})`.execute(
      ctx.db,
    );
    return { itemId };
  },
});
const header = {
  title: z.string().trim().min(1).max(200),
  rush: rush.optional(),
};
const createSlip = defineCommand({
  ...write,
  name: 'slip_sample.create_slip',
  input: z.strictObject({ ...header, [slipLinesInput]: lines.min(1) }),
  output: z.object({ slipId: z.uuid() }),
  audit: { output: ['slipId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: Context, input) {
    const quote = computeSlip(
      input,
      await readItems(
        ctx.db,
        ctx.workspaceId,
        input.lines.map((entry) => entry.itemId),
      ),
    );
    rejectIssues(ctx, quote);
    if (input.lines.some((entry) => entry.lineId))
      ctx.reject('command.invalid_input', ['lines']);
    const slipId = ctx.newId();
    await sql`insert into slip_sample.slip(workspace_id,id,title,rush) values (${ctx.workspaceId},${slipId},${input.title},${input.rush ?? 'no'})`.execute(
      ctx.db,
    );
    for (const [index, entry] of input.lines.entries())
      await insertLine(
        ctx,
        slipId,
        index,
        entry,
        quote.lines[index]?.values ?? { amount: 0, item_title: null },
      );
    await writeTotals(ctx, slipId, quote);
    return { slipId };
  },
});
interface StoredLine {
  id: string;
  item_id: string;
  quantity: string;
  note: string | null;
  position: number;
  item_title: string;
  amount: number;
}
const updateSlip = defineCommand({
  ...write,
  name: 'slip_sample.update_slip',
  input: z.strictObject({
    slipId: z.uuid(),
    title: header.title.optional(),
    rush: header.rush,
    [slipLinesInput]: lines.min(1).optional(),
  }),
  output: z.object({ slipId: z.uuid() }),
  audit: { input: ['slipId'], output: ['slipId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  async handler(ctx: Context, input) {
    const current = (
      await sql<{
        rush: string;
      }>`select rush from slip_sample.slip where workspace_id=${ctx.workspaceId} and id=${input.slipId} for update`.execute(
        ctx.db,
      )
    ).rows[0];
    if (!current) return ctx.reject('slip_sample.error.missing', ['slipId']);
    const stored = (
      await sql<StoredLine>`select id, item_id, quantity, note, position, item_title, amount from slip_sample.slip_line where workspace_id=${ctx.workspaceId} and slip_id=${input.slipId} order by position, id`.execute(
        ctx.db,
      )
    ).rows;
    // A patch without lines keeps them (ADR-026 §6.1).
    const next =
      input.lines ??
      stored.map((row) => ({
        lineId: row.id,
        itemId: row.item_id,
        quantity: row.quantity,
        note: row.note,
      }));
    const quote = computeSlip(
      { rush: input.rush ?? current.rush, lines: next },
      await readItems(
        ctx.db,
        ctx.workspaceId,
        next.map((entry) => entry.itemId),
      ),
    );
    rejectIssues(ctx, quote);
    if (input.lines) {
      const planned = planLineChanges(
        stored.map((row) => row.id),
        input.lines,
        { input: slipLinesInput, lineIdInput: 'lineId' },
      );
      if (!planned.ok)
        return ctx.reject(`slip_sample.error.${planned.reason}`, [
          planned.path,
        ]);
      const { plan } = planned;
      for (const id of plan.remove)
        await sql`delete from slip_sample.slip_line where workspace_id=${ctx.workspaceId} and id=${id}`.execute(
          ctx.db,
        );
      for (const kept of plan.keep) {
        const values = quote.lines[kept.index]?.values;
        if (!values) continue;
        // Only lines that differ are written, so the journal lists real changes.
        await sql`update slip_sample.slip_line set item_id=${kept.line.itemId}, quantity=${kept.line.quantity}, note=${kept.line.note ?? null}, position=${kept.index}, item_title=${values.item_title ?? ''}, amount=${values.amount} where workspace_id=${ctx.workspaceId} and id=${kept.id} and (item_id, quantity, note, position, amount) is distinct from (${kept.line.itemId}::uuid, ${kept.line.quantity}::text, ${kept.line.note ?? null}::text, ${kept.index}::int, ${values.amount}::int)`.execute(
          ctx.db,
        );
      }
      for (const added of plan.insert)
        await insertLine(
          ctx,
          input.slipId,
          added.index,
          added.line,
          quote.lines[added.index]?.values ?? { amount: 0, item_title: null },
        );
    }
    // Header and totals in one statement: one journal row for the slip.
    await sql`update slip_sample.slip set title=coalesce(${input.title ?? null}::text, title), rush=coalesce(${input.rush ?? null}::text, rush), subtotal=${quote.values.subtotal}, total=${quote.values.total} where workspace_id=${ctx.workspaceId} and id=${input.slipId} and (title, rush, subtotal, total) is distinct from (coalesce(${input.title ?? null}::text, title), coalesce(${input.rush ?? null}::text, rush), ${quote.values.subtotal}::int, ${quote.values.total}::int)`.execute(
      ctx.db,
    );
    return { slipId: input.slipId };
  },
});

const quoteLine = z.strictObject({
  lineId: z.uuid().optional(),
  itemId: z.uuid().optional(),
  quantity: z.string().max(10).optional(),
  note: z.string().max(200).nullable().optional(),
});
export const quoteInput = z.strictObject({
  slipId: z.uuid().optional(),
  title: z.string().max(200).optional(),
  rush: rush.optional(),
  [slipLinesInput]: z.array(quoteLine).max(slipLineMax).optional(),
});
export const quoteOutput = z
  .object({
    values: z.object({
      subtotal: z.number().int(),
      total: z.number().int(),
    }),
    lines: z.array(
      z.object({
        values: z.object({
          amount: z.number().int(),
          item_title: z.string().nullable(),
        }),
        defaults: z.object({ quantity: z.string() }).optional(),
      }),
    ),
    issues: z.array(z.object({ code: z.string(), field: z.string() })),
  })
  // ADR-026 §6.2, ADR-009 §7: a document may carry personal data.
  .meta({ pii: true });
export const quoteSlip = defineQuery({
  name: 'slip_sample.quote_slip',
  permission: 'slip_sample.view',
  input: quoteInput,
  output: quoteOutput,
  async handler(
    context: {
      actor: Context['actor'];
      db: Context['db'];
      workspaceId: string;
    },
    input,
  ) {
    return computeSlip(
      input,
      await readItems(
        context.db,
        context.workspaceId,
        (input.lines ?? []).map((entry) => entry.itemId),
      ),
    );
  },
});
const listItems = defineCollectionQuery({
  name: 'slip_sample.items',
  entity: 'slip_sample.item',
  permission: 'slip_sample.view',
  fields: ['title', 'price', 'active'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
});
const listSlips = defineCollectionQuery({
  name: 'slip_sample.slips',
  entity: 'slip_sample.slip',
  permission: 'slip_sample.view',
  fields: ['title', 'rush', 'subtotal', 'total'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
});
export const listSlipLines = defineCollectionQuery({
  name: 'slip_sample.slip_lines',
  entity: 'slip_sample.slip_line',
  permission: 'slip_sample.view',
  fields: [
    'slip_id',
    'item_id',
    'quantity',
    'note',
    'position',
    'item_title',
    'amount',
  ],
  filters: ['slip_id'],
  sorts: ['position'],
  defaultSort: { field: 'position', dir: 'asc' },
});
export const slipCommands = [createItem, createSlip, updateSlip] as const;
const headerBindings = { title: 'title', rush: 'rush' };
export const slipLines = {
  input: slipLinesInput,
  entity: 'slip_sample.slip_line',
  parentColumn: 'slip_id',
  query: 'slip_sample.slip_lines',
  lineIdInput: 'lineId',
  fields: ['itemId', 'quantity', 'note'],
  bindings: { itemId: 'item_id', quantity: 'quantity', note: 'note' },
  min: 1,
  max: 3,
};
const formBase = {
  entity: 'slip_sample.slip',
  kind: 'form',
  permission: 'slip_sample.view',
} as const;
export const slipModule = defineModule({
  id: 'slip_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.items',
  dependsOn: {},
  permissions: [
    { key: 'slip_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'slip_sample.edit', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    item: {
      labelKey: 'admin.demo.retail.products',
      titleField: 'title',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: { kind: 'text', labelKey: 'admin.demo.retail.products.name' },
        price: {
          kind: 'money',
          labelKey: 'admin.demo.retail.products.price',
        },
        cost: { kind: 'money', readOnly: true },
        active: {
          kind: 'bool',
          labelKey: 'admin.demo.retail.products.selling',
        },
      },
    },
    slip: {
      labelKey: 'admin.demo.retail.orders',
      titleField: 'title',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: {
          kind: 'text',
          labelKey: 'admin.demo.retail.orders.customer',
          pii: true,
        },
        rush: {
          kind: 'enum',
          labelKey: 'admin.demo.retail.orders.state',
          enumValues: ['no', 'yes'],
        },
        subtotal: {
          kind: 'money',
          labelKey: 'orders.field.subtotal',
          readOnly: true,
        },
        total: {
          kind: 'money',
          labelKey: 'admin.demo.retail.orders.total',
          readOnly: true,
        },
      },
    },
    slip_line: {
      labelKey: 'orders.block.lines',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        slip_id: { kind: 'ref', ref: 'slip_sample.slip' },
        item_id: {
          kind: 'ref',
          labelKey: 'admin.demo.retail.products.name',
          ref: 'slip_sample.item',
        },
        quantity: { kind: 'text', labelKey: 'orders.line.qty' },
        note: { kind: 'text', labelKey: 'admin.demo.note', pii: true },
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
  commands: [...slipCommands],
  queries: [listItems, listSlips, listSlipLines, quoteSlip],
  events: [],
  migrations: './migrations',
  agent: { tools: [{ use: 'slip_sample.quote_slip' }] },
  admin: {
    referenceQueries: { 'slip_sample.item': 'slip_sample.items' },
    views: [
      {
        entity: 'slip_sample.slip',
        kind: 'list',
        permission: 'slip_sample.view',
        query: 'slip_sample.slips',
        columns: ['title', 'rush'],
      },
      {
        entity: 'slip_sample.slip',
        kind: 'detail',
        permission: 'slip_sample.view',
        query: 'slip_sample.slips',
        columns: ['title', 'rush'],
      },
      {
        ...formBase,
        command: 'slip_sample.create_slip',
        fields: Object.keys(headerBindings),
        form: {
          mode: 'create',
          bindings: headerBindings,
          idOutput: 'slipId',
          lines: slipLines,
          quote: 'slip_sample.quote_slip',
        },
      },
      {
        // ADR-026 §6.4: a second create form of the same entity.
        ...formBase,
        command: 'slip_sample.create_slip',
        fields: ['title'],
        form: {
          mode: 'create',
          key: 'quick',
          labelKey: 'admin.demo.items',
          bindings: { title: 'title' },
          idOutput: 'slipId',
          lines: {
            ...slipLines,
            fields: ['itemId', 'quantity'],
            bindings: { itemId: 'item_id', quantity: 'quantity' },
          },
        },
      },
      {
        ...formBase,
        query: 'slip_sample.slips',
        command: 'slip_sample.update_slip',
        fields: Object.keys(headerBindings),
        form: {
          mode: 'edit',
          bindings: headerBindings,
          idInput: 'slipId',
          idOutput: 'slipId',
          lines: slipLines,
          quote: 'slip_sample.quote_slip',
        },
      },
    ],
  },
});
export const slipMigrations = new URL('./module-slip/', import.meta.url);
