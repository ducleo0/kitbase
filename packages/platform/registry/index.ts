import {
  defineModule,
  moduleAgentTools,
  moduleManifestSchema,
  validateModuleManifest,
  type ModuleManifest,
} from '../../sdk/src/module.js';
import { isPlatformModule } from './core.js';
import { validateKitManifest, type KitManifest } from '../../sdk/src/kit.js';
import { satisfies } from './semver.js';
import { snapshotModule, snapshotKit } from './snapshot.js';
import { bindCollectionOutput } from '../../sdk/src/query.js';

/** Build atomically from the composition root's declarations; no I/O or consumers. */
export function createModuleRegistry(
  declarations: readonly unknown[],
  kitDeclarations: readonly unknown[] = [],
) {
  const modules = new Map<string, ModuleManifest>();
  const errors: string[] = [];
  const kits = new Map<string, KitManifest>();
  // Collect targets before validation so cross-module references are order independent.
  // Invalid declarations are diagnosed by validateModuleManifest below, atomically.
  const tableReferences = new Set(
    declarations.flatMap((declaration) => {
      const parsed = moduleManifestSchema.safeParse(declaration);
      return parsed.success
        ? Object.keys(parsed.data.tables).map(
            (key) => `${parsed.data.id}.${key}`,
          )
        : [];
    }),
  );
  for (const declaration of declarations) {
    try {
      const manifest = validateModuleManifest(declaration, {
        tableReferences,
        platform:
          typeof declaration === 'object' &&
          declaration !== null &&
          isPlatformModule(declaration),
      });
      const previous = modules.get(manifest.id);
      if (previous) {
        if (
          snapshotModule(previous).manifestHash !==
          snapshotModule(manifest).manifestHash
        )
          errors.push(
            `Module ${manifest.id}: id: duplicate module/version with different content`,
          );
        continue;
      }
      modules.set(manifest.id, defineModule(manifest));
    } catch (error) {
      errors.push(String(error));
    }
  }
  for (const manifest of modules.values()) {
    for (const [table, metadata] of Object.entries(manifest.tables))
      for (const [field, column] of Object.entries(metadata.columns)) {
        if (column.kind !== 'ref' || !column.ref) continue;
        const [owner, entity] = column.ref.split('.');
        if (owner === manifest.id) continue;
        const target = modules.get(owner ?? '')?.tables[entity ?? ''];
        if (!target?.titleField || !target.columns[target.titleField])
          errors.push(
            `${manifest.id}: tables.${table}.${field}: cross-module ref target requires a valid titleField`,
          );
      }
    for (const [id, range] of Object.entries(manifest.dependsOn)) {
      const target = modules.get(id);
      if (!target) errors.push(`${manifest.id}: missing dependency ${id}`);
      else if (!satisfies(target.version, range))
        errors.push(
          `${manifest.id}: dependency version ${id}@${target.version} does not satisfy ${range}`,
        );
    }
  }
  const ordered: ModuleManifest[] = [],
    visited = new Set<string>(),
    visiting = new Set<string>();
  for (const manifest of modules.values())
    for (const subscriber of manifest.subscriptions ?? [])
      for (const event of subscriber.on) {
        const target = modules.get(event.split('.')[0] ?? '');
        if (
          !target?.events.some((candidate) => candidate.type === event) ||
          (target.id !== manifest.id &&
            !Object.hasOwn(manifest.dependsOn, target.id) &&
            !target.core)
        )
          errors.push(
            `${manifest.id}: subscriber ${subscriber.id}: unknown event ${event}`,
          );
      }
  const visit = (id: string): void => {
    if (visiting.has(id)) {
      errors.push(`dependency cycle: ${[...visiting, id].join(' -> ')}`);
      return;
    }
    if (visited.has(id)) return;
    const manifest = modules.get(id);
    if (!manifest) return;
    visiting.add(id);
    for (const target of Object.keys(manifest.dependsOn).sort()) visit(target);
    visiting.delete(id);
    visited.add(id);
    ordered.push(manifest);
  };
  for (const id of [...modules.keys()].sort()) visit(id);
  for (const declaration of kitDeclarations)
    try {
      const kit = validateKitManifest(
        declaration,
        [...modules.values()].map((module) => ({
          id: module.id,
          permissions: module.permissions,
          commands: module.commands,
          queries: module.queries,
          events: module.events,
          ...(module.rules ? { rules: module.rules } : {}),
          ...(module.storefront?.sections
            ? { storefront: { sections: module.storefront.sections } }
            : {}),
        })),
      );
      for (const [id, range] of Object.entries(kit.modules)) {
        const target = modules.get(id);
        if (target && !satisfies(target.version, range))
          errors.push(
            `Kit ${kit.id}: dependency version ${id} does not satisfy ${range}`,
          );
      }
      const previous = kits.get(kit.id);
      if (
        previous &&
        snapshotKit(previous).manifestHash !== snapshotKit(kit).manifestHash
      )
        errors.push(
          `Kit ${kit.id}: duplicate kit/version with different content`,
        );
      kits.set(kit.id, kit);
    } catch (error) {
      errors.push(String(error));
    }
  if (errors.length)
    throw new Error(`Registry rejected:\n${errors.join('\n')}`);
  // The composition root knows all public extension declarations. Bind their
  // output contracts here; runtime availability and permission still gate reads.
  for (const manifest of ordered)
    for (const query of manifest.queries) {
      if (!query.collection) continue;
      const table =
        manifest.tables[query.collection.entity.split('.')[1] ?? ''];
      if (!table) continue;
      const extensions = Object.fromEntries(
        ordered.flatMap((owner) =>
          (owner.extends ?? [])
            .filter(
              (extension) => extension.entity === query.collection?.entity,
            )
            .map((extension) => [
              extension.namespace,
              Object.fromEntries(
                extension.fields.map((field) => {
                  const column = owner.tables[extension.table]?.columns[field];
                  if (!column)
                    throw new Error(
                      `Invalid extension column ${owner.id}.${field}`,
                    );
                  return [field, column];
                }),
              ),
            ]),
        ),
      );
      bindCollectionOutput(query.collection, table.columns, extensions, {
        custom: table.custom === true,
      });
    }
  const snapshots = [
    ...ordered.map(snapshotModule),
    ...[...kits.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(snapshotKit),
  ];
  return Object.freeze({
    get: (id: string, version?: string) => {
      const module = modules.get(id);
      return !version || module?.version === version ? module : undefined;
    },
    getKit: (id: string, version?: string) => {
      const kit = kits.get(id);
      return !version || kit?.version === version ? kit : undefined;
    },
    order: () => [...ordered],
    snapshots: () => structuredClone(snapshots),
    list: () => [...modules.values()],
    tools: (id: string) => {
      const manifest = modules.get(id);
      if (!manifest) throw new Error(`Module ${id}: id: not registered`);
      return moduleAgentTools(manifest);
    },
  });
}
export type ModuleRegistry = ReturnType<typeof createModuleRegistry>;
