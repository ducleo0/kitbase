// C16-S01: workspace custom field definitions through the command layer on
// real Postgres, with the production registry, migrations and modules.
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../packages/platform/command/index.js';
import type {
  ApplyResult,
  ChangeSet,
  CommandBatch,
  UserActor,
} from '../../packages/sdk/src/command.js';
import { validatePermissionManifest } from '../../packages/sdk/src/permission.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../packages/platform/registry/install.js';
import { createWorkspaceModuleAccess } from '../../packages/platform/registry/access.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
  readActiveCustomFields,
} from '../../packages/platform/fields/commands.js';
import { CUSTOM_FIELD_KINDS } from '../../packages/platform/fields/definition.js';
import {
  createTenancy,
  type Tenancy,
} from '../../packages/platform/tenancy/index.js';
import { createPool } from '../../packages/platform/tenancy/pool.js';
import { migrateDatabase } from '../../packages/platform/tenancy/migrations/runner.js';
import {
  corePermissions,
  resolvePermissions,
  workspaceCommands,
  workspaceEvents,
} from '../../packages/platform/identity/workspaces.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
  productModuleMigrations,
} from '../../apps/api/src/composition.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';

// A label is business data: it must never reach logs, journal or events.
const SECRET_LABEL = 'Sở thích riêng của Lân';

const registry = createProductRegistry();
const logged: unknown[] = [];
const access = createWorkspaceModuleAccess(() => registry, {
  info: (fields) => {
    logged.push(fields);
  },
});
let container: StartedPostgreSqlContainer;
let admin: Kysely<unknown>;
let tenancy: Tenancy<unknown>;
let bus: CommandBus<unknown>;
const ownerAccount = crypto.randomUUID();
const otherAccount = crypto.randomUUID();

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  container = await new PostgreSqlContainer('postgres:18').start();
  const adminUrl = container.getConnectionUri();
  const roleUrl = (role: string) => {
    const url = new URL(adminUrl);
    url.username = role;
    url.password = `${role}_test`;
    return url.toString();
  };
  const options = {
    adminUrl,
    appUrl: roleUrl('kitbase_app'),
    sysUrl: roleUrl('kitbase_sys'),
  };
  await migrateDatabase({
    ...options,
    moduleMigrations: productModuleMigrations,
    deployment: { registry, build: 'custom-fields-test', actor: 'test' },
  });
  admin = new Kysely({
    dialect: new PostgresDialect({ pool: createPool(adminUrl) }),
  });
  tenancy = await createTenancy({
    ...options,
    registrySnapshots: registry.snapshots(),
    logger: {
      info: (fields, message) => {
        logged.push([fields, message]);
      },
    },
  });
  bus = new CommandBus({
    tenancy,
    registry,
    queryAccess: access.queryGate,
    moduleAccess: access.commandGate,
    commands: () => [
      ...workspaceCommands,
      ...createModuleCommands(() => registry),
      ...createCustomFieldCommands(access.activeModules),
      ...productCommands,
    ],
    events: [
      ...workspaceEvents,
      ...moduleLifecycleEvents,
      ...customFieldEvents,
      ...productEvents,
    ],
  });
  for (const [id, email] of [
    [ownerAccount, 'owner@example.test'],
    [otherAccount, 'other@example.test'],
  ] as const)
    await sql`insert into auth."user"(id,name,email,"emailVerified") values (${id},'Owner',${email},true)`.execute(
      admin,
    );
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await tenancy.close();
  await admin.destroy();
  await container.stop();
});

async function actorFor(
  workspaceId: string,
  role: 'owner' | 'staff' = 'owner',
  accountId = ownerAccount,
): Promise<UserActor> {
  const probe: UserActor = {
    kind: 'user',
    accountId,
    role,
    permissions: new Set(),
  };
  return {
    ...probe,
    permissions: resolvePermissions({
      role,
      ...(await access.permissionPolicy(tenancy, workspaceId, probe)),
    }),
  };
}

function batch(
  workspaceId: string,
  actor: UserActor,
  commands: CommandBatch['commands'],
  source: CommandBatch['source'] = { kind: 'admin' },
): CommandBatch {
  return {
    workspaceId,
    actor,
    source,
    commands,
    idempotencyKey: crypto.randomUUID(),
  };
}

async function run(
  workspaceId: string,
  name: string,
  input: unknown,
  actor?: UserActor,
): Promise<ApplyResult> {
  return bus.applyDirect(
    batch(workspaceId, actor ?? (await actorFor(workspaceId)), [
      { name, input },
    ]),
  );
}

async function workspace(accountId = ownerAccount) {
  const id = crypto.randomUUID();
  expect(
    await bus.applyDirect({
      workspaceId: id,
      actor: { kind: 'account', accountId, email: 'owner@example.test' },
      source: { kind: 'admin' },
      commands: [
        { name: 'identity.create_workspace', input: { name: 'Shop Lân' } },
      ],
      idempotencyKey: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: 'applied' });
  expect(
    await run(
      id,
      'platform.install_module',
      { moduleId: 'contacts', version: contactsManifest.version },
      await actorFor(id, 'owner', accountId),
    ),
  ).toMatchObject({ status: 'applied' });
  return id;
}

const field = (input: Record<string, unknown> = {}) => ({
  entity: 'contacts.contact',
  label: 'Ngày sinh',
  kind: 'date',
  pii: true,
  ...input,
});

async function define(workspaceId: string, input = field(), actor?: UserActor) {
  const result = await run(
    workspaceId,
    'platform.define_custom_field',
    input,
    actor,
  );
  if (result.status !== 'applied')
    throw new Error(`define failed: ${JSON.stringify(result)}`);
  return {
    runId: result.runId,
    ...(result.outputs[0] as { fieldId: string; key: string }),
  };
}

interface Row {
  id: string;
  entity: string;
  key: string;
  kind: string;
  label: string;
  pii: boolean;
  enum_values: unknown;
  scale: number | null;
  target: string | null;
  multiple: boolean | null;
  position: number;
  status: string;
  revision: number;
}
async function row(workspaceId: string, id: string) {
  return (
    await sql<Row>`select id,entity,key,kind,label,pii,enum_values,scale,target,multiple,position,status,revision from platform.custom_field where workspace_id=${workspaceId} and id=${id}`.execute(
      admin,
    )
  ).rows[0];
}
async function active(workspaceId: string, entity = 'contacts.contact') {
  return tenancy.withWorkspace(
    workspaceId,
    await actorFor(workspaceId),
    (db) => readActiveCustomFields(db, workspaceId, entity),
    { readOnly: true },
  );
}
async function footprint(workspaceId: string) {
  const count = async (table: string) =>
    Number(
      (
        await sql<{
          n: string;
        }>`select count(*) as n from ${sql.table(table)} where workspace_id=${workspaceId}`.execute(
          admin,
        )
      ).rows[0]?.n,
    );
  return {
    fields: (
      await sql<Row>`select * from platform.custom_field where workspace_id=${workspaceId} order by id`.execute(
        admin,
      )
    ).rows,
    snapshots: await count('platform.custom_field_snapshot'),
    outbox: await count('platform.outbox_event'),
    audit: await count('platform.audit_change'),
  };
}
async function undo(workspaceId: string, runId: string) {
  const owner = await actorFor(workspaceId);
  const draft = await bus.undo(workspaceId, owner, runId);
  if (draft.status !== 'draft')
    return draft as Exclude<typeof draft, ChangeSet>;
  return bus.applyChangeSet(workspaceId, owner, draft.id);
}

describe('define (AC1)', () => {
  it('creates an active field with an immutable key from the label, a journal entry and an event', async () => {
    const id = await workspace();
    const first = await define(id);
    expect(first.key).toBe('ngay_sinh');
    expect(await row(id, first.fieldId)).toMatchObject({
      entity: 'contacts.contact',
      key: 'ngay_sinh',
      kind: 'date',
      label: 'Ngày sinh',
      pii: true,
      enum_values: null,
      scale: null,
      target: null,
      multiple: null,
      position: 0,
      status: 'active',
      revision: 1,
    });
    // Same label again: a suffix, never a clash.
    const second = await define(id, field({ label: ' ngày   SINH ' }));
    expect(second.key).toBe('ngay_sinh_2');
    expect((await row(id, second.fieldId))?.position).toBe(1);
    // Renaming keeps the key.
    await run(id, 'platform.update_custom_field', {
      fieldId: first.fieldId,
      label: 'Sinh nhật',
    });
    expect(await row(id, first.fieldId)).toMatchObject({
      key: 'ngay_sinh',
      label: 'Sinh nhật',
    });

    const journal = await sql<{
      op: string;
      after: Record<string, unknown>;
    }>`select op,after from platform.audit_change where workspace_id=${id} and command_run_id=${first.runId} and table_name='platform.custom_field'`.execute(
      admin,
    );
    expect(journal.rows).toEqual([
      {
        op: 'insert',
        after: {
          entity: 'contacts.contact',
          key: 'ngay_sinh',
          kind: 'date',
          status: 'active',
          revision: 1,
          target: null,
          multiple: null,
          scale: null,
        },
      },
    ]);
    const events = await sql<{
      type: string;
      version: number;
      aggregate_type: string;
      payload: unknown;
    }>`select type,version,aggregate_type,payload from platform.outbox_event where workspace_id=${id} and command_run_id=${first.runId}`.execute(
      admin,
    );
    expect(events.rows).toEqual([
      {
        type: 'platform.custom_field_defined',
        version: 1,
        aggregate_type: 'custom_field',
        payload: {
          fieldId: first.fieldId,
          entity: 'contacts.contact',
          key: 'ngay_sinh',
          kind: 'date',
          pii: true,
        },
      },
    ]);
  });

  it('accepts all 14 kinds and stores scale, coloured options, target and multiple', async () => {
    const id = await workspace();
    const extras: Record<string, Record<string, unknown>> = {
      number: { scale: 2 },
      enum: {
        enumValues: [{ label: 'Khách mới', color: 1 }, { label: 'VIP' }],
      },
      multi_select: { enumValues: [{ label: 'Hà Nội', color: 6 }] },
      relation: { target: 'contacts.contact', multiple: true },
    };
    for (const kind of CUSTOM_FIELD_KINDS)
      await define(
        id,
        field({ kind, label: `Trường ${kind}`, ...extras[kind] }),
      );
    const fields = await active(id);
    expect(fields.map((f) => f.kind)).toEqual([...CUSTOM_FIELD_KINDS]);
    expect(fields.find((f) => f.kind === 'number')).toMatchObject({
      key: 'truong_number',
      scale: 2,
    });
    expect(fields.find((f) => f.kind === 'enum')?.enumValues).toEqual([
      { value: 'khach_moi', label: 'Khách mới', archived: false, color: 1 },
      { value: 'vip', label: 'VIP', archived: false, color: 0 },
    ]);
    expect(fields.find((f) => f.kind === 'relation')).toMatchObject({
      target: 'contacts.contact',
      multiple: true,
    });
    const relation = fields.find((f) => f.kind === 'relation');
    const event = await sql<{
      payload: unknown;
    }>`select payload from platform.outbox_event where workspace_id=${id} and aggregate_id=${relation?.id}`.execute(
      admin,
    );
    expect(event.rows[0]?.payload).toMatchObject({
      target: 'contacts.contact',
      multiple: true,
    });
  });

  it('keeps labels out of logs, the journal and events', async () => {
    const id = await workspace();
    const { fieldId, runId } = await define(
      id,
      field({
        label: SECRET_LABEL,
        kind: 'enum',
        pii: false,
        enumValues: [{ label: `${SECRET_LABEL} A` }],
      }),
    );
    await run(id, 'platform.update_custom_field', {
      fieldId,
      label: `${SECRET_LABEL} 2`,
    });
    await undo(id, runId);
    const stored = await sql<{
      text: string;
    }>`select coalesce((select jsonb_agg(to_jsonb(t))::text from platform.audit_change t where workspace_id=${id}),'') || coalesce((select jsonb_agg(jsonb_build_object('i',input,'o',output))::text from platform.command_run_item where workspace_id=${id}),'') || coalesce((select jsonb_agg(payload)::text from platform.outbox_event where workspace_id=${id}),'') as text`.execute(
      admin,
    );
    expect(stored.rows[0]?.text).toContain('custom_field');
    expect(stored.rows[0]?.text).not.toContain('Sở thích');
    expect(JSON.stringify(logged)).not.toContain('Sở thích');
  });

  it('agent and dry run only produce a draft until the owner approves', async () => {
    const id = await workspace();
    const owner = await actorFor(id);
    const before = await footprint(id);
    const draft = (await bus
      .forAgent()
      .dryRun(
        batch(id, owner, [
          { name: 'platform.define_custom_field', input: field() },
        ]),
      )) as ChangeSet;
    expect(draft.status).toBe('draft');
    expect(draft.preview.results).toMatchObject([
      { name: 'platform.define_custom_field', ok: true },
    ]);
    expect(await footprint(id)).toEqual(before);
    expect(await bus.applyChangeSet(id, owner, draft.id)).toMatchObject({
      status: 'applied',
    });
    expect((await active(id)).map((f) => f.key)).toEqual(['ngay_sinh']);
  });
});

describe('update (AC2)', () => {
  it('saves label, position, personal-data flag and option changes', async () => {
    const id = await workspace();
    const { fieldId } = await define(
      id,
      field({
        label: 'Hạng',
        kind: 'enum',
        pii: false,
        enumValues: [{ label: 'Thường' }, { label: 'VIP', color: 1 }],
      }),
    );
    const result = await run(id, 'platform.update_custom_field', {
      fieldId,
      label: 'Hạng khách',
      position: 7,
      pii: true,
      enumValues: [
        { value: 'vip', label: 'Khách VIP', color: 3 },
        { value: 'thuong', label: 'Thường', archived: true },
        { label: 'Bạc', color: 6 },
      ],
    });
    expect(result).toMatchObject({ status: 'applied' });
    expect(await row(id, fieldId)).toMatchObject({
      key: 'hang',
      label: 'Hạng khách',
      position: 7,
      pii: true,
      revision: 2,
      enum_values: [
        { value: 'vip', label: 'Khách VIP', archived: false, color: 3 },
        { value: 'thuong', label: 'Thường', archived: true, color: 0 },
        { value: 'bac', label: 'Bạc', archived: false, color: 6 },
      ],
    });
  });

  it('rejects changing kind, scale, target, multiple or removing an option', async () => {
    const id = await workspace();
    const number = await define(
      id,
      field({ label: 'Điểm', kind: 'number', scale: 1, pii: false }),
    );
    const relation = await define(
      id,
      field({
        label: 'Người giới thiệu',
        kind: 'relation',
        target: 'contacts.contact',
        multiple: false,
      }),
    );
    const select = await define(
      id,
      field({
        label: 'Nguồn',
        kind: 'enum',
        pii: false,
        enumValues: [{ label: 'Facebook' }, { label: 'Zalo' }],
      }),
    );
    const before = await footprint(id);
    for (const [fieldId, change] of [
      [number.fieldId, { kind: 'text' }],
      [number.fieldId, { scale: 2 }],
      [relation.fieldId, { target: 'tasks.task' }],
      [relation.fieldId, { multiple: true }],
    ] as const) {
      const name = Object.keys(change)[0] ?? '';
      expect(
        await run(id, 'platform.update_custom_field', {
          fieldId,
          label: 'Đổi',
          ...change,
        }),
      ).toEqual({
        status: 'rejected',
        code: 'command.invalid_input',
        details: {
          paths: [name],
          fieldCodes: { [name]: 'platform.custom_field.immutable' },
        },
      });
    }
    expect(
      await run(id, 'platform.update_custom_field', {
        fieldId: select.fieldId,
        enumValues: [{ value: 'facebook', label: 'Facebook' }],
      }),
    ).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.option_removed',
      details: { paths: ['enumValues'] },
    });
    expect(
      await run(id, 'platform.update_custom_field', {
        fieldId: number.fieldId,
        enumValues: [{ label: 'A' }],
      }),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.options_not_allowed',
    });
    expect(await footprint(id)).toEqual(before);
  });
});

describe('limit (AC3)', () => {
  it('refuses a 31st active field on create and on restore', async () => {
    const id = await workspace();
    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1)
      ids.push(
        (await define(id, field({ label: `Trường ${String(i)}`, pii: false })))
          .fieldId,
      );
    expect(await run(id, 'platform.define_custom_field', field())).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.limit_reached',
      details: { paths: ['entity'] },
    });
    const archived = ids[0] ?? '';
    expect(
      await run(id, 'platform.archive_custom_field', { fieldId: archived }),
    ).toMatchObject({ status: 'applied' });
    await define(id, field());
    expect(
      await run(id, 'platform.restore_custom_field', { fieldId: archived }),
    ).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.limit_reached',
      details: { paths: ['fieldId'] },
    });
    expect(await active(id)).toHaveLength(30);
  });
});

describe('archive and restore (AC4)', () => {
  it('drops the field from the active definitions and brings it back unchanged', async () => {
    const id = await workspace();
    const kept = await define(id, field({ label: 'Mã nội bộ', kind: 'text' }));
    const { fieldId } = await define(
      id,
      field({
        kind: 'multi_select',
        label: 'Sở thích',
        pii: false,
        enumValues: [{ label: 'Trà', color: 2 }],
      }),
    );
    const before = await active(id);
    expect(before.map((f) => f.key)).toEqual(['ma_noi_bo', 'so_thich']);
    expect(
      await run(id, 'platform.archive_custom_field', { fieldId }),
    ).toMatchObject({ status: 'applied' });
    expect((await active(id)).map((f) => f.id)).toEqual([kept.fieldId]);
    // An archived field cannot be edited or archived twice.
    for (const [name, input] of [
      ['platform.archive_custom_field', { fieldId }],
      ['platform.update_custom_field', { fieldId, label: 'Khác' }],
    ] as const)
      expect(await run(id, name, input)).toEqual({
        status: 'rejected',
        code: 'platform.custom_field.archived',
        details: { paths: ['fieldId'] },
      });
    expect(
      await run(id, 'platform.restore_custom_field', { fieldId }),
    ).toMatchObject({ status: 'applied' });
    expect(await active(id)).toEqual(before);
    expect(
      await run(id, 'platform.restore_custom_field', { fieldId }),
    ).toMatchObject({
      status: 'rejected',
      code: 'platform.custom_field.not_archived',
    });
    const events = await sql<{
      type: string;
    }>`select type from platform.outbox_event where workspace_id=${id} and aggregate_id=${fieldId} order by aggregate_seq`.execute(
      admin,
    );
    expect(events.rows.map((e) => e.type)).toEqual([
      'platform.custom_field_defined',
      'platform.custom_field_archived',
      'platform.custom_field_restored',
    ]);
  });

  it('skips a kind this release does not know (ADR-021 §8.4)', async () => {
    const id = await workspace();
    const { fieldId } = await define(id);
    await admin
      .transaction()
      .execute(async (db) => {
        await sql`alter table platform.custom_field disable trigger user`.execute(
          db,
        );
        await sql`alter table platform.custom_field drop constraint custom_field_kind_check`.execute(
          db,
        );
        await sql`update platform.custom_field set kind='future_kind' where workspace_id=${id} and id=${fieldId}`.execute(
          db,
        );
        expect(
          await readActiveCustomFields(db, id, 'contacts.contact'),
        ).toEqual([]);
        // Roll the probe back.
        throw new Error('rollback');
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'rollback')
          throw error;
      });
    expect((await active(id)).map((f) => f.id)).toEqual([fieldId]);
  });
});

describe('validation (AC5)', () => {
  it('rejects by field: label, options, entity without custom, inactive module', async () => {
    const id = await workspace();
    const before = await footprint(id);
    const invalid = async (input: unknown) =>
      run(id, 'platform.define_custom_field', input);
    expect(await invalid(field({ label: '  ' }))).toEqual({
      status: 'rejected',
      code: 'command.invalid_input',
      details: {
        paths: ['label'],
        fieldCodes: { label: 'platform.custom_field.label_required' },
      },
    });
    expect(await invalid(field({ label: 'x'.repeat(81) }))).toMatchObject({
      code: 'command.invalid_input',
      details: {
        fieldCodes: { label: 'platform.custom_field.label_too_long' },
      },
    });
    expect(await invalid(field({ kind: 'enum' }))).toMatchObject({
      code: 'command.invalid_input',
      details: {
        fieldCodes: { enumValues: 'platform.custom_field.options_required' },
      },
    });
    expect(
      await invalid(
        field({
          kind: 'enum',
          enumValues: [{ label: 'VIP' }, { label: 'vip' }],
        }),
      ),
    ).toMatchObject({
      code: 'command.invalid_input',
      details: {
        fieldCodes: { enumValues: 'platform.custom_field.option_duplicate' },
      },
    });
    for (const entity of [
      'contacts.contact_snapshot',
      'tasks.task',
      'nothing.here',
    ])
      expect(await invalid(field({ entity }))).toEqual({
        status: 'rejected',
        code: 'platform.custom_field.entity_unavailable',
        details: { paths: ['entity'] },
      });
    // Relation target must be a table with a title of an active module.
    expect(
      await invalid(
        field({ kind: 'relation', target: 'tasks.task', multiple: false }),
      ),
    ).toEqual({
      status: 'rejected',
      code: 'platform.custom_field.target_unavailable',
      details: { paths: ['target'] },
    });
    expect(await footprint(id)).toEqual(before);
  });

  it('keeps definitions of a disabled module but refuses every change until it is back', async () => {
    const id = await workspace();
    const { fieldId } = await define(id);
    await run(id, 'platform.uninstall_module', { moduleId: 'contacts' });
    const before = await footprint(id);
    for (const [name, input, path] of [
      ['platform.define_custom_field', field({ label: 'Khác' }), 'entity'],
      ['platform.update_custom_field', { fieldId, label: 'Khác' }, 'fieldId'],
      ['platform.archive_custom_field', { fieldId }, 'fieldId'],
    ] as const)
      expect(await run(id, name, input)).toEqual({
        status: 'rejected',
        code: 'platform.custom_field.entity_unavailable',
        details: { paths: [path] },
      });
    expect(await footprint(id)).toEqual(before);
    await run(id, 'platform.install_module', {
      moduleId: 'contacts',
      version: contactsManifest.version,
    });
    expect((await active(id)).map((f) => f.id)).toEqual([fieldId]);
  });
});

describe('access (AC6)', () => {
  it('rejects staff for all four commands and kits cannot grant the key', async () => {
    const id = await workspace();
    const { fieldId } = await define(id);
    await run(id, 'platform.archive_custom_field', { fieldId });
    const archivedId = fieldId;
    const { fieldId: activeId } = await define(id, field({ label: 'Khác' }));
    const staff = await actorFor(id, 'staff');
    expect(staff.permissions.has('platform.manage_custom_fields')).toBe(false);
    const before = await footprint(id);
    for (const [name, input] of [
      ['platform.define_custom_field', field({ label: 'Mới' })],
      ['platform.update_custom_field', { fieldId: activeId, label: 'Mới' }],
      ['platform.archive_custom_field', { fieldId: activeId }],
      ['platform.restore_custom_field', { fieldId: archivedId }],
    ] as const) {
      expect(await run(id, name, input, staff)).toMatchObject({
        status: 'rejected',
        code: 'workspace.forbidden',
      });
      expect(
        await bus.dryRun(batch(id, staff, [{ name, input }])),
      ).toMatchObject({
        preview: { results: [{ ok: false, code: 'workspace.forbidden' }] },
      });
    }
    expect(await footprint(id)).toEqual(before);
    // owner_only: a kit staff grant is ignored and refused by validation.
    expect(
      resolvePermissions({
        role: 'staff',
        declared: corePermissions,
        kitStaffGrants: ['platform.manage_custom_fields'],
      }).has('platform.manage_custom_fields'),
    ).toBe(false);
    expect(() => {
      validatePermissionManifest(
        {
          id: 'platform',
          platform: true,
          permissions: corePermissions.filter((p) =>
            p.key.startsWith('platform.'),
          ),
          commands: [],
          queries: [],
        },
        { staffGrants: ['platform.manage_custom_fields'] },
      );
    }).toThrow('staffGrants.platform.manage_custom_fields');
    // A stale actor claiming the key without an owner membership is refused.
    const outsider: UserActor = {
      kind: 'user',
      accountId: otherAccount,
      role: 'owner',
      permissions: new Set(['platform.manage_custom_fields']),
    };
    expect(
      await run(id, 'platform.define_custom_field', field(), outsider),
    ).toMatchObject({ status: 'rejected', code: 'workspace.forbidden' });
  });

  it('isolates workspaces A and B (RLS)', async () => {
    const a = await workspace();
    const b = await workspace(otherAccount);
    const { fieldId } = await define(a);
    const ownerB = await actorFor(b, 'owner', otherAccount);
    const visible = await tenancy.withWorkspace(b, ownerB, async (db) => ({
      fields: (
        await sql<{ id: string }>`select id from platform.custom_field`.execute(
          db,
        )
      ).rows,
      read: await readActiveCustomFields(db, a, 'contacts.contact'),
    }));
    expect(visible).toEqual({ fields: [], read: [] });
    const before = await footprint(a);
    for (const [name, input] of [
      ['platform.update_custom_field', { fieldId, label: 'Của B' }],
      ['platform.archive_custom_field', { fieldId }],
    ] as const)
      expect(await run(b, name, input, ownerB)).toEqual({
        status: 'rejected',
        code: 'platform.custom_field.not_found',
        details: { paths: ['fieldId'] },
      });
    // B may reuse the same key: keys are unique per workspace.
    expect((await define(b, field(), ownerB)).key).toBe('ngay_sinh');
    expect(await footprint(a)).toEqual(before);
    await expect(
      tenancy.withWorkspace(b, ownerB, (db) =>
        sql`update platform.custom_field set workspace_id=${a}`.execute(db),
      ),
    ).rejects.toThrow();
  });
});

describe('undo (AC7)', () => {
  it('undoing a creation archives the field; undoing that restores it', async () => {
    const id = await workspace();
    const { fieldId, runId } = await define(id);
    const undone = await undo(id, runId);
    expect(undone).toMatchObject({ status: 'applied' });
    expect((await row(id, fieldId))?.status).toBe('archived');
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await undo(id, undone.runId)).toMatchObject({ status: 'applied' });
    expect((await row(id, fieldId))?.status).toBe('active');
  });

  it('undoing an update restores the snapshot and keeps later options hidden', async () => {
    const id = await workspace();
    const { fieldId } = await define(
      id,
      field({
        label: 'Hạng',
        kind: 'enum',
        pii: false,
        enumValues: [{ label: 'Thường', color: 1 }],
      }),
    );
    const original = await row(id, fieldId);
    const edited = await run(id, 'platform.update_custom_field', {
      fieldId,
      label: 'Hạng khách',
      pii: true,
      position: 4,
      enumValues: [
        { value: 'thuong', label: 'Phổ thông', color: 2 },
        { label: 'VIP' },
      ],
    });
    if (edited.status !== 'applied') throw new Error('update failed');
    const undone = await undo(id, edited.runId);
    expect(undone).toMatchObject({ status: 'applied' });
    expect(await row(id, fieldId)).toEqual({
      ...original,
      revision: 3,
      enum_values: [
        { value: 'thuong', label: 'Thường', archived: false, color: 1 },
        { value: 'vip', label: 'VIP', archived: true, color: 0 },
      ],
    });
    // Redo brings the edit back, from the snapshot taken by the undo.
    if (undone.status !== 'applied') throw new Error('undo failed');
    expect(await undo(id, undone.runId)).toMatchObject({ status: 'applied' });
    expect(await row(id, fieldId)).toMatchObject({
      label: 'Hạng khách',
      pii: true,
      position: 4,
    });
  });

  it('refuses undo when the field changed afterwards', async () => {
    const id = await workspace();
    const created = await define(id);
    const edited = await run(id, 'platform.update_custom_field', {
      fieldId: created.fieldId,
      label: 'Sinh nhật',
    });
    if (edited.status !== 'applied') throw new Error('update failed');
    await run(id, 'platform.update_custom_field', {
      fieldId: created.fieldId,
      position: 9,
    });
    const before = await footprint(id);
    for (const runId of [created.runId, edited.runId])
      expect(await bus.undo(id, await actorFor(id), runId)).toMatchObject({
        status: 'rejected',
        code: 'command.undo_conflict',
      });
    expect(await footprint(id)).toEqual(before);
  });
});
