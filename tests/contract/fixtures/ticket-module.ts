// K01-P4: neutral fixture for action forms and forms opened from a parent
// record (ADR-026 §6.3, §6.6). A "ticket" moves open → sent → done; sending
// opens an action form from the board edge or the detail page, voiding is an
// action shown while open or sent, and a payment is created from the ticket.
// A second module depends on the first and adds a form on its tickets.
import { sql } from 'kysely';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
  type CommandContext,
} from '../../../packages/sdk/src/index.js';
import type { StateMachineDef } from '../../../packages/sdk/src/state-machine.js';
import type { ModuleManifest } from '../../../packages/sdk/src/module.js';

type AdminView = NonNullable<ModuleManifest['admin']>['views'][number];

export const ticketStates = ['open', 'sent', 'done', 'void'] as const;
type Context = CommandContext<unknown>;
interface TicketRow {
  state: string;
  carrier: string | null;
  tracking: string | null;
  void_reason: string | null;
}
const columns = sql.raw('state, carrier, tracking, void_reason');
async function lock(ctx: Context, ticketId: string) {
  return (
    await sql<TicketRow>`select ${columns} from ticket_sample.ticket where workspace_id=${ctx.workspaceId} and id=${ticketId} for update`.execute(
      ctx.db,
    )
  ).rows[0];
}
/** Undo puts the previous values back (C03). */
const revert = (
  ticketId: string,
  changes: readonly { before?: Record<string, unknown> | undefined }[],
) => {
  const before = changes[0]?.before ?? {};
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return [
    {
      name: 'ticket_sample.revert_ticket',
      input: {
        ticketId,
        state: text(before.state) ?? 'open',
        carrier: text(before.carrier),
        tracking: text(before.tracking),
        voidReason: text(before.void_reason),
      },
    },
  ];
};
const write = {
  permission: 'ticket_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const ticketOutput = z.object({ ticketId: z.uuid() });

const createTicket = defineCommand({
  ...write,
  name: 'ticket_sample.create_ticket',
  input: z.strictObject({ title: z.string().min(1).max(200) }),
  output: ticketOutput,
  audit: { output: ['ticketId'] },
  inverse: { kind: 'none', reason: 'fixture seed' },
  async handler(ctx: Context, input) {
    const ticketId = ctx.newId();
    await sql`insert into ticket_sample.ticket(workspace_id,id,title) values (${ctx.workspaceId},${ticketId},${input.title})`.execute(
      ctx.db,
    );
    return { ticketId };
  },
});
/** Edge open → sent with a form (ADR-026 §6.3): carrier required, tracking optional. */
const sendTicket = defineCommand({
  ...write,
  name: 'ticket_sample.send_ticket',
  input: z.strictObject({
    ticketId: z.uuid(),
    to: z.literal('sent'),
    from: z.literal('open'),
    carrier: z.string().min(1).max(80),
    tracking: z.string().max(40).nullable().optional(),
  }),
  output: ticketOutput,
  audit: { input: ['ticketId', 'to', 'from'], output: ['ticketId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.ticketId, changes),
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.ticketId);
    if (!current)
      return ctx.reject('ticket_sample.error.missing', ['ticketId']);
    // The command decides, whatever the admin showed (ADR-026 §6.3).
    if (current.state !== input.from)
      return ctx.reject('ticket_sample.error.state_changed', ['from']);
    await sql`update ticket_sample.ticket set state='sent', carrier=${input.carrier}, tracking=${input.tracking ?? null} where workspace_id=${ctx.workspaceId} and id=${input.ticketId}`.execute(
      ctx.db,
    );
    return { ticketId: input.ticketId };
  },
});
/** Edge sent → done without a form: moves at once (ADR-019 §2). */
const moveTicket = defineCommand({
  ...write,
  name: 'ticket_sample.move_ticket',
  input: z.strictObject({
    ticketId: z.uuid(),
    to: z.enum(['done']),
    from: z.enum(['sent']),
  }),
  output: ticketOutput,
  audit: { input: ['ticketId', 'to', 'from'], output: ['ticketId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.ticketId, changes),
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.ticketId);
    if (!current)
      return ctx.reject('ticket_sample.error.missing', ['ticketId']);
    if (current.state !== input.from)
      return ctx.reject('ticket_sample.error.state_changed', ['from']);
    await sql`update ticket_sample.ticket set state=${input.to} where workspace_id=${ctx.workspaceId} and id=${input.ticketId}`.execute(
      ctx.db,
    );
    return { ticketId: input.ticketId };
  },
});
/** Action without an edge; `availableWhen` only hides the button. */
const voidTicket = defineCommand({
  ...write,
  permission: 'ticket_sample.void',
  name: 'ticket_sample.void_ticket',
  input: z.strictObject({
    ticketId: z.uuid(),
    reason: z.string().min(1).max(200),
  }),
  output: ticketOutput,
  audit: { input: ['ticketId'], output: ['ticketId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.ticketId, changes),
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.ticketId);
    if (!current)
      return ctx.reject('ticket_sample.error.missing', ['ticketId']);
    if (current.state !== 'open' && current.state !== 'sent')
      return ctx.reject('ticket_sample.error.state_changed', ['ticketId']);
    await sql`update ticket_sample.ticket set state='void', void_reason=${input.reason} where workspace_id=${ctx.workspaceId} and id=${input.ticketId}`.execute(
      ctx.db,
    );
    return { ticketId: input.ticketId };
  },
});
const revertTicket = defineCommand({
  name: 'ticket_sample.revert_ticket',
  permission: 'ticket_sample.edit',
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.strictObject({
    ticketId: z.uuid(),
    state: z.enum(ticketStates),
    carrier: z.string().nullable(),
    tracking: z.string().nullable(),
    voidReason: z.string().nullable(),
  }),
  output: ticketOutput,
  audit: { input: ['ticketId', 'state'], output: ['ticketId'] },
  inverse: { kind: 'none', reason: 'fixture undo' },
  async handler(ctx: Context, input) {
    await sql`update ticket_sample.ticket set state=${input.state}, carrier=${input.carrier}, tracking=${input.tracking}, void_reason=${input.voidReason} where workspace_id=${ctx.workspaceId} and id=${input.ticketId}`.execute(
      ctx.db,
    );
    return { ticketId: input.ticketId };
  },
});
/** Create form opened from the ticket: `ticketId` is the parent (ADR-026 §6.3). */
const addPayment = defineCommand({
  ...write,
  name: 'ticket_sample.add_payment',
  input: z.strictObject({
    ticketId: z.uuid(),
    amount: z.number().int().min(1),
    note: z.string().max(200).nullable().optional(),
  }),
  output: z.object({ paymentId: z.uuid() }),
  audit: { input: ['ticketId'], output: ['paymentId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      { name: 'ticket_sample.remove_payment', input: output },
    ],
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.ticketId);
    if (!current)
      return ctx.reject('ticket_sample.error.missing', ['ticketId']);
    // ADR-026 §6.9 A: the command decides, whatever the button showed.
    if (current.state !== 'open' && current.state !== 'sent')
      return ctx.reject('ticket_sample.error.state_changed', ['ticketId']);
    const paymentId = ctx.newId();
    await sql`insert into ticket_sample.payment(workspace_id,id,ticket_id,amount,note) values (${ctx.workspaceId},${paymentId},${input.ticketId},${input.amount},${input.note ?? null})`.execute(
      ctx.db,
    );
    return { paymentId };
  },
});
const removePayment = defineCommand({
  name: 'ticket_sample.remove_payment',
  permission: 'ticket_sample.edit',
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.strictObject({ paymentId: z.uuid() }),
  output: z.object({ paymentId: z.uuid() }),
  audit: { input: ['paymentId'], output: ['paymentId'] },
  inverse: { kind: 'none', reason: 'fixture undo' },
  async handler(ctx: Context, input) {
    await sql`delete from ticket_sample.payment where workspace_id=${ctx.workspaceId} and id=${input.paymentId}`.execute(
      ctx.db,
    );
    return { paymentId: input.paymentId };
  },
});
export const ticketCommands = [
  createTicket,
  sendTicket,
  moveTicket,
  voidTicket,
  revertTicket,
  addPayment,
  removePayment,
] as const;

const listTickets = defineCollectionQuery({
  name: 'ticket_sample.tickets',
  entity: 'ticket_sample.ticket',
  permission: 'ticket_sample.view',
  fields: ['title', 'state', 'carrier', 'tracking', 'void_reason'],
  filters: ['state'],
  countsBy: ['state'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
});
const listPayments = defineCollectionQuery({
  name: 'ticket_sample.payments',
  entity: 'ticket_sample.payment',
  permission: 'ticket_sample.view',
  fields: ['ticket_id', 'amount', 'note'],
  filters: ['ticket_id'],
  sorts: ['amount'],
  defaultSort: { field: 'amount', dir: 'desc' },
});

/** Board edges; `form` names the action form to open first (ADR-026 §6.3). */
export const ticketFlow: StateMachineDef = {
  entity: 'ticket_sample.ticket',
  field: 'state',
  transitions: [
    {
      from: 'open',
      to: 'sent',
      command: 'ticket_sample.send_ticket',
      idInput: 'ticketId',
      toInput: 'to',
      expectedFromInput: 'from',
      form: 'send',
    },
    {
      from: 'sent',
      to: 'done',
      command: 'ticket_sample.move_ticket',
      idInput: 'ticketId',
      toInput: 'to',
      expectedFromInput: 'from',
    },
  ],
};
export const sendForm: AdminView = {
  entity: 'ticket_sample.ticket',
  kind: 'form',
  permission: 'ticket_sample.view',
  command: 'ticket_sample.send_ticket',
  fields: ['carrier', 'tracking'],
  form: {
    mode: 'action',
    key: 'send',
    labelKey: 'orders.cmd.ship',
    bindings: { carrier: 'carrier', tracking: 'tracking' },
    idInput: 'ticketId',
    idOutput: 'ticketId',
  },
};
export const voidForm: AdminView = {
  entity: 'ticket_sample.ticket',
  kind: 'form',
  permission: 'ticket_sample.view',
  command: 'ticket_sample.void_ticket',
  fields: ['reason'],
  form: {
    mode: 'action',
    key: 'void',
    labelKey: 'orders.cmd.cancel',
    bindings: { reason: 'void_reason' },
    idInput: 'ticketId',
    idOutput: 'ticketId',
    availableWhen: { field: 'state', in: ['open', 'sent'] },
  },
};
export const paymentForm: AdminView = {
  entity: 'ticket_sample.payment',
  kind: 'form',
  permission: 'ticket_sample.view',
  command: 'ticket_sample.add_payment',
  fields: ['amount', 'note'],
  form: {
    mode: 'create',
    key: 'pay',
    labelKey: 'orders.cmd.collect',
    bindings: { amount: 'amount', note: 'note' },
    idOutput: 'paymentId',
    parent: { input: 'ticketId', entity: 'ticket_sample.ticket' },
  },
};

export const ticketModule = defineModule({
  id: 'ticket_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.retail.orders',
  dependsOn: {},
  permissions: [
    { key: 'ticket_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'ticket_sample.edit', labelKey: 'admin.demo.owner' },
    { key: 'ticket_sample.void', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    ticket: {
      labelKey: 'admin.demo.retail.orders',
      titleField: 'title',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: { kind: 'text', labelKey: 'orders.field.code' },
        state: {
          kind: 'enum',
          labelKey: 'orders.field.status',
          enumValues: [...ticketStates],
          readOnly: true,
        },
        carrier: { kind: 'text', labelKey: 'orders.field.carrier' },
        tracking: { kind: 'text', labelKey: 'orders.field.tracking' },
        void_reason: {
          kind: 'text',
          labelKey: 'orders.field.cancel_reason',
          pii: true,
        },
      },
    },
    payment: {
      labelKey: 'orders.pay.title',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        ticket_id: { kind: 'ref', ref: 'ticket_sample.ticket' },
        amount: { kind: 'money', labelKey: 'cashbook.field.amount' },
        note: { kind: 'text', labelKey: 'cashbook.field.note', pii: true },
      },
    },
  },
  stateMachines: { ticket_flow: ticketFlow },
  commands: [...ticketCommands],
  queries: [listTickets, listPayments],
  events: [],
  migrations: './migrations',
  admin: {
    views: [
      {
        entity: 'ticket_sample.ticket',
        kind: 'list',
        permission: 'ticket_sample.view',
        query: 'ticket_sample.tickets',
        columns: ['title', 'state'],
      },
      {
        entity: 'ticket_sample.ticket',
        kind: 'detail',
        permission: 'ticket_sample.view',
        query: 'ticket_sample.tickets',
        columns: ['title', 'state', 'carrier', 'tracking'],
      },
      {
        entity: 'ticket_sample.ticket',
        kind: 'kanban',
        permission: 'ticket_sample.view',
        query: 'ticket_sample.tickets',
        columns: ['title', 'state', 'carrier'],
        groupBy: 'state',
        moveWith: 'stateMachine:ticket_flow',
      },
      {
        entity: 'ticket_sample.ticket',
        kind: 'form',
        permission: 'ticket_sample.view',
        command: 'ticket_sample.create_ticket',
        fields: ['title'],
        form: {
          mode: 'create',
          bindings: { title: 'title' },
          idOutput: 'ticketId',
        },
      },
      sendForm,
      voidForm,
      paymentForm,
    ],
  },
});
export const ticketMigrations = new URL('./module-ticket/', import.meta.url);

/** A module on a dependency's tickets: its create form opens from them. */
const addMark = defineCommand({
  name: 'ticket_mark.add_mark',
  permission: 'ticket_mark.edit',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  input: z.strictObject({
    ticketId: z.uuid(),
    count: z.number().int().min(0),
  }),
  output: z.object({ markId: z.uuid() }),
  audit: { input: ['ticketId'], output: ['markId'] },
  inverse: { kind: 'none', reason: 'fixture' },
  handler() {
    return Promise.resolve({ markId: '00000000-0000-4000-8000-000000000000' });
  },
});
export const markForm: AdminView = {
  entity: 'ticket_mark.mark',
  kind: 'form',
  permission: 'ticket_mark.edit',
  command: 'ticket_mark.add_mark',
  fields: ['count'],
  form: {
    mode: 'create',
    labelKey: 'inventory.opening',
    bindings: { count: 'count' },
    idOutput: 'markId',
    parent: { input: 'ticketId', entity: 'ticket_sample.ticket' },
  },
};
export const markModule = defineModule({
  id: 'ticket_mark',
  version: '1.0.0',
  labelKey: 'inventory.module.label',
  dependsOn: { ticket_sample: '^1.0.0' },
  permissions: [{ key: 'ticket_mark.edit', labelKey: 'admin.demo.owner' }],
  tables: {
    mark: {
      labelKey: 'inventory.module.label',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        ticket_id: { kind: 'ref', ref: 'ticket_sample.ticket' },
        count: { kind: 'int', labelKey: 'inventory.opening.field' },
      },
    },
  },
  commands: [addMark],
  queries: [],
  events: [],
  migrations: './migrations',
  admin: { views: [markForm] },
});
