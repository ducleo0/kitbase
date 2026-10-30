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
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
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
