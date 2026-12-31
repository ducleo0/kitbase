import { execFileSync } from 'node:child_process';
import {
  access,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineModule,
  validateModuleManifest,
} from '../../packages/sdk/src/module.js';
import { defineCommand } from '../../packages/sdk/src/command.js';
import {
  defineCollectionQuery,
  type CollectionDefinition,
} from '../../packages/sdk/src/query.js';
import type {
  StateMachineDef,
  StateTransitionDef,
} from '../../packages/sdk/src/state-machine.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import {
  snapshotModule,
  type Json,
  type ManifestSnapshot,
} from '../../packages/platform/registry/snapshot.js';
import {
  adminChange,
  checkContractRelease,
  contractChange,
} from '../../packages/platform/registry/contract-check.js';
import {
  registryArtifact,
  type RegistryArtifact,
} from '../../packages/platform/registry/artifact.js';
import {
  boardCommands,
  boardModule,
  stageMachine,
} from './fixtures/board-module.js';

const command = (
  input: z.ZodType = z.object({ value: z.string() }),
  name = 'probe.write',
) =>
  defineCommand({
    name,
    input,
    output: z.object({}),
    permission: 'probe.write',
    sources: ['admin'],
    visibility: 'public',
    risk: 'write',
    agent: 'propose',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler() {
      return Promise.resolve({});
    },
  });
const fixture = () =>
  defineModule({
    id: 'probe',
    version: '1.0.0',
    labelKey: 'fixture',
    dependsOn: {},
    permissions: [{ key: 'probe.write', labelKey: 'fixture' }],
    tables: {},
    commands: [command()],
    queries: [],
    events: [],
    migrations: './migrations',
  });
const notes = (version: string) =>
  `## ${version}\n- Updated public contract.\n`;

it('checks dependency compatibility across same-major snapshots without changing the contract hash', () => {
  const original = { ...fixture(), dependsOn: { extra: '^1.0.0' } };
  const before = snapshotModule(original);
  for (const dependsOn of [
    { extra: '^1.0.0', another: '^1.0.0' },
    { extra: '^1.1.0' },
    { extra: '^2.0.0' },
  ]) {
    for (const version of ['1.0.1', '1.1.0', '2.0.0']) {
      const next = snapshotModule({ ...original, version, dependsOn });
      expect(next.contractHash).toBe(before.contractHash);
      // The historical snapshot loop below uses this same comparison, including
      // snapshots older than the merge base.
      expect(contractChange(before, next)).toBe('major');
      const errors = checkContractRelease(before, next, notes(version));
      if (version === '2.0.0') expect(errors).toEqual([]);
      else expect(errors.join()).toContain('requires major');
    }
  }
  for (const dependsOn of [{ extra: '^1.0.0' }, {}]) {
    const next = snapshotModule({ ...original, version: '1.0.1', dependsOn });
    expect(contractChange(before, next)).toBe('none');
    expect(checkContractRelease(before, next, notes('1.0.1'))).toEqual([]);
  }
});

it('requires major/minor and a versioned changelog for public contract changes', () => {
  const original = fixture(),
    before = snapshotModule(original);
  for (const changed of [
    { ...original, commands: [] },
    { ...original, commands: [command(z.object({ value: z.number() }))] },
    { ...original, permissions: [] },
    {
      ...original,
      permissions: [
        {
          ...original.permissions[0],
          key: 'probe.write',
          labelKey: 'fixture',
          grant: 'owner_only' as const,
        },
      ],
    },
    { ...original, commands: [{ ...command(), agent: 'forbidden' as const }] },
  ]) {
    expect(contractChange(before, snapshotModule(changed))).toBe('major');
    expect(
      checkContractRelease(
        before,
        snapshotModule({ ...changed, version: '1.1.0' }),
        notes('1.1.0'),
      ).join(),
    ).toContain('requires major');
    expect(
      checkContractRelease(
        before,
        snapshotModule({ ...changed, version: '2.0.0' }),
        '',
      ).join(),
    ).toContain('CHANGELOG');
    expect(
      checkContractRelease(
        before,
        snapshotModule({ ...changed, version: '2.0.0' }),
        notes('2.0.0'),
      ),
    ).toEqual([]);
  }
  const addition = {
    ...original,
    commands: [...original.commands, command(undefined, 'probe.other')],
  };
  expect(
    checkContractRelease(
      before,
      snapshotModule({ ...addition, version: '1.0.1' }),
      notes('1.0.1'),
    ).join(),
  ).toContain('requires minor');
  expect(
    checkContractRelease(
      before,
      snapshotModule({ ...addition, version: '1.1.0' }),
      '## 1.1.0\n',
    ),
  ).not.toEqual([]);
  expect(
    checkContractRelease(
      before,
      snapshotModule({ ...addition, version: '1.1.0' }),
      notes('1.1.0'),
    ),
  ).toEqual([]);
});

it('ignores handler bodies and declaration ordering, but versions metadata changes', () => {
  const original = fixture(),
    before = snapshotModule(original);
  const changed = {
    ...original,
    commands: [
      {
        ...command(),
        handler() {
          throw new Error('different body');
        },
      },
    ],
  };
  expect(snapshotModule(changed).contractHash).toBe(before.contractHash);
  expect(snapshotModule(changed).manifestHash).toBe(before.manifestHash);
  expect(checkContractRelease(before, snapshotModule(changed), '')).toEqual([]);
  expect(
    checkContractRelease(
      before,
      snapshotModule({ ...original, labelKey: 'new' }),
      '',
    ).join(),
  ).toContain('version increase');
  const metadata = snapshotModule({
    ...original,
    labelKey: 'new',
    version: '1.0.1',
  });
  expect(checkContractRelease(before, metadata, notes('1.0.1'))).toEqual([]);
  const two = {
    ...original,
    commands: [...original.commands, command(undefined, 'probe.other')],
  };
  expect(
    snapshotModule({ ...two, commands: [...two.commands].reverse() })
      .contractHash,
  ).toBe(snapshotModule(two).contractHash);
});

it('versions query and event schemas as well as command declarations', () => {
  const original = {
    ...fixture(),
    queries: [
      {
        name: 'probe.read',
        permission: 'probe.write',
        input: z.object({}),
        output: z.string(),
      },
    ],
    events: [
      {
        type: 'probe.changed',
        version: 1,
        aggregateType: 'record',
        payload: z.object({ value: z.string() }),
      },
    ],
  };
  const before = snapshotModule(original);
  const query = original.queries[0],
    event = original.events[0];
  if (!query || !event) throw new Error('Incomplete contract fixture');
  for (const changed of [
    { ...original, queries: [] },
    { ...original, queries: [{ ...query, output: z.number() }] },
    { ...original, events: [] },
    {
      ...original,
      events: [{ ...event, payload: z.object({ value: z.number() }) }],
    },
  ])
    expect(contractChange(before, snapshotModule(changed))).toBe('major');
});

type NamedFilters = CollectionDefinition['namedFilters'];
const overdue = {
  labelKey: 'fixture',
  filter: { stage: { eq: 'todo' } },
  markRows: true as const,
};
const listing = (
  namedFilters?: NamedFilters,
  version = '1.0.0',
  admin?: ModuleManifest['admin'],
): ModuleManifest =>
  defineModule({
    ...fixture(),
    version,
    queries: [
      defineCollectionQuery({
        name: 'probe.list',
        entity: 'probe.record',
        permission: 'probe.write',
        fields: ['title', 'stage'],
        filters: ['stage'],
        sorts: ['title'],
        ...(namedFilters ? { namedFilters } : {}),
      }),
    ],
    tables: {
      record: {
        labelKey: 'fixture',
        columns: {
          title: { kind: 'text' },
          stage: { kind: 'enum', enumValues: ['todo', 'done'] },
        },
      },
    },
    ...(admin ? { admin } : {}),
  });
/** Edit a snapshot directly for shapes the SDK cannot produce. */
const edited = (
  snapshot: ManifestSnapshot,
  edit: (manifest: Record<string, Json>) => void,
  version = snapshot.version,
): ManifestSnapshot => {
  const manifest = structuredClone(snapshot.manifest);
  edit(manifest);
  return {
    ...snapshot,
    version,
    manifest,
    manifestHash: `${snapshot.manifestHash}-edited`,
    contractHash: `${snapshot.contractHash}-edited`,
  };
};
const node = (value: Json | undefined, ...path: string[]) => {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== 'object' || Array.isArray(current))
      throw new Error(`Missing ${path.join('.')}`);
    current = current[key];
  }
  if (!current || typeof current !== 'object' || Array.isArray(current))
    throw new Error(`Missing ${path.join('.')}`);
  return current;
};
const firstQuery = (manifest: Record<string, Json>) => {
  const queries = manifest.queries;
  if (!Array.isArray(queries)) throw new Error('Missing queries');
  return node(queries[0]);
};
/** Minor: x.0.1 must be refused, x.1.0 accepted. */
const expectMinor = (
  before: ManifestSnapshot,
  next: (version: string) => ManifestSnapshot,
) => {
  expect(contractChange(before, next('1.0.1'))).toBe('minor');
  expect(
    checkContractRelease(before, next('1.0.1'), notes('1.0.1')).join(),
  ).toContain('requires minor');
  expect(checkContractRelease(before, next('1.1.0'), notes('1.1.0'))).toEqual(
    [],
  );
};

it('treats compatible additions as minor (ADR-016 §5, ADR-019 §6, #105)', () => {
  // Command with a strict input gains an optional property.
  const strict = {
    ...fixture(),
    commands: [command(z.strictObject({ value: z.string() }))],
  };
  expectMinor(snapshotModule(strict), (version) =>
    snapshotModule({
      ...strict,
      version,
      commands: [
        command(
          z.strictObject({ value: z.string(), note: z.string().optional() }),
        ),
      ],
    }),
  );
  // Collection query without named filters gains one marking rows:
  // `namedFilter` and `include.matches` leave `{"not":{}}`, output gains `matches`.
  const plain = snapshotModule(listing());
  expectMinor(plain, (version) =>
    snapshotModule(listing({ overdue }, version)),
  );
  // A second named filter, with and without row marking.
  const one = snapshotModule(listing({ overdue }));
  for (const second of [
    { labelKey: 'fixture', filter: { stage: { eq: 'done' } } },
    {
      labelKey: 'fixture',
      filter: { stage: { eq: 'done' } },
      markRows: true as const,
    },
  ])
    expectMinor(one, (version) =>
      snapshotModule(listing({ overdue, finished: second }, version)),
    );
  // Only the admin projection changes (ADR-019 §6.1): icon or form.
  expectMinor(plain, (version) =>
    snapshotModule(listing(undefined, version, { icon: 'package', views: [] })),
  );
  const withForm = {
    ...strict,
    tables: {
      record: {
        labelKey: 'fixture',
        columns: { value: { kind: 'text' as const } },
      },
    },
  };
  expectMinor(snapshotModule(withForm), (version) =>
    snapshotModule({
      ...withForm,
      version,
      admin: {
        views: [
          {
            entity: 'probe.record',
            kind: 'form',
            permission: 'probe.write',
            command: 'probe.write',
            fields: ['value'],
            form: {
              mode: 'create',
              bindings: { value: 'value' },
              idOutput: 'id',
            },
          },
        ],
      },
    }),
  );
});

it('treats relabelling a named filter or a permission as no contract change', () => {
  const before = snapshotModule(listing({ overdue }));
  const relabelled = snapshotModule(
    listing({ overdue: { ...overdue, labelKey: 'renamed' } }, '1.0.1'),
  );
  expect(relabelled.contractHash).not.toBe(before.contractHash);
  expect(contractChange(before, relabelled)).toBe('none');
  expect(checkContractRelease(before, relabelled, notes('1.0.1'))).toEqual([]);
  const original = fixture();
  expect(
    contractChange(
      snapshotModule(original),
      snapshotModule({
        ...original,
        permissions: [{ key: 'probe.write', labelKey: 'renamed' }],
      }),
    ),
  ).toBe('none');
});

it('keeps every other schema, collection or declaration change major (#105)', () => {
  const expectMajor = (before: ManifestSnapshot, after: ManifestSnapshot) => {
    expect(contractChange(before, after)).toBe('major');
    expect(
      checkContractRelease(
        before,
        { ...after, version: '1.1.0' },
        notes('1.1.0'),
      ).join(),
    ).toContain('requires major');
  };
  const optional = {
    ...fixture(),
    commands: [
      command(
        z.strictObject({ value: z.string(), note: z.string().optional() }),
      ),
    ],
  };
  const before = snapshotModule(optional);
  for (const input of [
    // New required property; optional becomes required; property removed.
    z.strictObject({
      value: z.string(),
      note: z.string().optional(),
      extra: z.string(),
    }),
    z.strictObject({ value: z.string(), note: z.string() }),
    z.strictObject({ value: z.string() }),
    // additionalProperties changes (strictObject to object).
    z.object({ value: z.string(), note: z.string().optional() }),
  ])
    expectMajor(
      before,
      snapshotModule({ ...optional, commands: [command(input)] }),
    );
  // Widening an ordinary input enum.
  const enumInput = {
    ...fixture(),
    commands: [command(z.strictObject({ value: z.enum(['a']) }))],
  };
  expectMajor(
    snapshotModule(enumInput),
    snapshotModule({
      ...enumInput,
      commands: [command(z.strictObject({ value: z.enum(['a', 'b']) }))],
    }),
  );
  // Removing an output property.
  const output = (schema: z.ZodType) => ({
    ...fixture(),
    commands: [{ ...command(), output: schema }],
  });
  expectMajor(
    snapshotModule(
      output(z.object({ id: z.string(), note: z.string().optional() })),
    ),
    snapshotModule(output(z.object({ id: z.string() }))),
  );
  // Named filters: removed, filter changed, markRows changed.
  const one = snapshotModule(listing({ overdue }));
  for (const namedFilters of [
    undefined,
    { overdue: { ...overdue, filter: { stage: { eq: 'done' } } } },
    { overdue: { labelKey: 'fixture', filter: overdue.filter } },
  ])
    expectMajor(one, snapshotModule(listing(namedFilters)));
  // Narrowing the `namedFilter` enum, or widening it beyond the new keys.
  const two = snapshotModule(
    listing({
      overdue,
      finished: { ...overdue, filter: { stage: { eq: 'done' } } },
    }),
  );
  expectMajor(
    two,
    edited(two, (manifest) => {
      node(firstQuery(manifest), 'input', 'properties', 'namedFilter').enum = [
        'overdue',
      ];
    }),
  );
  expectMajor(
    one,
    edited(one, (manifest) => {
      node(firstQuery(manifest), 'input', 'properties', 'namedFilter').enum = [
        'overdue',
        'extra',
      ];
    }),
  );
  // `{"not":{}}` listed in `required` is not a free slot.
  const plain = snapshotModule(listing());
  const pinned = edited(plain, (manifest) => {
    node(firstQuery(manifest), 'input').required = ['namedFilter'];
  });
  expectMajor(
    pinned,
    edited(pinned, (manifest) => {
      node(firstQuery(manifest), 'input', 'properties').namedFilter = {
        type: 'string',
        enum: ['x'],
      };
    }),
  );
  // A new declaration does not soften a breaking change elsewhere.
  expectMajor(
    before,
    snapshotModule({
      ...optional,
      commands: [
        command(z.strictObject({ value: z.string() })),
        command(undefined, 'probe.other'),
      ],
    }),
  );
  // Unchanged behaviour: events stay exact, even for an optional payload field.
  const event = {
    type: 'probe.changed',
    version: 1,
    aggregateType: 'record',
    payload: z.strictObject({ value: z.string() }),
  };
  const withEvent = { ...fixture(), events: [event] };
  expectMajor(
    snapshotModule(withEvent),
    snapshotModule({
      ...withEvent,
      events: [
        {
          ...event,
          payload: z.strictObject({
            value: z.string(),
            note: z.string().optional(),
          }),
        },
      ],
    }),
  );
});

it('checks real composition against merge-base and every historical snapshot in its major', async () => {
  const root = process.cwd();
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const base = git('merge-base', 'HEAD', 'origin/main');
  const current = await registryArtifact(root);
  expect(current.errors).toEqual([]);
  // Only manifest-bearing commits matter; handler-only commits cannot change the projection.
  const revisions = new Set([
    base,
    ...git(
      'log',
      '--format=%H',
      base,
      '--',
      'packages/platform/registry/manifest.ts',
      'packages/platform/identity/manifest.ts',
      'packages/platform/command/manifest.ts',
      'packages/modules',
      'packages/kits',
    )
      .split('\n')
      .filter(Boolean),
  ]);
  const temporary = await mkdtemp(join(tmpdir(), 'kitbase-registry-base-'));
  const errors: string[] = [];
  try {
    for (const revision of revisions) {
      // Older revisions preceding the registry are outside the snapshot format's history.
      if (!git('ls-tree', revision, 'packages/platform/registry/core.ts'))
        continue;
      const directory = join(temporary, revision);
      await mkdir(directory);
      // Write the archive to a file instead of buffering it in node (ENOBUFS).
      const archive = join(temporary, `${revision}.tar`);
      execFileSync('git', [
        'archive',
        `--output=${archive}`,
        revision,
        'packages',
      ]);
      execFileSync('tar', ['-xf', archive, '-C', directory]);
      await rm(archive);
      await symlink(
        join(root, 'node_modules'),
        join(directory, 'node_modules'),
        'dir',
      );
      for (const pkg of ['platform', 'sdk'])
        await symlink(
          join(root, 'packages', pkg, 'node_modules'),
          join(directory, 'packages', pkg, 'node_modules'),
          'dir',
        );
      for (const kind of ['modules', 'kits', 'connectors']) {
        const entries = await readdir(join(directory, 'packages', kind), {
          withFileTypes: true,
        }).catch((error: unknown) => {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
          throw error;
        });
        for (const entry of entries.filter((item) => item.isDirectory())) {
          const dependencies = join(
            root,
            'packages',
            kind,
            entry.name,
            'node_modules',
          );
          if (
            await access(dependencies).then(
              () => true,
              () => false,
            )
          )
            await symlink(
              dependencies,
              join(directory, 'packages', kind, entry.name, 'node_modules'),
              'dir',
            );
        }
      }
      const previous = JSON.parse(
        execFileSync(
          process.execPath,
          [
            '--import',
            'tsx',
            resolve('packages/platform/registry/artifact.ts'),
            directory,
          ],
          { encoding: 'utf8' },
        ),
      ) as RegistryArtifact;
      for (const snapshot of previous.snapshots) {
        const next = current.snapshots.find(
          (item) => item.kind === snapshot.kind && item.id === snapshot.id,
        );
        if (
          revision !== base &&
          next?.version.split('.')[0] !== snapshot.version.split('.')[0]
        )
          continue;
        if (revision !== base && next) {
          if (contractChange(snapshot, next) === 'major')
            errors.push(
              `${snapshot.id}: incompatible historical contract ${snapshot.version}`,
            );
          continue;
        }
        const path =
          current.directories[`${snapshot.kind}/${snapshot.id}`] ??
          join(
            root,
            'packages/platform',
            snapshot.id === 'platform'
              ? 'registry'
              : snapshot.id === 'commands'
                ? 'command'
                : snapshot.id,
          );
        const changelog = await readFile(
          join(path, 'CHANGELOG.md'),
          'utf8',
        ).catch(() => '');
        errors.push(
          ...checkContractRelease(snapshot, next, changelog).map(
            (error) => `${revision.slice(0, 8)}: ${error}`,
          ),
        );
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  expect([...new Set(errors)]).toEqual([]);
}, 120_000);

// #189, ADR-019 §6.1: level of a change in the admin part of the contract.
type AdminDeclaration = NonNullable<ModuleManifest['admin']>;
type AdminView = AdminDeclaration['views'][number];
const updateCard = (note = false) =>
  defineCommand({
    name: 'stage_sample.update_card',
    permission: 'stage_sample.edit',
    input: z.strictObject({
      cardId: z.uuid(),
      title: z.string().min(1).max(200).optional(),
      ...(note ? { note: z.string().max(2000).optional() } : {}),
    }),
    output: z.object({ cardId: z.uuid() }),
    sources: ['admin'],
    visibility: 'public',
    risk: 'write',
    agent: 'propose',
    emits: [],
    inverse: { kind: 'none', reason: 'fixture' },
    handler: (_ctx, input) => Promise.resolve({ cardId: input.cardId }),
  });
const cards = defineCollectionQuery({
  name: 'stage_sample.cards',
  entity: 'stage_sample.card',
  permission: 'stage_sample.view',
  fields: ['title', 'stage', 'created_at', 'note'],
  filters: ['stage'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
  countsBy: ['stage'],
  namedFilters: {
    open: { labelKey: 'fixture', filter: { stage: { eq: 'todo' } } },
  },
});
const [listView, boardView] = boardModule.admin.views as unknown as [
  AdminView,
  AdminView,
];
type FormBlock = NonNullable<AdminView['form']>;
const createBlock: FormBlock = {
  mode: 'create',
  bindings: { title: 'title', stage: 'stage' },
  idOutput: 'cardId',
};
const editBlock: FormBlock = {
  mode: 'edit',
  bindings: { title: 'title' },
  idInput: 'cardId',
  idOutput: 'cardId',
};
const createForm: AdminView = {
  entity: 'stage_sample.card',
  kind: 'form',
  permission: 'stage_sample.edit',
  command: 'stage_sample.create_card',
  fields: ['title', 'stage'],
  form: createBlock,
};
const editForm: AdminView = {
  entity: 'stage_sample.card',
  kind: 'form',
  permission: 'stage_sample.edit',
  query: 'stage_sample.cards',
  command: 'stage_sample.update_card',
  fields: ['title'],
  form: editBlock,
};
const richAdmin: AdminDeclaration = {
  icon: 'package',
  views: [listView, boardView, createForm, editForm],
  referenceQueries: { 'stage_sample.card': 'stage_sample.cards' },
};
/** Board, state machine, create/edit forms, reference query and icon. */
const rich: ModuleManifest = defineModule({
  ...boardModule,
  tables: {
    card: {
      ...boardModule.tables.card,
      columns: {
        ...boardModule.tables.card.columns,
        note: { kind: 'longtext', labelKey: 'admin.demo.name' },
      },
    },
  },
  commands: [...boardCommands, updateCard()],
  queries: [cards],
  admin: richAdmin,
});
const richSnapshot = snapshotModule(rich);
const variant =
  (patch: Partial<ModuleManifest>) =>
  (version: string): ManifestSnapshot =>
    snapshotModule({ ...rich, ...patch, version });
const admin = (patch: Partial<AdminDeclaration>) => ({
  admin: { ...richAdmin, ...patch },
});
const views = (...replacement: AdminView[]) => admin({ views: replacement });
/** The rich views with one replaced (`undefined` drops it). */
const viewAt = (index: number, view: AdminView | undefined) =>
  views(
    ...richAdmin.views.flatMap((item, at) =>
      at === index ? (view ? [view] : []) : [item],
    ),
  );
const machine = (patch: Partial<StateMachineDef>) => ({
  stateMachines: { stage: { ...stageMachine, ...patch } },
});
const edges = (
  edit: (transitions: StateTransitionDef[]) => StateTransitionDef[],
) => machine({ transitions: edit([...stageMachine.transitions]) });
const editedEdge = (index: number, patch: Partial<StateTransitionDef>) =>
  edges((transitions) =>
    transitions.map((transition, at) =>
      at === index ? { ...transition, ...patch } : transition,
    ),
  );
const formWith = (form: AdminView, patch: Partial<AdminView>) => ({
  ...form,
  ...patch,
});
const expectAdminMinor = (
  before: ManifestSnapshot,
  next: (version: string) => ManifestSnapshot,
) => {
  expect(before.version).toBe('1.0.0');
  expectMinor(before, next);
};
const expectAdminMajor = (next: (version: string) => ManifestSnapshot) => {
  expect(contractChange(richSnapshot, next('1.1.0'))).toBe('major');
  expect(
    checkContractRelease(richSnapshot, next('1.1.0'), notes('1.1.0')).join(),
  ).toContain('requires major');
  expect(
    checkContractRelease(richSnapshot, next('2.0.0'), notes('2.0.0')),
  ).toEqual([]);
};

describe('admin part of the contract (ADR-019 §6.1, #189)', () => {
  it('uses fixtures the SDK validator accepts', () => {
    for (const manifest of [
      rich,
      { ...rich, ...edges((t) => t.slice(1)) },
      {
        ...rich,
        commands: [...boardCommands, updateCard(true)],
        ...viewAt(
          3,
          formWith(editForm, {
            fields: ['title', 'note'],
            form: {
              mode: 'edit',
              bindings: { title: 'title', note: 'note' },
              idInput: 'cardId',
              idOutput: 'cardId',
            },
          }),
        ),
      },
    ])
      expect(() => validateModuleManifest(manifest)).not.toThrow();
  });

  it('keeps contract hashes byte-identical to the pre-refactor projection', async () => {
    // Values computed with the inline projection of 1a175c4 (before #189).
    expect(richSnapshot.contractHash).toBe(
      'c8f936b087e0c7dc5f072233c0153459b11926a086c6763e8beddd2002f6ee19',
    );
    expect(snapshotModule(boardModule).contractHash).toBe(
      '25cb702caa3f007426d5a6a79c6b0104172a750b03ce47ff78bb87e768cda73c',
    );
    expect(snapshotModule(fixture()).contractHash).toBe(
      '249a82371ecf8b5fdafe46faed04e8d988b76cc05528167fd5b37b0b7c3194e0',
    );
    // Released snapshots: a version's contract hash never changes.
    const pinned: Record<string, string> = {
      'module/identity@1.2.0':
        '3a0b23c367e36b74ff6a768428bcaa1691f13fc8eefa9745ad8ac7f53cb3aaf6',
      'module/commands@1.0.0':
        '3158e9cb41bbdda9acf0cef39c846fe8739f5bc220d8b7136bf66fe2f07fb8b2',
      'module/platform@1.3.0':
        '7d24472d675ca1b42b521f4af6355822ec1e67bcd22d04dd55c230d77e03ef90',
      'module/contacts@1.2.0':
        'c93fefc85ec77b36d0b34f2fb0de16c9579012eeb663d587fb0dd27ab987ba22',
      'module/tasks@4.0.0':
        '2445585701c92fefc2404976763311c797deac935622f409775c18a7236dc40c',
      'kit/starter@1.0.0':
        '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    };
    const { snapshots } = await registryArtifact(process.cwd());
    const checked = snapshots.filter((snapshot) => {
      const expected =
        pinned[`${snapshot.kind}/${snapshot.id}@${snapshot.version}`];
      if (expected) expect(snapshot.contractHash).toBe(expected);
      return expected !== undefined;
    });
    expect(checked.length).toBeGreaterThan(0);
  });

  it('treats the listed additions as minor', () => {
    const withoutBoard = (...extra: Partial<ModuleManifest>[]) =>
      snapshotModule(
        Object.assign(
          { ...rich, ...views(listView, createForm, editForm) },
          ...extra,
        ) as ModuleManifest,
      );
    // New board with its machine; an inert machine referenced the first time.
    expectAdminMinor(withoutBoard({ stateMachines: undefined }), variant({}));
    expectAdminMinor(withoutBoard(), variant({}));
    // New edge.
    expectAdminMinor(
      snapshotModule({ ...rich, ...edges((t) => t.slice(0, -1)) }),
      variant({}),
    );
    // New form.
    expectAdminMinor(
      snapshotModule({ ...rich, ...viewAt(3, undefined) }),
      variant({}),
    );
    // New field with its binding on the edit form (command gains an optional input).
    expectAdminMinor(
      richSnapshot,
      variant({
        commands: [...boardCommands, updateCard(true)],
        ...viewAt(
          3,
          formWith(editForm, {
            fields: ['title', 'note'],
            form: {
              mode: 'edit',
              bindings: { title: 'title', note: 'note' },
              idInput: 'cardId',
              idOutput: 'cardId',
            },
          }),
        ),
      }),
    );
    // Field order.
    expectAdminMinor(
      richSnapshot,
      variant(viewAt(2, formWith(createForm, { fields: ['stage', 'title'] }))),
    );
    // New reference query entity.
    expectAdminMinor(
      snapshotModule({ ...rich, ...admin({ referenceQueries: undefined }) }),
      variant({}),
    );
    // Icon added, changed or removed.
    const noIcon = { ...rich, ...admin({ icon: undefined }) };
    expectAdminMinor(snapshotModule(noIcon), variant({}));
    expectAdminMinor(richSnapshot, variant(admin({ icon: 'list-checks' })));
    expectAdminMinor(richSnapshot, (version) =>
      snapshotModule({ ...noIcon, version }),
    );
  });

  it('treats form.labels added, changed or removed as minor (ADR-026 §6.6)', () => {
    const labelled = (
      labels: Record<string, string> | undefined,
      version = '1.0.0',
    ) =>
      snapshotModule({
        ...rich,
        ...viewAt(
          2,
          formWith(createForm, {
            form: {
              ...createBlock,
              ...(labels === undefined ? {} : { labels }),
            },
          }),
        ),
        version,
      });
    const none = labelled(undefined);
    const first = labelled({ title: 'admin.demo.name' });
    const second = labelled({ title: 'admin.demo.name_override' });
    expectMinor(none, (version) =>
      labelled({ title: 'admin.demo.name' }, version),
    );
    expectMinor(first, (version) => labelled(undefined, version));
    expectMinor(first, (version) =>
      labelled({ title: 'admin.demo.name_override' }, version),
    );
    expect(first.contractHash).not.toBe(none.contractHash);
    expect(second.contractHash).not.toBe(first.contractHash);
  });

  it.each<[string, Partial<ModuleManifest>]>([
    ['edge removed', edges((t) => t.slice(1))],
    ['edge command', editedEdge(0, { command: 'stage_sample.restore_stage' })],
    ['edge idInput', editedEdge(0, { idInput: 'id' })],
    ['edge toInput', editedEdge(0, { toInput: 'target' })],
    ['edge expectedFromInput', editedEdge(0, { expectedFromInput: 'from' })],
    ['edge optional added', editedEdge(0, { optional: 'early' })],
    [
      'edge optional removed',
      edges((t) =>
        t.map((edge) => ({
          from: edge.from,
          to: edge.to,
          command: edge.command,
          idInput: edge.idInput,
          toInput: edge.toInput,
          expectedFromInput: edge.expectedFromInput,
        })),
      ),
    ],
    ['edge optional renamed', editedEdge(5, { optional: 'reopen_card' })],
    ['moveWith removed', viewAt(1, { ...boardView, moveWith: undefined })],
    [
      'machine renamed',
      {
        ...viewAt(1, { ...boardView, moveWith: 'stateMachine:lane' }),
        stateMachines: { lane: stageMachine },
      },
    ],
    ['board query', viewAt(1, { ...boardView, query: 'stage_sample.other' })],
    ['board groupBy', viewAt(1, { ...boardView, groupBy: 'title' })],
    ['machine field', machine({ field: 'title' })],
    ['machine entity', machine({ entity: 'stage_sample.other' })],
    ['form removed', viewAt(2, undefined)],
    [
      'form command',
      viewAt(2, formWith(createForm, { command: 'stage_sample.other' })),
    ],
    [
      'form query',
      viewAt(3, formWith(editForm, { query: 'stage_sample.other' })),
    ],
    [
      'form idInput',
      viewAt(
        3,
        formWith(editForm, {
          form: { ...editBlock, idInput: 'id' },
        }),
      ),
    ],
    [
      'form idOutput',
      viewAt(
        2,
        formWith(createForm, {
          form: { ...createBlock, idOutput: 'id' },
        }),
      ),
    ],
    [
      'field removed',
      viewAt(
        2,
        formWith(createForm, {
          fields: ['title'],
          form: { ...createBlock, bindings: { title: 'title' } },
        }),
      ),
    ],
    // Snapshot-only shape (the validator refuses a binding without a field).
    [
      'field removed, binding kept',
      viewAt(2, formWith(createForm, { fields: ['title'] })),
    ],
    [
      'binding removed',
      viewAt(
        2,
        formWith(createForm, {
          form: { ...createBlock, bindings: { title: 'title' } },
        }),
      ),
    ],
    [
      'binding target',
      viewAt(
        2,
        formWith(createForm, {
          form: {
            ...createBlock,
            bindings: { title: 'note', stage: 'stage' },
          },
        }),
      ),
    ],
    [
      'field added without its binding',
      viewAt(3, formWith(editForm, { fields: ['title', 'note'] })),
    ],
    ['reference queries removed', admin({ referenceQueries: undefined })],
    [
      'reference query changed',
      admin({ referenceQueries: { 'stage_sample.card': 'stage_sample.all' } }),
    ],
  ])('treats %s as major', (_name, patch) => {
    expectAdminMajor(variant(patch));
  });

  it('keeps a form addition major when an edge goes at the same time', () => {
    const before = snapshotModule({ ...rich, ...viewAt(3, undefined) });
    expect(contractChange(before, variant({})('1.1.0'))).toBe('minor');
    const after = variant(edges((t) => t.slice(1)))('1.1.0');
    expect(contractChange(before, after)).toBe('major');
    expect(
      checkContractRelease(before, after, notes('1.1.0')).join(),
    ).toContain('requires major');
  });

  it('treats changing the mode of a form as major', () => {
    // A form is identified by entity + mode: the old form is gone.
    const before = snapshotModule({ ...rich, ...viewAt(2, undefined) });
    const after = snapshotModule({
      ...rich,
      ...views(
        listView,
        boardView,
        formWith(editForm, { form: { ...editBlock, mode: 'create' } }),
      ),
      version: '1.1.0',
    });
    expect(contractChange(before, after)).toBe('major');
    expect(
      checkContractRelease(before, after, notes('1.1.0')).join(),
    ).toContain('requires major');
  });

  it('compares keys added to the hashed admin projection later exactly', () => {
    expect(adminChange({}, { future: 1 })).toBe('minor');
    expect(adminChange({ future: 1 }, { future: 2 })).toBe('major');
    expect(adminChange({ future: 1 }, {})).toBe('major');
    expect(adminChange({ future: 1 }, { future: 1 })).toBe('none');
  });

  it('refuses duplicate forms or edges in a snapshot', () => {
    const duplicate = (path: 'form' | 'edge') =>
      edited(richSnapshot, (manifest) => {
        if (path === 'edge') {
          const stage = node(manifest.stateMachines, 'stage');
          const edges = stage.transitions;
          if (!Array.isArray(edges) || edges[0] === undefined)
            throw new Error('edges');
          edges.push(structuredClone(edges[0]));
        } else {
          const views = node(manifest.admin).views;
          if (!Array.isArray(views) || views[2] === undefined)
            throw new Error('views');
          views.push(structuredClone(views[2]));
        }
      });
    expect(() => contractChange(richSnapshot, duplicate('edge'))).toThrow(
      /Duplicate contract transition/,
    );
    expect(() => contractChange(richSnapshot, duplicate('form'))).toThrow(
      /Duplicate contract form/,
    );
  });

  it.each<[string, Partial<ModuleManifest>]>([
    ['list view columns', viewAt(0, { ...listView, columns: ['title'] })],
    ['view named filters', viewAt(0, { ...listView, namedFilters: ['open'] })],
    [
      'board columns and filters',
      viewAt(1, { ...boardView, columns: ['title'], filters: [] }),
    ],
    [
      'inert state machine',
      {
        stateMachines: {
          stage: stageMachine,
          legacy: { entity: 'stage_sample.card', note: 'inert' },
        },
      },
    ],
    [
      'form without a form block',
      views(listView, boardView, createForm, editForm, {
        entity: 'stage_sample.card',
        kind: 'form',
        permission: 'stage_sample.edit',
        command: 'stage_sample.create_card',
        fields: ['title', 'stage'],
      }),
    ],
  ])('treats %s as outside the contract', (_name, patch) => {
    const next = variant(patch)('1.0.1');
    expect(next.manifestHash).not.toBe(richSnapshot.manifestHash);
    expect(contractChange(richSnapshot, next)).toBe('none');
    expect(checkContractRelease(richSnapshot, next, notes('1.0.1'))).toEqual(
      [],
    );
  });

  it('treats a kanban without moveWith and its inert machine as outside the contract', () => {
    const still = {
      ...rich,
      ...viewAt(1, { ...boardView, moveWith: undefined }),
    };
    const before = snapshotModule(still);
    for (const patch of [
      viewAt(1, { ...boardView, moveWith: undefined, columns: ['title'] }),
      edges((t) => t.slice(1)),
    ]) {
      const next = snapshotModule({ ...still, ...patch, version: '1.0.1' });
      expect(contractChange(before, next)).toBe('none');
      expect(checkContractRelease(before, next, notes('1.0.1'))).toEqual([]);
    }
  });
});

it('C05-S16 treats added collection fields and sorts as minor, removals and stray enum values as major', () => {
  const sorted = (
    fields: string[],
    sorts: string[],
    version = '1.0.0',
  ): ManifestSnapshot =>
    snapshotModule(
      defineModule({
        ...fixture(),
        version,
        queries: [
          defineCollectionQuery({
            name: 'probe.list',
            entity: 'probe.record',
            permission: 'probe.write',
            fields,
            sorts,
          }),
        ],
        tables: {
          record: {
            labelKey: 'fixture',
            columns: {
              title: { kind: 'text' },
              due: { kind: 'date' },
              updated_at: { kind: 'datetime' },
            },
          },
        },
      }),
    );
  const before = sorted(['title', 'due'], ['due']);
  // ADR-024 §3: a text column joins `sorts`; a field joins with its sort.
  expectMinor(before, (version) =>
    sorted(['title', 'due'], ['due', 'title'], version),
  );
  expectMinor(before, (version) =>
    sorted(['title', 'due', 'updated_at'], ['due', 'updated_at'], version),
  );
  expect(contractChange(before, sorted(['title', 'due'], ['due']))).toBe(
    'none',
  );
  for (const after of [
    sorted(['title', 'due'], []),
    sorted(['due'], ['due']),
    sorted(['title', 'due'], ['title']),
  ])
    expect(contractChange(before, after)).toBe('major');
  // The generated enums may grow only by the declared additions.
  for (const path of [
    ['sort', 'properties', 'field'],
    ['select', 'items'],
  ]) {
    const [property = '', ...rest] = path;
    expect(
      contractChange(
        before,
        edited(before, (manifest) => {
          const target = node(
            firstQuery(manifest),
            'input',
            'properties',
            property,
            ...rest,
          );
          target.enum = [...(target.enum as string[]), 'stray'];
        }),
      ),
    ).toBe('major');
  }
});
