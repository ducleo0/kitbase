// K01-P2 · ADR-026 §3–§5 on a real PostgreSQL: derived totals, caller
// inverses with nested runs, nested permission checks, document numbers and
// docref links, using the neutral fixture modules in fixtures/document-modules.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CommandBus,
  documentNumber,
} from '../../packages/platform/command/index.js';
import { previewFingerprint } from '../../packages/platform/command/preview.js';
import { collectionLookup } from '../../packages/platform/query/collection.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import { inspectModuleContract } from '../../packages/platform/tenancy/module-contract.js';
import {
  defineCommand,
  type ApplyResult,
  type CommandActor,
  type ModuleManifest,
  type UserActor,
  validateModuleManifest,
} from '../../packages/sdk/src/index.js';
import {
  confirmBuilds,
  createDocumentSchema,
  docManifest,
  documentCommands,
  ledgerManifest,
  listEntries,
} from './fixtures/document-modules.js';

let container: StartedPostgreSqlContainer;
let adminUrl: string;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
const workspaceA = crypto.randomUUID();
const everything = [
  'probe_doc.manage',
  'probe_doc.view',
  'probe_ledger.manage',
  'probe_ledger.view',
];
const owner: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'owner',
  permissions: new Set(everything),
};
// Staff without any ledger key: the ledger is the lower-tier module.
const staff: UserActor = {
  kind: 'user',
  accountId: crypto.randomUUID(),
  role: 'staff',
  permissions: new Set(['probe_doc.manage', 'probe_doc.view']),
};
const modules: ModuleManifest[] = [ledgerManifest, docManifest];
const bus = () =>
  new CommandBus({
    tenancy,
    registry: { list: () => modules },
    commands: () => documentCommands,
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:18').start();
  adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const appUrl = roleUrl('kitbase_app');
  const sysUrl = roleUrl('kitbase_sys');
  await migrateDatabase({ adminUrl, appUrl, sysUrl });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  await admin.transaction().execute(createDocumentSchema);
  tenancy = await createTenancy({
    appUrl,
    sysUrl,
    logger: { info: () => undefined },
  });
});
afterAll(async () => {
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function run(
  name: string,
  input: unknown,
  actor: CommandActor = owner,
  workspaceId = workspaceA,
): Promise<ApplyResult> {
  return bus().applyDirect({
    workspaceId,
    actor,
    source: { kind: 'admin' },
    idempotencyKey: crypto.randomUUID(),
    commands: [{ name, input }],
  });
}
async function apply(
  name: string,
  input: unknown,
  actor: CommandActor = owner,
  workspaceId = workspaceA,
) {
  const result = await run(name, input, actor, workspaceId);
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return result;
}
async function undo(runId: string, actor: UserActor = owner) {
  const draft = await bus().undo(workspaceA, actor, runId);
  if (draft.status !== 'draft') return draft;
  return bus().applyChangeSet(workspaceA, actor, draft.id);
}
async function voucher(
  title = 'Voucher',
  amount = 5,
  workspaceId = workspaceA,
) {
  const result = await apply(
    'probe_doc.create_voucher',
    { title, amount },
    owner,
    workspaceId,
  );
  return z.object({ id: z.uuid(), code: z.string() }).parse(result.outputs[0]);
}
async function accounts(...ids: string[]) {
  const { rows } = await sql<{
    id: string;
    balance: number;
  }>`select id,balance from probe_ledger.account where workspace_id=${workspaceA} and id in (${sql.join(ids)})`.execute(
    admin,
  );
  return ids.map((id) => rows.find((row) => row.id === id)?.balance);
}
async function voucherRow(id: string) {
  const { rows } = await sql<{
    code: string;
    status: string;
    title: string;
    paid: number;
    revision: number;
  }>`select code,status,title,paid,revision from probe_doc.voucher where workspace_id=${workspaceA} and id=${id}`.execute(
    admin,
  );
  return rows[0];
}
const newAccounts = () => [crypto.randomUUID(), crypto.randomUUID()] as const;

describe('AC1 derived totals', () => {
  it('undoes run A by difference after run B of another document moved the same totals', async () => {
    const [debit, credit] = newAccounts();
    const a = await voucher('A', 5);
    const b = await voucher('B', 3);
    const confirmA = await apply('probe_doc.confirm', {
      id: a.id,
      debit,
      credit,
    });
    await apply('probe_doc.confirm', { id: b.id, debit, credit });
    expect(await accounts(debit, credit)).toEqual([8, -8]);
    expect(await undo(confirmA.runId)).toMatchObject({ status: 'applied' });
    expect(await accounts(debit, credit)).toEqual([3, -3]);
    expect(await voucherRow(a.id)).toMatchObject({ status: 'draft' });
    expect(await voucherRow(b.id)).toMatchObject({ status: 'confirmed' });
    // The ledger keeps both postings and their reversal (append only).
    const { rows } = await sql<{
      count: number;
    }>`select count(*)::int as count from probe_ledger.entry where workspace_id=${workspaceA} and source_id=${a.id}`.execute(
      admin,
    );
    expect(rows[0]?.count).toBe(4);
  });

  it('still blocks undo when a non-derived column changed later', async () => {
    const [debit, credit] = newAccounts();
    const doc = await voucher('C', 2);
    const confirm = await apply('probe_doc.confirm', {
      id: doc.id,
      debit,
      credit,
    });
    await apply('probe_doc.cancel', { id: doc.id });
    expect(await bus().undo(workspaceA, owner, confirm.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
      details: { paths: [`probe_doc.voucher/${doc.id}`] },
    });
    expect(await accounts(debit, credit)).toEqual([2, -2]);
  });

  it('a command changing only a derived column keeps the revision, so an earlier edit stays undoable', async () => {
    const doc = await voucher('Before', 4);
    const rename = await apply('probe_doc.rename', {
      id: doc.id,
      title: 'After',
    });
    await apply('probe_doc.record_payment', { id: doc.id, amount: 3 });
    expect(await voucherRow(doc.id)).toMatchObject({ paid: 3, revision: 2 });
    expect(await undo(rename.runId)).toMatchObject({ status: 'applied' });
    expect(await voucherRow(doc.id)).toMatchObject({
      title: 'Before',
      paid: 3,
      revision: 3,
    });
  });

  it('validator rejects derived on other kinds and as a form binding target', () => {
    expect(validateModuleManifest(ledgerManifest).id).toBe('probe_ledger');
    expect(validateModuleManifest(docManifest).id).toBe('probe_doc');
    const withColumn = (column: Record<string, unknown>) => ({
      ...docManifest,
      tables: {
        voucher: {
          ...docManifest.tables.voucher,
          columns: { ...docManifest.tables.voucher.columns, probe: column },
        },
      },
    });
    for (const kind of ['int', 'money', 'bool', 'date', 'datetime'])
      expect(() =>
        validateModuleManifest(withColumn({ kind, derived: true })),
      ).not.toThrow();
    expect(() =>
      validateModuleManifest(
        withColumn({ kind: 'enum', enumValues: ['a'], derived: true }),
      ),
    ).not.toThrow();
    for (const kind of ['text', 'longtext', 'ref', 'member', 'phone', 'id'])
      expect(() =>
        validateModuleManifest(withColumn({ kind, derived: true })),
      ).toThrow(/unsupported derived kind/);
    expect(() =>
      validateModuleManifest(
        withColumn({ kind: 'int', derived: true, readOnly: false }),
      ),
    ).toThrow(/read-only/);
    const form = (field: string) => ({
      ...docManifest,
      admin: {
        ...docManifest.admin,
        views: [
          {
            entity: 'probe_doc.voucher',
            kind: 'form' as const,
            permission: 'probe_doc.manage',
            command: 'probe_doc.record_payment',
            query: 'probe_doc.list_vouchers',
            fields: ['amount'],
            form: {
              mode: 'edit' as const,
              idInput: 'id',
              idOutput: 'id',
              bindings: { amount: field },
            },
          },
        ],
      },
    });
    expect(() => validateModuleManifest(form('paid'))).toThrow(
      /derived column paid/,
    );
    expect(() => validateModuleManifest(form('code'))).toThrow(
      /auto-number column code/,
    );
  });
});

describe('AC2 fingerprint (ADR-026 Q2 a)', () => {
  it('approves an agent draft unchanged when only derived totals or issued numbers moved', async () => {
    const [debit, credit] = newAccounts();
    for (const id of [debit, credit])
      await apply('probe_ledger.open_account', { id, label: 'Account' });
    const first = await voucher('Draft A', 6);
    const second = await voucher('Draft B', 1);
    const agent: UserActor = {
      ...owner,
      via: {
        kind: 'agent',
        agentRunId: crypto.randomUUID(),
        conversationId: crypto.randomUUID(),
      },
    };
    const draft = await bus()
      .forAgent()
      .dryRun({
        workspaceId: workspaceA,
        actor: agent,
        source: { kind: 'agent' },
        idempotencyKey: crypto.randomUUID(),
        commands: [
          { name: 'probe_doc.confirm', input: { id: first.id, debit, credit } },
          {
            name: 'probe_doc.create_voucher',
            input: { title: 'New', amount: 1 },
          },
        ],
      });
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    const proposed = draft.preview.changes.find(
      (change) =>
        change.table === 'probe_doc.voucher' && change.op === 'insert',
    )?.after?.code;
    // Meanwhile: another document moves the same totals and takes a number.
    await apply('probe_doc.confirm', { id: second.id, debit, credit });
    await voucher('Taken', 1);
    const applied = await bus().applyChangeSet(workspaceA, owner, draft.id);
    expect(applied).toMatchObject({ status: 'applied' });
    if (applied.status !== 'applied') throw new Error('not applied');
    const created = z.object({ code: z.string() }).parse(applied.outputs[1]);
    expect(created.code).not.toBe(proposed);
    expect(await accounts(debit, credit)).toEqual([7, -7]);
  });

  it('re-checks the command conditions when the draft is approved', async () => {
    const [debit, credit] = newAccounts();
    const doc = await voucher('Frozen', 2);
    await apply('probe_ledger.open_account', { id: debit, label: 'Debit' });
    const draft = await bus().dryRun({
      workspaceId: workspaceA,
      actor: owner,
      source: { kind: 'admin' },
      idempotencyKey: crypto.randomUUID(),
      commands: [
        { name: 'probe_doc.confirm', input: { id: doc.id, debit, credit } },
      ],
    });
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    await apply('probe_ledger.freeze', { id: debit });
    expect(
      await bus().applyChangeSet(workspaceA, owner, draft.id),
    ).toMatchObject({ status: 'rejected', code: 'probe_ledger.frozen' });
  });

  it('still asks for a new draft when a non-machine column differs', async () => {
    const doc = await voucher('Title', 2);
    const draft = await bus().dryRun({
      workspaceId: workspaceA,
      actor: owner,
      source: { kind: 'admin' },
      idempotencyKey: crypto.randomUUID(),
      commands: [
        { name: 'probe_doc.rename', input: { id: doc.id, title: 'X' } },
      ],
    });
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    await apply('probe_doc.rename', { id: doc.id, title: 'Y' });
    expect(
      await bus().applyChangeSet(workspaceA, owner, draft.id),
    ).toMatchObject({ status: 'needs_reapproval' });
  });

  it('fingerprint drops only the columns the table declares', () => {
    const change = (rowId: string, paid: number, title: string) => ({
      changes: [
        {
          table: 'probe_doc.voucher',
          rowId,
          op: 'update' as const,
          before: { paid: 0, title: 'a' },
          after: { paid, title },
        },
      ],
      events: [],
      followUps: [],
    });
    const rowId = crypto.randomUUID();
    const base = change(rowId, 1, 'b');
    const ignored = (table: string) =>
      new Set(table === 'probe_doc.voucher' ? ['paid'] : []);
    const moved = change(rowId, 9, 'b');
    const renamed = change(rowId, 1, 'c');
    expect(previewFingerprint(moved, ignored)).toBe(
      previewFingerprint(base, ignored),
    );
    expect(previewFingerprint(renamed, ignored)).not.toBe(
      previewFingerprint(base, ignored),
    );
    expect(previewFingerprint(moved)).not.toBe(previewFingerprint(base));
  });
});

describe('AC3 nested undo', () => {
  it('builds only the top-level inverse, with nested runs in execution order', async () => {
    const [debit, credit] = newAccounts();
    const doc = await voucher('Nested', 7);
    const confirm = await apply('probe_doc.confirm', {
      id: doc.id,
      debit,
      credit,
    });
    const before = confirmBuilds.length;
    const draft = await bus().undo(workspaceA, owner, confirm.runId);
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    expect(confirmBuilds).toHaveLength(before + 1);
    const nested = confirmBuilds.at(-1)?.nested ?? [];
    expect(
      nested.map(({ name, depth, input }) => ({ name, depth, input })),
    ).toEqual([
      {
        name: 'probe_ledger.post',
        depth: 1,
        input: { account: debit, delta: 7 },
      },
      {
        name: 'probe_ledger.post',
        depth: 1,
        input: { account: credit, delta: -7 },
      },
    ]);
    const { rows: entries } = await sql<{
      id: string;
      account_id: string;
    }>`select id,account_id from probe_ledger.entry where workspace_id=${workspaceA} and source_id=${doc.id}`.execute(
      admin,
    );
    expect(nested.map((run) => run.output)).toEqual(
      [debit, credit].map((account) => ({
        entryId: entries.find((entry) => entry.account_id === account)?.id,
      })),
    );
    expect(
      nested.map((run) =>
        run.changes.map((change) => `${change.op} ${change.table}`).sort(),
      ),
    ).toEqual(
      [0, 1].map(() => [
        'insert probe_ledger.account',
        'insert probe_ledger.entry',
        'update probe_ledger.account',
      ]),
    );
    // The ledger's command never becomes a top-level inverse.
    expect(draft.batch.commands).toEqual([
      {
        name: 'probe_doc.unconfirm',
        input: {
          id: doc.id,
          lines: [
            { account: credit, delta: 7 },
            { account: debit, delta: -7 },
          ],
        },
      },
    ]);
  });

  it('staff without the ledger key undoes their own confirmation', async () => {
    const [debit, credit] = newAccounts();
    const doc = await voucher('Staff', 2);
    const confirm = await apply(
      'probe_doc.confirm',
      { id: doc.id, debit, credit },
      staff,
    );
    expect(await undo(confirm.runId, staff)).toMatchObject({
      status: 'applied',
    });
    expect(await accounts(debit, credit)).toEqual([0, 0]);
  });

  it('checks conflicts on rows written only by nested commands', async () => {
    const [debit, credit] = newAccounts();
    const doc = await voucher('Nested conflict', 2);
    const confirm = await apply('probe_doc.confirm', {
      id: doc.id,
      debit,
      credit,
    });
    await apply('probe_ledger.freeze', { id: debit });
    expect(await bus().undo(workspaceA, owner, confirm.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.undo_conflict',
      details: { paths: [`probe_ledger.account/${debit}`] },
    });
  });

  it('rejects a caller command at the top level, in the validator and in the core', async () => {
    expect(() =>
      defineCommand({
        name: 'probe_doc.public_caller',
        input: z.object({}),
        output: z.object({}),
        permission: 'probe_doc.manage',
        sources: ['admin'],
        visibility: 'public',
        risk: 'write',
        agent: 'propose',
        emits: [],
        inverse: { kind: 'caller' },
        handler: () => Promise.resolve({}),
      }),
    ).toThrow(/internal/);
    const [account] = newAccounts();
    const doc = await voucher('Misbuilt', 1);
    const misbuilt = await apply('probe_doc.misbuilt', { id: doc.id, account });
    expect(await bus().undo(workspaceA, owner, misbuilt.runId)).toMatchObject({
      status: 'rejected',
      code: 'command.caller_at_top_level',
    });
    expect(await accounts(account)).toEqual([1]);
  });

  it('a nested command without inverse still blocks undo of the whole run', async () => {
    const [account] = newAccounts();
    await apply('probe_ledger.open_account', { id: account, label: 'Seal' });
    const doc = await voucher('Seal', 1);
    const sealed = await apply('probe_doc.seal', { id: doc.id, account });
    expect(await bus().undo(workspaceA, owner, sealed.runId)).toEqual({
      status: 'rejected',
      code: 'probe_ledger.sealed',
    });
  });
});

describe('AC4 nested permission check', () => {
  it('rejects the whole batch when the actor lacks the nested key, keeps ADR-002 §3 without the flag', async () => {
    const doc = await voucher('Open', 1);
    const account = crypto.randomUUID();
    expect(
      await run('probe_doc.open_checked', { id: doc.id, account }, staff),
    ).toEqual({ status: 'rejected', code: 'workspace.forbidden' });
    expect(await voucherRow(doc.id)).toMatchObject({ title: 'Open' });
    expect(await accounts(account)).toEqual([undefined]);
    await apply('probe_doc.open_checked', { id: doc.id, account }, owner);
    const trusted = crypto.randomUUID();
    await apply(
      'probe_doc.open_trusted',
      { id: doc.id, account: trusted },
      staff,
    );
    expect(await accounts(account, trusted)).toEqual([0, 0]);
  });
});

describe('AC5 document numbers', () => {
  const codes = async (workspaceId: string) =>
    (
      await sql<{
        code: string;
      }>`select code from probe_doc.voucher where workspace_id=${workspaceId} order by code`.execute(
        admin,
      )
    ).rows.map((row) => row.code);

  it('formats prefix plus at least six digits', () => {
    expect(documentNumber('DH', 123)).toBe('DH000123');
    expect(documentNumber('PT', '999999')).toBe('PT999999');
    expect(documentNumber('PN', 1234567n)).toBe('PN1234567');
  });

  it('issues 20 distinct consecutive numbers in parallel, workspaces independent', async () => {
    const workspace = crypto.randomUUID();
    const other = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        run(
          'probe_doc.create_voucher',
          { title: `P${String(index)}`, amount: 1 },
          owner,
          workspace,
        ),
      ),
    );
    expect(results.every((result) => result.status === 'applied')).toBe(true);
    expect(await codes(workspace)).toEqual(
      Array.from({ length: 20 }, (_, index) => documentNumber('PV', index + 1)),
    );
    expect((await voucher('B', 1, other)).code).toBe('PV000001');
    // RLS: each workspace reads and writes only its own series.
    await expect(
      tenancy.withWorkspace(workspace, owner, (tx) =>
        sql`insert into platform.document_sequence(workspace_id,series,last_value) values (${other},'probe_doc.voucher',99)`.execute(
          tx,
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const seen = await tenancy.withWorkspace(workspace, owner, async (tx) => {
      return (
        await sql<{
          workspace_id: string;
          last_value: string;
        }>`select workspace_id,last_value from platform.document_sequence`.execute(
          tx,
        )
      ).rows;
    });
    expect(seen).toEqual([{ workspace_id: workspace, last_value: '20' }]);
  });

  it('a dry run takes no number; undo leaves a gap; redo keeps the old code', async () => {
    const workspace = crypto.randomUUID();
    const draft = await bus().dryRun({
      workspaceId: workspace,
      actor: owner,
      source: { kind: 'admin' },
      idempotencyKey: crypto.randomUUID(),
      commands: [
        { name: 'probe_doc.create_voucher', input: { title: 'D', amount: 1 } },
      ],
    });
    if (draft.status !== 'draft') throw new Error(JSON.stringify(draft));
    expect(draft.preview.changes[0]?.after?.code).toBe('PV000001');
    expect((await voucher('Real', 1, workspace)).code).toBe('PV000001');
    const second = await apply(
      'probe_doc.create_voucher',
      { title: 'Second', amount: 1 },
      owner,
      workspace,
    );
    const undone = await bus().undo(workspace, owner, second.runId);
    if (undone.status !== 'draft') throw new Error(JSON.stringify(undone));
    const removed = await bus().applyChangeSet(workspace, owner, undone.id);
    if (removed.status !== 'applied') throw new Error(JSON.stringify(removed));
    expect((await voucher('Third', 1, workspace)).code).toBe('PV000003');
    const redo = await bus().undo(workspace, owner, removed.runId);
    if (redo.status !== 'draft') throw new Error(JSON.stringify(redo));
    expect(await bus().applyChangeSet(workspace, owner, redo.id)).toMatchObject(
      { status: 'applied' },
    );
    expect(await codes(workspace)).toEqual([
      'PV000001',
      'PV000002',
      'PV000003',
    ]);
  });

  it('rejects a series of another module and a prefix outside A–Z 1–5', async () => {
    for (const [input, code] of [
      [
        { series: 'probe_ledger.voucher', prefix: 'PV' },
        'command.invalid_series',
      ],
      [{ series: 'probe_doc', prefix: 'PV' }, 'command.invalid_series'],
      [{ series: 'probe_doc.voucher', prefix: 'pv' }, 'command.invalid_prefix'],
      [
        { series: 'probe_doc.voucher', prefix: 'ABCDEF' },
        'command.invalid_prefix',
      ],
      [{ series: 'probe_doc.voucher', prefix: '' }, 'command.invalid_prefix'],
      [{ series: 'probe_doc.voucher', prefix: 'P1' }, 'command.invalid_prefix'],
    ] as const)
      expect(await run('probe_doc.issue_number', input)).toEqual({
        status: 'rejected',
        code,
      });
    expect(
      await run('probe_doc.issue_number', {
        series: 'probe_doc.other',
        prefix: 'ABCDE',
      }),
    ).toMatchObject({ status: 'applied', outputs: [{ code: 'ABCDE000001' }] });
  });

  it('auto-number is text, read-only and unique per workspace', async () => {
    const withCode = (code: Record<string, unknown>) => ({
      ...docManifest,
      tables: {
        voucher: {
          ...docManifest.tables.voucher,
          columns: { ...docManifest.tables.voucher.columns, code },
        },
      },
    });
    expect(() =>
      validateModuleManifest(withCode({ kind: 'int', autoNumber: true })),
    ).toThrow(/requires text column/);
    expect(() =>
      validateModuleManifest(
        withCode({ kind: 'text', autoNumber: true, readOnly: false }),
      ),
    ).toThrow(/read-only/);
    const indexErrors = (errors: string[]) =>
      errors.filter(
        (error) =>
          error.includes('btree index (workspace_id, code)') ||
          error.includes('source_entity, source_id'),
      );
    expect(
      indexErrors(await inspectModuleContract(admin, docManifest)),
    ).toEqual([]);
    expect(
      indexErrors(await inspectModuleContract(admin, ledgerManifest)),
    ).toEqual([]);
    await admin
      .transaction()
      .execute(async (tx) => {
        await sql`drop index probe_doc.voucher_code`.execute(tx);
        await sql`create index voucher_code_plain on probe_doc.voucher(workspace_id,code)`.execute(
          tx,
        );
        await sql`drop index probe_ledger.entry_source`.execute(tx);
        expect(
          indexErrors(await inspectModuleContract(tx, docManifest)),
        ).toEqual([
          'probe_doc.voucher.code: requires unique btree index (workspace_id, code)',
        ]);
        expect(
          indexErrors(await inspectModuleContract(tx, ledgerManifest)),
        ).toEqual([
          'probe_ledger.entry.source_id: requires btree index (workspace_id, source_entity, source_id)',
        ]);
        throw new Error('rollback');
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'rollback')
          throw error;
      });
    const taken = await voucher('Unique', 1);
    await expect(
      admin.transaction().execute(async (tx) => {
        await sql`set local session_replication_role = replica`.execute(tx);
        await sql`insert into probe_doc.voucher(workspace_id,id,code,title,amount) values (${workspaceA},${crypto.randomUUID()},${taken.code},'dup',1)`.execute(
          tx,
        );
      }),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

const entries = (() => {
  if (!listEntries.collection) throw new Error('missing collection');
  return listEntries.collection;
})();
describe('AC6 docref', () => {
  it('rejects a source outside the calling module, and any source at the top level', async () => {
    const [account] = newAccounts();
    expect(
      await run('probe_doc.forge', { account, entity: 'probe_ledger.account' }),
    ).toMatchObject({ status: 'rejected', code: 'command.invalid_source' });
    expect(
      await run('probe_ledger.adjust', {
        account,
        delta: 1,
        source: { entity: 'probe_doc.voucher', id: crypto.randomUUID() },
      }),
    ).toMatchObject({ status: 'rejected', code: 'command.invalid_source' });
    expect(
      await run('probe_ledger.adjust', { account, delta: 1, source: null }),
    ).toMatchObject({ status: 'applied' });
    expect(await accounts(account)).toEqual([1]);
  });

  describe('include.refs and filter', () => {
    const workspace = crypto.randomUUID();
    let readerUrl: string;
    const lookup = async (
      actor: CommandActor,
      input: Record<string, unknown>,
      active: readonly ModuleManifest[] = modules,
    ) => {
      let queries = 0;
      const reader = new Kysely<unknown>({
        dialect: new PostgresDialect({
          pool: createPool(readerUrl, { max: 1 }),
        }),
        log: (event) => {
          if (
            event.level === 'query' &&
            !/^(begin|commit|rollback)\b/i.test(event.query.sql.trim())
          )
            queries++;
        },
      });
      try {
        const result = await reader.transaction().execute(async (tx) => {
          await sql`select set_config('app.workspace_id',${workspace},true)`.execute(
            tx,
          );
          queries = 0;
          return collectionLookup(
            tx,
            workspace,
            actor,
            active,
          )(entries, { limit: 100, ...input });
        });
        return { result, queries };
      } finally {
        await reader.destroy();
      }
    };
    let vouchers: { id: string; code: string }[] = [];
    beforeAll(async () => {
      const url = new URL(adminUrl);
      url.username = 'kitbase_app';
      url.password = 'kitbase_app_test';
      readerUrl = url.toString();
      const confirm = async () => {
        const doc = await voucher('Ref', 1, workspace);
        const [debit, credit] = newAccounts();
        await apply(
          'probe_doc.confirm',
          { id: doc.id, debit, credit },
          owner,
          workspace,
        );
        vouchers.push(doc);
      };
      vouchers = [];
      await confirm();
      await confirm();
      // A link to an entity no module publishes a reference query for.
      await apply(
        'probe_doc.forge',
        { account: crypto.randomUUID(), entity: 'probe_doc.ghost' },
        owner,
        workspace,
      );
    });

    it('titles links with one read per entity and hides what the reader cannot see', async () => {
      const first = await lookup(owner, { include: { refs: true } });
      const items = first.result.items as {
        source_id: string | null;
        refs?: { source_id?: unknown };
      }[];
      const linked = items.filter((item) =>
        vouchers.some((doc) => doc.id === item.source_id),
      );
      expect(linked).toHaveLength(4);
      for (const item of linked)
        expect(item.refs?.source_id).toEqual({
          entity: 'probe_doc.voucher',
          id: item.source_id,
          title: vouchers.find((doc) => doc.id === item.source_id)?.code,
          hidden: false,
        });
      const ghost = items.find(
        (item) => !vouchers.some((doc) => doc.id === item.source_id),
      );
      expect(ghost?.refs?.source_id).toEqual({
        entity: 'probe_doc.ghost',
        id: ghost?.source_id,
        title: null,
        hidden: true,
      });
      // No N+1: more documents on the page, same number of statements.
      for (let index = 0; index < 5; index++) {
        const doc = await voucher('More', 1, workspace);
        const [debit, credit] = newAccounts();
        await apply(
          'probe_doc.confirm',
          { id: doc.id, debit, credit },
          owner,
          workspace,
        );
      }
      const more = await lookup(owner, { include: { refs: true } });
      expect(more.result.items.length).toBeGreaterThan(items.length);
      expect(more.queries).toBe(first.queries);
      expect(first.queries).toBeLessThanOrEqual(2);
      // The listing parses against the public output contract.
      expect(() => listEntries.output.parse(more.result)).not.toThrow();

      const ledgerOnly: UserActor = {
        ...staff,
        permissions: new Set(['probe_ledger.view']),
      };
      for (const [actor, active] of [
        [ledgerOnly, modules],
        [owner, [ledgerManifest]],
      ] as const) {
        const hidden = await lookup(actor, { include: { refs: true } }, active);
        for (const item of hidden.result.items as {
          source_id: string | null;
          source_entity: string | null;
          refs?: { source_id?: unknown };
        }[])
          if (item.source_id)
            expect(item.refs?.source_id).toEqual({
              entity: item.source_entity,
              id: item.source_id,
              title: null,
              hidden: true,
            });
      }
    });

    it('keeps the selection, reading the entity column only for the title', async () => {
      const { result } = await lookup(owner, {
        select: ['delta', 'source_id'],
        include: { refs: true },
      });
      for (const item of result.items) {
        expect(Object.keys(item).sort()).toEqual(
          item.source_id
            ? ['delta', 'id', 'refs', 'source_id']
            : ['delta', 'id', 'source_id'],
        );
      }
    });

    it('filters eq by { entity, id } through the (workspace, entity, id) index', async () => {
      const target = vouchers[0];
      if (!target) throw new Error('missing voucher');
      const { result } = await lookup(owner, {
        filter: {
          source_id: { eq: { entity: 'probe_doc.voucher', id: target.id } },
        },
      });
      expect(result.items).toHaveLength(2);
      expect(
        (
          await lookup(owner, {
            filter: {
              source_id: { eq: { entity: 'probe_doc.ghost', id: target.id } },
            },
          })
        ).result.items,
      ).toEqual([]);
      const input = listEntries.input.parse({
        filter: {
          source_id: { eq: { entity: 'probe_doc.voucher', id: target.id } },
        },
      });
      expect(input).toMatchObject({
        filter: { source_id: { eq: { id: target.id } } },
      });
      expect(() =>
        listEntries.input.parse({ filter: { source_id: { eq: target.id } } }),
      ).toThrow();
      const plan = await admin.transaction().execute(async (tx) => {
        await sql`set local enable_seqscan = off`.execute(tx);
        return (
          await sql<{
            'QUERY PLAN': string;
          }>`explain select id from probe_ledger.entry r where r.workspace_id=${workspace} and r.source_entity='probe_doc.voucher' and r.source_id=${target.id}`.execute(
            tx,
          )
        ).rows
          .map((row) => row['QUERY PLAN'])
          .join('\n');
      });
      expect(plan).toContain('entry_source');
    });
  });
});

describe('AC7 migration', () => {
  it('adds only platform.document_sequence: tenant RLS, no journal triggers, readable by backups', async () => {
    const { rows } = await sql<{
      rls: boolean;
      forced: boolean;
      policy: boolean;
      triggers: string[];
      backup: boolean;
    }>`select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
        exists(select 1 from pg_policy p where p.polrelid=c.oid and p.polname='tenant_isolation') as policy,
        array(select tgname::text from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal) as triggers,
        has_table_privilege('kitbase_backup', c.oid, 'SELECT') as backup
      from pg_class c where c.oid='platform.document_sequence'::regclass`.execute(
      admin,
    );
    expect(rows).toEqual([
      { rls: true, forced: true, policy: true, triggers: [], backup: true },
    ]);
  });
});
