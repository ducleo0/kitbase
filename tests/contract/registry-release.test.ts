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
import { expect, it } from 'vitest';
import { z } from 'zod';
import { defineModule } from '../../packages/sdk/src/module.js';
import { defineCommand } from '../../packages/sdk/src/command.js';
import {
  defineCollectionQuery,
  type CollectionDefinition,
} from '../../packages/sdk/src/query.js';
import type { ModuleManifest } from '../../packages/sdk/src/module.js';
import {
  snapshotModule,
  type Json,
  type ManifestSnapshot,
} from '../../packages/platform/registry/snapshot.js';
import {
  checkContractRelease,
  contractChange,
} from '../../packages/platform/registry/contract-check.js';
import {
  registryArtifact,
  type RegistryArtifact,
} from '../../packages/platform/registry/artifact.js';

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
  // Only the admin projection changes (A4): icon or form.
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
      const archive = execFileSync('git', ['archive', revision, 'packages']);
      execFileSync('tar', ['-x', '-C', directory], { input: archive });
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
