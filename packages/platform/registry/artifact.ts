import { readdir, readFile, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  snapshotKit,
  snapshotModule,
  type ManifestSnapshot,
} from './snapshot.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import type { KitManifest } from '../../sdk/src/kit.js';
import { satisfies } from './semver.js';

const packageSchema = z.object({
  name: z.string(),
  exports: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});
export interface RegistryArtifact {
  snapshots: ManifestSnapshot[];
  errors: string[];
  directories: Record<string, string>;
}
export async function registryArtifact(
  root: string,
): Promise<RegistryArtifact> {
  const { platformModules } = (await import(
    pathToFileURL(join(root, 'packages/platform/registry/core.ts')).href
  )) as { platformModules: ModuleManifest[] };
  const snapshots = platformModules.map(snapshotModule);
  const errors: string[] = [],
    directories: Record<string, string> = {};
  const declarations: {
    kind: string;
    path: string;
    pkg: z.infer<typeof packageSchema>;
    manifest: ModuleManifest | KitManifest;
  }[] = [];
  for (const kind of ['modules', 'kits']) {
    const folder = join(root, 'packages', kind);
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      },
    );
    for (const entry of entries
      .filter((item) => item.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(folder, entry.name);
      const pkg = packageSchema.parse(
        JSON.parse(await readFile(join(path, 'package.json'), 'utf8')),
      );
      const allowed =
        kind === 'modules'
          ? ['./manifest', './contract', './admin', './storefront']
          : ['./manifest'];
      if (
        Object.keys(pkg.exports).some((key) => !allowed.includes(key)) ||
        !pkg.exports['./manifest'] ||
        (kind === 'modules' && !pkg.exports['./contract'])
      )
        errors.push(
          `${pkg.name}: exports must expose only approved entrypoints`,
        );
      for (const target of Object.values(pkg.exports)) {
        if (
          !target.startsWith('./') ||
          target.includes('*') ||
          !resolve(path, target).startsWith(`${path}/`)
        )
          errors.push(`${pkg.name}: invalid export target ${target}`);
        else if (
          !(await access(resolve(path, target)).then(
            () => true,
            () => false,
          ))
        )
          errors.push(`${pkg.name}: missing export target ${target}`);
      }
      const target = pkg.exports['./manifest'];
      if (!target) continue;
      const exported = (await import(
        pathToFileURL(resolve(path, target)).href
      )) as Record<string, unknown>;
      const manifest = Object.values(exported).find(
        (value) =>
          value &&
          typeof value === 'object' &&
          'id' in value &&
          'version' in value,
      ) as ModuleManifest | KitManifest | undefined;
      if (!manifest) throw new Error(`${pkg.name}: missing manifest export`);
      declarations.push({ kind, path, pkg, manifest });
      directories[`${kind === 'modules' ? 'module' : 'kit'}/${manifest.id}`] =
        path;
      snapshots.push(
        kind === 'modules'
          ? snapshotModule(manifest as ModuleManifest)
          : snapshotKit(manifest as KitManifest),
      );
    }
  }
  const modulePackages = new Map(
    declarations
      .filter((d) => d.kind === 'modules')
      .map((d) => [d.pkg.name, d.manifest.id]),
  );
  for (const declaration of declarations) {
    const { pkg, manifest, kind } = declaration;
    if (kind !== 'modules') continue;
    const expected = (manifest as ModuleManifest).dependsOn;
    for (const [id, range] of Object.entries(expected)) {
      const target = snapshots.find(
        (item) => item.kind === 'module' && item.id === id,
      );
      if (!target || !satisfies(target.version, range))
        errors.push(
          `${pkg.name}: missing or incompatible module ${id}@${range}`,
        );
    }
    const actual = Object.fromEntries(
      Object.entries(pkg.dependencies)
        .filter(([name]) => modulePackages.has(name))
        .map(([name, range]): [string, string] => [
          modulePackages.get(name) ?? name,
          range.replace(/^workspace:/, ''),
        ]),
    );
    if (
      Object.keys(pkg.devDependencies).some((name) => modulePackages.has(name))
    )
      errors.push(
        `${pkg.name}: module dependency must be a production dependency`,
      );
    if (
      JSON.stringify(Object.entries(expected).sort()) !==
      JSON.stringify(Object.entries(actual).sort())
    )
      errors.push(`${pkg.name}: dependsOn differs from package dependencies`);
  }
  const graph = new Map(
    declarations
      .filter((item) => item.kind === 'modules')
      .map((item) => [
        item.manifest.id,
        (item.manifest as ModuleManifest).dependsOn,
      ]),
  );
  const visited = new Set<string>(),
    visiting = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) {
      errors.push(`module dependency cycle: ${[...visiting, id].join(' -> ')}`);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of Object.keys(graph.get(id) ?? {}))
      visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of graph.keys()) visit(id);
  return { snapshots, errors, directories };
}

// A fresh process allows the base revision to use its own module/command registry.
if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(import.meta.filename)
) {
  const root = process.argv[2];
  if (!root) throw new Error('Repository root required');
  console.log(JSON.stringify(await registryArtifact(root)));
}
