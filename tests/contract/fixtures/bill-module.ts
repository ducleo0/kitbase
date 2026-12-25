// K01-P5 (#310): neutral fixture for the command dialog keys `titleKey`,
// `tone`, `bodyKey` and `prefill` (ADR-026 §6.3, module-manifest.md §3.7).
// A "bill" is open, then done or void. Cancelling is a danger action that
// opens from the detail page and from the board edge open → void, with the
// refund prefilled from what was paid. A payment is created from the bill
// with its amount prefilled from what is still due. A memo action keeps the
// K01-P4 dialog (no new key). The command checks the limits, not the admin.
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
type Context = CommandContext<unknown>;

export const billStates = ['open', 'done', 'void'] as const;
interface BillRow {
  state: string;
  paid: number;
  due: number;
  refunded: number | null;
  memo: string | null;
  cancel_reason: string | null;
}
async function lock(ctx: Context, billId: string) {
  return (
    await sql<BillRow>`select state, paid, due, refunded, memo, cancel_reason from bill_sample.bill where workspace_id=${ctx.workspaceId} and id=${billId} for update`.execute(
      ctx.db,
    )
  ).rows[0];
}
/** Undo puts the previous values back (C03). */
const revert = (
  billId: string,
  changes: readonly { before?: Record<string, unknown> | undefined }[],
) => {
  const before = changes[0]?.before ?? {};
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return [
    {
      name: 'bill_sample.revert_bill',
      input: {
        billId,
        state: text(before.state) ?? 'open',
        refunded: typeof before.refunded === 'number' ? before.refunded : null,
        memo: text(before.memo),
        cancelReason: text(before.cancel_reason),
      },
    },
  ];
};
const write = {
  permission: 'bill_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const billOutput = z.object({ billId: z.uuid() });

const createBill = defineCommand({
  ...write,
  name: 'bill_sample.create_bill',
  input: z.strictObject({
    code: z.string().min(1).max(200),
    total: z.number().int().min(0),
  }),
  output: billOutput,
  audit: { output: ['billId'] },
  inverse: { kind: 'none', reason: 'fixture seed' },
  async handler(ctx: Context, input) {
    const billId = ctx.newId();
    await sql`insert into bill_sample.bill(workspace_id,id,code,total,due) values (${ctx.workspaceId},${billId},${input.code},${input.total},${input.total})`.execute(
      ctx.db,
    );
    return { billId };
  },
});
/** Danger edge open → void (ADR-026 §6.3): the refund cannot pass what was paid. */
const cancelBill = defineCommand({
  ...write,
  permission: 'bill_sample.cancel',
  name: 'bill_sample.cancel_bill',
  input: z.strictObject({
    billId: z.uuid(),
    to: z.literal('void'),
    from: z.literal('open'),
    reason: z.string().min(1).max(200),
    refund: z.number().int().min(0),
  }),
  output: billOutput,
  audit: { input: ['billId', 'to', 'from', 'refund'], output: ['billId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.billId, changes),
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.billId);
    if (!current) return ctx.reject('bill_sample.error.missing', ['billId']);
    if (current.state !== input.from)
      return ctx.reject('bill_sample.error.state_changed', ['from']);
    // A prefilled value is only a first value: the command keeps the limit.
    if (input.refund > current.paid)
      return ctx.reject('bill_sample.error.over', ['refund']);
    await sql`update bill_sample.bill set state='void', refunded=${input.refund}, cancel_reason=${input.reason} where workspace_id=${ctx.workspaceId} and id=${input.billId}`.execute(
      ctx.db,
    );
    return { billId: input.billId };
  },
});
/** Edge open → done without a form: moves at once (ADR-019 §2). */
const closeBill = defineCommand({
  ...write,
  name: 'bill_sample.close_bill',
  input: z.strictObject({
    billId: z.uuid(),
    to: z.enum(['done']),
    from: z.enum(['open']),
  }),
  output: billOutput,
  audit: { input: ['billId', 'to', 'from'], output: ['billId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.billId, changes),
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.billId);
    if (!current) return ctx.reject('bill_sample.error.missing', ['billId']);
    if (current.state !== input.from)
      return ctx.reject('bill_sample.error.state_changed', ['from']);
    await sql`update bill_sample.bill set state=${input.to} where workspace_id=${ctx.workspaceId} and id=${input.billId}`.execute(
      ctx.db,
    );
    return { billId: input.billId };
  },
});
/** Action with no new key: the K01-P4 dialog (title, subtitle). */
const noteBill = defineCommand({
  ...write,
  name: 'bill_sample.note_bill',
  input: z.strictObject({
    billId: z.uuid(),
    memo: z.string().max(200).nullable().optional(),
  }),
  output: billOutput,
  audit: { input: ['billId'], output: ['billId'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => revert(input.billId, changes),
  },
  async handler(ctx: Context, input) {
    if (!(await lock(ctx, input.billId)))
      return ctx.reject('bill_sample.error.missing', ['billId']);
    await sql`update bill_sample.bill set memo=${input.memo ?? null} where workspace_id=${ctx.workspaceId} and id=${input.billId}`.execute(
      ctx.db,
    );
    return { billId: input.billId };
  },
});
const revertBill = defineCommand({
  name: 'bill_sample.revert_bill',
  permission: 'bill_sample.edit',
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [],
  input: z.strictObject({
    billId: z.uuid(),
    state: z.enum(billStates),
    refunded: z.number().int().nullable(),
    memo: z.string().nullable(),
    cancelReason: z.string().nullable(),
  }),
  output: billOutput,
  audit: { input: ['billId', 'state'], output: ['billId'] },
  inverse: { kind: 'none', reason: 'fixture undo' },
  async handler(ctx: Context, input) {
    await sql`update bill_sample.bill set state=${input.state}, refunded=${input.refunded}, memo=${input.memo}, cancel_reason=${input.cancelReason} where workspace_id=${ctx.workspaceId} and id=${input.billId}`.execute(
      ctx.db,
    );
    return { billId: input.billId };
  },
});
/** Parent form (ADR-026 §6.3): the amount cannot pass what is still due. */
const collectBill = defineCommand({
  ...write,
  permission: 'bill_sample.collect',
  name: 'bill_sample.collect_bill',
  input: z.strictObject({
    billId: z.uuid(),
    amount: z.number().int().min(1),
  }),
  output: z.object({ paymentId: z.uuid() }),
  audit: { input: ['billId', 'amount'], output: ['paymentId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      { name: 'bill_sample.remove_payment', input: output },
    ],
  },
  async handler(ctx: Context, input) {
    const current = await lock(ctx, input.billId);
    if (!current) return ctx.reject('bill_sample.error.missing', ['billId']);
    if (input.amount > current.due)
      return ctx.reject('bill_sample.error.over', ['amount']);
    const paymentId = ctx.newId();
    await sql`insert into bill_sample.payment(workspace_id,id,bill_id,amount) values (${ctx.workspaceId},${paymentId},${input.billId},${input.amount})`.execute(
      ctx.db,
    );
    await sql`update bill_sample.bill set paid=paid+${input.amount}, due=due-${input.amount} where workspace_id=${ctx.workspaceId} and id=${input.billId}`.execute(
      ctx.db,
    );
    return { paymentId };
  },
});
const removePayment = defineCommand({
  name: 'bill_sample.remove_payment',
  permission: 'bill_sample.collect',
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
    const removed = (
      await sql<{
        bill_id: string;
        amount: number;
      }>`delete from bill_sample.payment where workspace_id=${ctx.workspaceId} and id=${input.paymentId} returning bill_id, amount`.execute(
        ctx.db,
      )
    ).rows[0];
    if (removed)
      await sql`update bill_sample.bill set paid=paid-${removed.amount}, due=due+${removed.amount} where workspace_id=${ctx.workspaceId} and id=${removed.bill_id}`.execute(
        ctx.db,
      );
    return { paymentId: input.paymentId };
  },
});
export const billCommands = [
  createBill,
  cancelBill,
  closeBill,
  noteBill,
  revertBill,
  collectBill,
  removePayment,
] as const;

const listBills = defineCollectionQuery({
  name: 'bill_sample.bills',
  entity: 'bill_sample.bill',
  permission: 'bill_sample.view',
  fields: ['code', 'state', 'total', 'paid', 'due', 'memo', 'refunded'],
  filters: ['state'],
  countsBy: ['state'],
  sorts: ['code'],
  defaultSort: { field: 'code', dir: 'asc' },
});

/** Board edges; `form` names the action form to open first (ADR-026 §6.3). */
export const billFlow: StateMachineDef = {
  entity: 'bill_sample.bill',
  field: 'state',
  transitions: [
    {
      from: 'open',
      to: 'void',
      command: 'bill_sample.cancel_bill',
      idInput: 'billId',
      toInput: 'to',
      expectedFromInput: 'from',
      form: 'cancel',
    },
    {
      from: 'open',
      to: 'done',
      command: 'bill_sample.close_bill',
      idInput: 'billId',
      toInput: 'to',
      expectedFromInput: 'from',
    },
  ],
};
export const memoForm: AdminView = {
  entity: 'bill_sample.bill',
  kind: 'form',
  permission: 'bill_sample.view',
  command: 'bill_sample.note_bill',
  fields: ['memo'],
  form: {
    mode: 'action',
    key: 'memo',
    labelKey: 'orders.cmd.edit',
    bindings: { memo: 'memo' },
    idInput: 'billId',
    idOutput: 'billId',
  },
};
export const cancelForm: AdminView = {
  entity: 'bill_sample.bill',
  kind: 'form',
  permission: 'bill_sample.view',
  command: 'bill_sample.cancel_bill',
  fields: ['reason', 'refund'],
  form: {
    mode: 'action',
    key: 'cancel',
    labelKey: 'orders.cmd.cancel',
    titleKey: 'orders.cancel.title',
    bodyKey: 'orders.cancel.body',
    tone: 'danger',
    prefill: { refund: 'paid' },
    bindings: { reason: 'cancel_reason', refund: 'refunded' },
    idInput: 'billId',
    idOutput: 'billId',
  },
};
export const collectForm: AdminView = {
  entity: 'bill_sample.payment',
  kind: 'form',
  permission: 'bill_sample.view',
  command: 'bill_sample.collect_bill',
  fields: ['amount'],
  form: {
    mode: 'create',
    key: 'collect',
    labelKey: 'orders.cmd.collect',
    titleKey: 'orders.collect.title',
    prefill: { amount: 'due' },
    bindings: { amount: 'amount' },
    idOutput: 'paymentId',
    parent: { input: 'billId', entity: 'bill_sample.bill' },
  },
};

export const billModule = defineModule({
  id: 'bill_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.retail.orders',
  dependsOn: {},
  permissions: [
    { key: 'bill_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'bill_sample.edit', labelKey: 'admin.demo.owner' },
    { key: 'bill_sample.cancel', labelKey: 'admin.demo.owner' },
    { key: 'bill_sample.collect', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    bill: {
      labelKey: 'admin.demo.retail.orders',
      titleField: 'code',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        code: { kind: 'text', labelKey: 'orders.field.code' },
        state: {
          kind: 'enum',
          labelKey: 'orders.field.status',
          enumValues: [...billStates],
          readOnly: true,
        },
        total: { kind: 'money', labelKey: 'orders.field.total' },
        // Kept by the commands (ADR-026 §7): the prefill sources.
        paid: { kind: 'money', labelKey: 'orders.field.paid', derived: true },
        due: { kind: 'money', labelKey: 'orders.field.due', derived: true },
        refunded: { kind: 'money', labelKey: 'orders.field.refunded' },
        memo: { kind: 'text', labelKey: 'orders.field.note', pii: true },
        cancel_reason: {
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
        bill_id: { kind: 'ref', ref: 'bill_sample.bill' },
        amount: { kind: 'money', labelKey: 'cashbook.field.amount' },
      },
    },
  },
  stateMachines: { bill_flow: billFlow },
  commands: [...billCommands],
  queries: [listBills],
  events: [],
  migrations: './migrations',
  admin: {
    views: [
      {
        entity: 'bill_sample.bill',
        kind: 'list',
        permission: 'bill_sample.view',
        query: 'bill_sample.bills',
        columns: ['code', 'state', 'total'],
      },
      {
        entity: 'bill_sample.bill',
        kind: 'detail',
        permission: 'bill_sample.view',
        query: 'bill_sample.bills',
        columns: ['code', 'state', 'total', 'paid', 'due'],
      },
      {
        entity: 'bill_sample.bill',
        kind: 'kanban',
        permission: 'bill_sample.view',
        query: 'bill_sample.bills',
        columns: ['code', 'state', 'total'],
        groupBy: 'state',
        moveWith: 'stateMachine:bill_flow',
      },
      {
        entity: 'bill_sample.bill',
        kind: 'form',
        permission: 'bill_sample.view',
        command: 'bill_sample.create_bill',
        fields: ['code', 'total'],
        form: {
          mode: 'create',
          bindings: { code: 'code', total: 'total' },
          idOutput: 'billId',
        },
      },
      memoForm,
      cancelForm,
      collectForm,
    ],
  },
});
export const billMigrations = new URL('./module-bill/', import.meta.url);
