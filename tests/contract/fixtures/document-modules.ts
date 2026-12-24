// K01-P2 (ADR-026 §3–§5): two neutral fixture modules exercising derived
// totals, caller inverses, nested permission checks, document numbers and
// docref links. `probe_ledger` is the lower tier (balances, entries);
// `probe_doc` depends on it (vouchers that post to the ledger).
import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  checkDocRefSource,
  defineCommand,
  docRefSchema,
  type CommandContext,
  type NestedRun,
} from '../../../packages/sdk/src/command.js';
import { defineModule } from '../../../packages/sdk/src/module.js';
import { defineCollectionQuery } from '../../../packages/sdk/src/query.js';

type Ctx = CommandContext<unknown>;
const uuid = z.uuid();
const empty = z.object({});

/** Arguments every `probe_doc.confirm` inverse build received, newest last. */
export const confirmBuilds: { input: unknown; nested: NestedRun[] }[] = [];

async function post(
  ctx: Ctx,
  input: {
    account: string;
    delta: number;
    source: { entity: string; id: string } | null;
  },
) {
  checkDocRefSource(ctx, input.source);
  // Totals are only ever moved by a difference, never reset (ADR-026 §3.1).
  await sql`insert into probe_ledger.account(workspace_id,id) values (${ctx.workspaceId},${input.account}) on conflict do nothing`.execute(
    ctx.db,
  );
  const {
    rows: [account],
  } = await sql<{
    frozen: boolean;
  }>`select frozen from probe_ledger.account where workspace_id=${ctx.workspaceId} and id=${input.account} for update`.execute(
    ctx.db,
  );
  if (account?.frozen) ctx.reject('probe_ledger.frozen', ['account']);
  await sql`update probe_ledger.account set balance=balance+${input.delta} where workspace_id=${ctx.workspaceId} and id=${input.account}`.execute(
    ctx.db,
  );
  const id = ctx.newId();
  await sql`insert into probe_ledger.entry(workspace_id,id,account_id,delta,source_entity,source_id) values (${ctx.workspaceId},${id},${input.account},${input.delta},${input.source?.entity ?? null},${input.source?.id ?? null})`.execute(
    ctx.db,
  );
  return { entryId: id };
}
const postInput = z.object({
  account: uuid,
  delta: z.number().int(),
  source: docRefSchema.nullable(),
});
const ledgerCommand = {
  permission: 'probe_ledger.manage',
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
/** Internal: only a calling command can invert it. */
export const ledgerPost = defineCommand({
  ...ledgerCommand,
  name: 'probe_ledger.post',
  input: postInput,
  output: z.object({ entryId: uuid }),
  sources: ['admin', 'undo'],
  visibility: 'internal',
  audit: { input: ['account', 'delta'], output: ['entryId'] },
  inverse: { kind: 'caller' },
  handler: post,
});
/** Public manual adjustment: a docref here is always rejected (no caller). */
export const ledgerAdjust = defineCommand({
  ...ledgerCommand,
  name: 'probe_ledger.adjust',
  input: postInput,
  output: z.object({ entryId: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['account', 'delta'] },
  inverse: { kind: 'none', reason: 'probe_ledger.no_undo' },
  handler: post,
});
export const ledgerOpen = defineCommand({
  ...ledgerCommand,
  name: 'probe_ledger.open_account',
  input: z.object({ id: uuid, label: z.string().min(1) }),
  output: z.object({ id: uuid }),
  sources: ['admin', 'undo'],
  visibility: 'public',
  audit: { input: ['id', 'label'], output: ['id'] },
  inverse: { kind: 'none', reason: 'probe_ledger.no_undo' },
  async handler(ctx: Ctx, input) {
    await sql`insert into probe_ledger.account(workspace_id,id,label) values (${ctx.workspaceId},${input.id},${input.label})`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
export const ledgerFreeze = defineCommand({
  ...ledgerCommand,
  name: 'probe_ledger.freeze',
  input: z.object({ id: uuid }),
  output: empty,
  sources: ['admin'],
  visibility: 'public',
  inverse: { kind: 'none', reason: 'probe_ledger.no_undo' },
  async handler(ctx: Ctx, input) {
    await sql`update probe_ledger.account set frozen=true where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return {};
  },
});
export const ledgerSeal = defineCommand({
  ...ledgerCommand,
  name: 'probe_ledger.seal',
  input: z.object({ id: uuid }),
  output: empty,
  sources: ['admin'],
  visibility: 'internal',
  inverse: { kind: 'none', reason: 'probe_ledger.sealed' },
  async handler(ctx: Ctx, input) {
    await sql`update probe_ledger.account set label='sealed' where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return {};
  },
});

const docCommand = {
  permission: 'probe_doc.manage',
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const voucherRef = (id: string) => ({ entity: 'probe_doc.voucher', id });
async function lockDraft(ctx: Ctx, id: string) {
  const {
    rows: [voucher],
  } = await sql<{
    status: string;
    amount: number;
    revision: number;
  }>`select status,amount,revision from probe_doc.voucher where workspace_id=${ctx.workspaceId} and id=${id} for update`.execute(
    ctx.db,
  );
  if (!voucher) return ctx.reject('probe_doc.not_found', ['id']);
  return voucher;
}
const voucherColumns = z.object({
  id: uuid,
  code: z.string(),
  title: z.string(),
  status: z.enum(['draft', 'confirmed', 'cancelled']),
  amount: z.number().int(),
  paid: z.number().int(),
  revision: z.number().int(),
});
export const createVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.create_voucher',
  input: z.object({ title: z.string().min(1), amount: z.number().int() }),
  output: z.object({ id: uuid, code: z.string() }),
  sources: ['admin', 'agent'],
  visibility: 'public',
  audit: { input: ['title', 'amount'], output: ['id', 'code'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      { name: 'probe_doc.remove_voucher', input: { id: output.id } },
    ],
  },
  async handler(ctx: Ctx, input) {
    const id = ctx.newId();
    const code = await ctx.nextNumber('probe_doc.voucher', { prefix: 'PV' });
    await sql`insert into probe_doc.voucher(workspace_id,id,code,title,amount) values (${ctx.workspaceId},${id},${code},${input.title},${input.amount})`.execute(
      ctx.db,
    );
    return { id, code };
  },
});
/** Undo of a creation: the number stays unused (ADR-026 §4). */
export const removeVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.remove_voucher',
  input: z.object({ id: uuid }),
  output: z.object({ id: uuid }),
  sources: ['undo'],
  visibility: 'internal',
  audit: { input: ['id'], output: ['id'] },
  inverse: {
    kind: 'command',
    // Redo rebuilds the document with its old code from the journal.
    build: ({ changes }) =>
      changes
        .filter((change) => change.table === 'probe_doc.voucher')
        .map((change) => ({
          name: 'probe_doc.restore_voucher',
          input: voucherColumns.parse({ ...change.before, id: change.rowId }),
        })),
  },
  async handler(ctx: Ctx, input) {
    await lockDraft(ctx, input.id);
    await sql`delete from probe_doc.voucher where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
export const restoreVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.restore_voucher',
  input: voucherColumns,
  output: z.object({ id: uuid }),
  sources: ['undo'],
  visibility: 'internal',
  audit: { input: ['id', 'code'], output: ['id'] },
  inverse: {
    kind: 'command',
    build: ({ input }) => [
      { name: 'probe_doc.remove_voucher', input: { id: input.id } },
    ],
  },
  async handler(ctx: Ctx, input) {
    await sql`insert into probe_doc.voucher(workspace_id,id,code,title,status,amount,paid,revision) values (${ctx.workspaceId},${input.id},${input.code},${input.title},${input.status},${input.amount},${input.paid},${input.revision})`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
/** Two nested `caller` posts; the inverse reverses them by difference. */
export const confirmVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.confirm',
  input: z.object({ id: uuid, debit: uuid, credit: uuid }),
  output: z.object({ id: uuid }),
  sources: ['admin', 'agent', 'undo'],
  visibility: 'public',
  audit: { input: ['id', 'debit', 'credit'], output: ['id'] },
  inverse: {
    kind: 'command',
    build: ({ input, nested }) => {
      confirmBuilds.push({ input, nested: nested ?? [] });
      const lines = (nested ?? [])
        .filter((run) => run.name === ledgerPost.name && run.depth === 1)
        .map((run) =>
          postInput.pick({ account: true, delta: true }).parse(run.input),
        )
        .reverse()
        .map((line) => ({ account: line.account, delta: -line.delta }));
      return [{ name: 'probe_doc.unconfirm', input: { id: input.id, lines } }];
    },
  },
  async handler(ctx: Ctx, input) {
    const voucher = await lockDraft(ctx, input.id);
    // Conditions are re-checked when a draft is approved (ADR-026 Q2 a).
    if (voucher.status !== 'draft') ctx.reject('probe_doc.not_draft', ['id']);
    await sql`update probe_doc.voucher set status='confirmed',revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    for (const [account, delta] of [
      [input.debit, voucher.amount],
      [input.credit, -voucher.amount],
    ] as const)
      await ctx.execute({
        name: ledgerPost.name,
        input: { account, delta, source: voucherRef(input.id) },
      });
    return { id: input.id };
  },
});
export const unconfirmVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.unconfirm',
  input: z.object({
    id: uuid,
    lines: z.array(z.object({ account: uuid, delta: z.number().int() })),
  }),
  output: z.object({ id: uuid }),
  sources: ['undo'],
  visibility: 'internal',
  audit: { input: ['id'], output: ['id'] },
  inverse: { kind: 'none', reason: 'probe_doc.no_redo' },
  async handler(ctx: Ctx, input) {
    await lockDraft(ctx, input.id);
    await sql`update probe_doc.voucher set status='draft',revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    for (const line of input.lines)
      await ctx.execute({
        name: ledgerPost.name,
        input: { ...line, source: voucherRef(input.id) },
      });
    return { id: input.id };
  },
});
export const renameVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.rename',
  input: z.object({ id: uuid, title: z.string().min(1) }),
  output: z.object({ id: uuid }),
  sources: ['admin', 'undo'],
  visibility: 'public',
  audit: { input: ['id', 'title'], output: ['id'] },
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => [
      {
        name: 'probe_doc.rename',
        input: { id: input.id, title: changes[0]?.before?.title },
      },
    ],
  },
  async handler(ctx: Ctx, input) {
    await lockDraft(ctx, input.id);
    await sql`update probe_doc.voucher set title=${input.title},revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
/** Changes only the derived `paid`: no revision bump (ADR-026 §3.1). */
export const recordPayment = defineCommand({
  ...docCommand,
  name: 'probe_doc.record_payment',
  input: z.object({ id: uuid, amount: z.number().int() }),
  output: z.object({ id: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['id', 'amount'], output: ['id'] },
  inverse: { kind: 'none', reason: 'probe_doc.no_undo' },
  async handler(ctx: Ctx, input) {
    await lockDraft(ctx, input.id);
    await sql`update probe_doc.voucher set paid=paid+${input.amount} where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
export const cancelVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.cancel',
  input: z.object({ id: uuid }),
  output: z.object({ id: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['id'], output: ['id'] },
  inverse: { kind: 'none', reason: 'probe_doc.no_undo' },
  async handler(ctx: Ctx, input) {
    await lockDraft(ctx, input.id);
    await sql`update probe_doc.voucher set status='cancelled',revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    return { id: input.id };
  },
});
/** Nested command without inverse: blocks undo of the whole run. */
export const sealVoucher = defineCommand({
  ...docCommand,
  name: 'probe_doc.seal',
  input: z.object({ id: uuid, account: uuid }),
  output: z.object({ id: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['id'], output: ['id'] },
  inverse: { kind: 'command', build: () => [] },
  async handler(ctx: Ctx, input) {
    await sql`update probe_doc.voucher set title='sealed',revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
      ctx.db,
    );
    await ctx.execute({ name: ledgerSeal.name, input: { id: input.account } });
    return { id: input.id };
  },
});
/** Its inverse wrongly puts a `caller` command at the top level. */
export const misbuilt = defineCommand({
  ...docCommand,
  name: 'probe_doc.misbuilt',
  input: z.object({ id: uuid, account: uuid }),
  output: z.object({ id: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['id', 'account'], output: ['id'] },
  inverse: {
    kind: 'command',
    build: ({ input }) => [
      {
        name: ledgerPost.name,
        input: { account: input.account, delta: -1, source: null },
      },
    ],
  },
  async handler(ctx: Ctx, input) {
    await ctx.execute({
      name: ledgerPost.name,
      input: { account: input.account, delta: 1, source: voucherRef(input.id) },
    });
    return { id: input.id };
  },
});
/** Opens a ledger account on the user's behalf, optionally permission-checked. */
const openFor = (checkPermission: boolean) =>
  defineCommand({
    ...docCommand,
    name: checkPermission ? 'probe_doc.open_checked' : 'probe_doc.open_trusted',
    input: z.object({ id: uuid, account: uuid }),
    output: z.object({ id: uuid }),
    sources: ['admin'],
    visibility: 'public',
    audit: { input: ['id', 'account'], output: ['id'] },
    inverse: { kind: 'none', reason: 'probe_doc.no_undo' },
    async handler(ctx: Ctx, input) {
      await sql`update probe_doc.voucher set title='opened',revision=revision+1 where workspace_id=${ctx.workspaceId} and id=${input.id}`.execute(
        ctx.db,
      );
      await ctx.execute(
        {
          name: ledgerOpen.name,
          input: { id: input.account, label: 'opened' },
        },
        { checkPermission },
      );
      return { id: input.id };
    },
  });
export const openChecked = openFor(true);
export const openTrusted = openFor(false);
/** Tries to link a ledger entry to a document of another module. */
export const forge = defineCommand({
  ...docCommand,
  name: 'probe_doc.forge',
  input: z.object({ account: uuid, entity: z.string() }),
  output: z.object({ id: uuid }),
  sources: ['admin'],
  visibility: 'public',
  audit: { input: ['account', 'entity'] },
  inverse: { kind: 'none', reason: 'probe_doc.no_undo' },
  async handler(ctx: Ctx, input) {
    const target = ctx.newId();
    await ctx.execute({
      name: ledgerPost.name,
      input: {
        account: input.account,
        delta: 1,
        source: { entity: input.entity, id: target },
      },
    });
    return { id: target };
  },
});
/** Issues a number of any series/prefix, to probe the core checks. */
export const issueNumber = defineCommand({
  ...docCommand,
  name: 'probe_doc.issue_number',
  input: z.object({ series: z.string(), prefix: z.string() }),
  output: z.object({ code: z.string() }),
  sources: ['admin'],
  visibility: 'public',
  inverse: { kind: 'none', reason: 'probe_doc.no_undo' },
  async handler(ctx: Ctx, input) {
    return {
      code: await ctx.nextNumber(input.series, { prefix: input.prefix }),
    };
  },
});

export const listEntries = defineCollectionQuery({
  name: 'probe_ledger.list_entries',
  entity: 'probe_ledger.entry',
  permission: 'probe_ledger.view',
  fields: ['account_id', 'delta', 'source_entity', 'source_id'],
  filters: ['source_id'],
  sorts: ['delta'],
});
export const listVouchers = defineCollectionQuery({
  name: 'probe_doc.list_vouchers',
  entity: 'probe_doc.voucher',
  permission: 'probe_doc.view',
  fields: ['code', 'title', 'status', 'amount', 'paid'],
  sorts: ['code'],
});
export const ledgerManifest = defineModule({
  id: 'probe_ledger',
  version: '1.0.0',
  labelKey: 'probe_ledger.label',
  dependsOn: {},
  permissions: [
    { key: 'probe_ledger.manage', labelKey: 'probe_ledger.manage' },
    { key: 'probe_ledger.view', labelKey: 'probe_ledger.view' },
  ],
  tables: {
    account: {
      labelKey: 'probe_ledger.account',
      titleField: 'label',
      aggregateRoot: true,
      columns: {
        id: { kind: 'id' },
        label: { kind: 'text' },
        balance: { kind: 'int', derived: true },
        frozen: { kind: 'bool' },
      },
    },
    entry: {
      labelKey: 'probe_ledger.entry',
      columns: {
        id: { kind: 'id' },
        account_id: { kind: 'ref', ref: 'probe_ledger.account' },
        delta: { kind: 'int' },
        source_entity: { kind: 'text' },
        source_id: {
          kind: 'docref',
          docref: { entityColumn: 'source_entity' },
        },
      },
    },
  },
  commands: [ledgerPost, ledgerAdjust, ledgerOpen, ledgerFreeze, ledgerSeal],
  queries: [listEntries],
  events: [],
  migrations: './migrations',
});
export const docManifest = defineModule({
  id: 'probe_doc',
  version: '1.0.0',
  labelKey: 'probe_doc.label',
  dependsOn: { probe_ledger: '^1.0.0' },
  permissions: [
    { key: 'probe_doc.manage', labelKey: 'probe_doc.manage' },
    { key: 'probe_doc.view', labelKey: 'probe_doc.view' },
  ],
  tables: {
    voucher: {
      labelKey: 'probe_doc.voucher',
      titleField: 'code',
      aggregateRoot: true,
      columns: {
        id: { kind: 'id' },
        code: { kind: 'text', autoNumber: true },
        title: { kind: 'text' },
        status: {
          kind: 'enum',
          enumValues: ['draft', 'confirmed', 'cancelled'],
        },
        amount: { kind: 'int' },
        paid: { kind: 'int', derived: true },
        revision: { kind: 'int', readOnly: true },
      },
    },
  },
  commands: [
    createVoucher,
    removeVoucher,
    restoreVoucher,
    confirmVoucher,
    unconfirmVoucher,
    renameVoucher,
    recordPayment,
    cancelVoucher,
    sealVoucher,
    misbuilt,
    openChecked,
    openTrusted,
    forge,
    issueNumber,
  ],
  queries: [listVouchers],
  events: [],
  migrations: './migrations',
  admin: {
    views: [],
    referenceQueries: { 'probe_doc.voucher': 'probe_doc.list_vouchers' },
  },
});
export const documentCommands = [
  ...ledgerManifest.commands,
  ...docManifest.commands,
];

/** Fixture schema, created as the owner the way module migrations do. */
export async function createDocumentSchema(tx: Transaction<unknown>) {
  await sql`set local role kitbase_owner`.execute(tx);
  for (const statement of [
    sql`create schema probe_ledger authorization kitbase_owner`,
    sql`create table probe_ledger.account(workspace_id uuid not null,id uuid not null,label text,balance integer not null default 0,frozen boolean not null default false,primary key(workspace_id,id))`,
    sql`select platform.register_business_table('probe_ledger.account'::regclass,'workspace_id',array['label','balance','frozen'])`,
    sql`create table probe_ledger.entry(workspace_id uuid not null,id uuid not null,account_id uuid not null,delta integer not null,source_entity text,source_id uuid,primary key(workspace_id,id),foreign key(workspace_id,account_id) references probe_ledger.account(workspace_id,id) on delete restrict)`,
    sql`create index entry_account on probe_ledger.entry(workspace_id,account_id)`,
    sql`create index entry_source on probe_ledger.entry(workspace_id,source_entity,source_id)`,
    sql`create index entry_delta on probe_ledger.entry(workspace_id,delta)`,
    sql`select platform.register_business_table('probe_ledger.entry'::regclass,'workspace_id',array['account_id','delta','source_entity','source_id'])`,
    sql`create schema probe_doc authorization kitbase_owner`,
    sql`create table probe_doc.voucher(workspace_id uuid not null,id uuid not null,code text not null,title text not null,status text not null default 'draft' check (status in ('draft','confirmed','cancelled')),amount integer not null,paid integer not null default 0,revision integer not null default 1,primary key(workspace_id,id))`,
    sql`create unique index voucher_code on probe_doc.voucher(workspace_id,code)`,
    sql`select platform.register_business_table('probe_doc.voucher'::regclass,'workspace_id',array['code','title','status','amount','paid','revision'])`,
  ])
    await statement.execute(tx);
}
