import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ModuleManifest } from '../../sdk/src/module.js';
import type { KitManifest } from '../../sdk/src/kit.js';
import { movingMachineName } from '../../sdk/src/state-machine.js';

export type Json = z.infer<ReturnType<typeof z.json>>;
export interface ManifestSnapshot {
  kind: 'module' | 'kit';
  id: string;
  version: string;
  manifestHash: string;
  contractHash: string;
  manifest: Record<string, Json>;
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  return JSON.stringify(value);
}
const hash = (value: unknown) =>
  createHash('sha256').update(canonical(value)).digest('hex');

function metadata(value: unknown, key = '', parent = ''): Json {
  if (value instanceof z.ZodType)
    return z.json().parse(z.toJSONSchema(value, { io: 'input' }));
  if (typeof value === 'function') {
    // The surrounding subscription/operation name is the stable code reference.
    if (key === 'handler' || key === 'build') return `${parent}.${key}`;
    throw new Error(`Unsupported executable metadata: ${key}`);
  }
  if (Array.isArray(value)) {
    const result = value.map((v) => metadata(v, '', parent));
    // These declaration collections are sets; ordered preset/action arrays are kept.
    if (
      [
        'commands',
        'queries',
        'events',
        'permissions',
        'operationAdapters',
        'subscriptions',
        'sources',
        'emits',
      ].includes(key)
    )
      result.sort((a, b) => canonical(a).localeCompare(canonical(b)));
    return result;
  }
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const name =
      typeof source.name === 'string'
        ? source.name
        : typeof source.id === 'string'
          ? source.id
          : parent;
    return Object.fromEntries(
      Object.entries(source)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, metadata(v, k, name)]),
    );
  }
  return z.json().parse(value);
}

export type JsonObject = { [key: string]: Json };
const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
/** Drops absent keys, as `metadata` does for undefined manifest values. */
const present = (value: Record<string, Json | undefined>): JsonObject =>
  Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, Json] => entry[1] !== undefined,
    ),
  );

/**
 * ADR-019 §6/§6.1: the admin part of the public contract, projected from the
 * manifest metadata. Hashed by `snapshotModule` and compared by
 * `contractChange`, so both read the same projection. Empty when the module
 * declares none of it, which keeps older contract hashes unchanged.
 */
export function adminContract(manifest: Record<string, Json>): JsonObject {
  const admin = isObject(manifest.admin) ? manifest.admin : {};
  const views = (Array.isArray(admin.views) ? admin.views : []).filter(
    isObject,
  );
  const declared = isObject(manifest.stateMachines)
    ? manifest.stateMachines
    : {};
  const forms = views.flatMap((view) =>
    view.kind === 'form' && isObject(view.form)
      ? [
          present({
            entity: view.entity,
            command: view.command,
            query: view.query,
            fields: view.fields,
            ...view.form,
          }),
        ]
      : [],
  );
  // Only machines a board or a list moves with are contract (ADR-024 §2);
  // inert legacy records keep existing hashes unchanged.
  const machines = Object.fromEntries(
    views.flatMap((view) => {
      const name = movingMachineName(view);
      const machine =
        name && Object.hasOwn(declared, name) ? declared[name] : undefined;
      return name && machine ? [[name, machine] as const] : [];
    }),
  );
  const boards = views.flatMap((view) =>
    view.kind === 'kanban' && view.moveWith
      ? [
          present({
            entity: view.entity,
            query: view.query,
            groupBy: view.groupBy,
            moveWith: view.moveWith,
          }),
        ]
      : [],
  );
  // ADR-024 §2: a list with a status cell, identified like a board by entity
  // + query + moveWith. Absent when no list moves, so hashes stay the same.
  const lists = views.flatMap((view) =>
    view.kind === 'list' && view.moveWith
      ? [
          present({
            entity: view.entity,
            query: view.query,
            moveWith: view.moveWith,
          }),
        ]
      : [],
  );
  return {
    ...(Object.keys(machines).length
      ? { stateMachines: machines, boards }
      : {}),
    ...(lists.length ? { lists } : {}),
    ...(admin.icon === undefined ? {} : { icon: admin.icon }),
    // Bindings and reference queries are part of the contract.
    ...(forms.length ? { forms } : {}),
    ...(admin.referenceQueries
      ? { referenceQueries: admin.referenceQueries }
      : {}),
  };
}

/** Sorted names of the tables that accept workspace custom fields (ADR-021 §3). */
export function customTables(manifest: Record<string, Json>): string[] {
  const tables = isObject(manifest.tables) ? manifest.tables : {};
  return Object.entries(tables)
    .filter(([, table]) => isObject(table) && table.custom === true)
    .map(([name]) => name)
    .sort();
}

/**
 * Tables Relation fields may point at, with their reference check, as sorted
 * `<table>:<resolve>` (ADR-025 §3.1). Workspace data may depend on them.
 */
export function relationTargets(manifest: Record<string, Json>): string[] {
  const tables = isObject(manifest.tables) ? manifest.tables : {};
  return Object.entries(tables)
    .flatMap(([name, table]) => {
      const target = isObject(table) ? table.relationTarget : undefined;
      return isObject(target) && typeof target.resolve === 'string'
        ? [`${name}:${target.resolve}`]
        : [];
    })
    .sort();
}

export function snapshotModule(module: ModuleManifest): ManifestSnapshot {
  // Explicit public contract projection: never serialize executable handler internals.
  const operations = module.commands.map((c) => ({
    name: c.name,
    permission: c.permission,
    input: c.input,
    output: c.output,
    sources: c.sources,
    visibility: c.visibility,
    agent: c.agent,
    risk: c.risk,
    emits: c.emits,
    inverse: c.inverse,
  }));
  const queries = module.queries.map((q) => ({
    collection: q.collection,
    name: q.name,
    permission: q.permission,
    input: q.input,
    output: q.output,
  }));
  const manifest = metadata({
    ...module,
    commands: operations,
    queries,
  }) as Record<string, Json>;
  const admin = adminContract(manifest);
  const custom = customTables(manifest);
  const targets = relationTargets(manifest);
  const contract = metadata({
    commands: operations,
    queries,
    events: module.events,
    permissions: module.permissions,
    operationAdapters: module.operationAdapters,
    // Keep existing contracts unchanged when optional display metadata is absent.
    ...(Object.keys(admin).length ? { admin } : {}),
    // ADR-021 §3: workspace data may depend on a table accepting custom fields.
    ...(custom.length ? { customTables: custom } : {}),
    // ADR-025 §3.1: Relation values of a workspace may point at these tables.
    ...(targets.length ? { relationTargets: targets } : {}),
  });
  return {
    kind: 'module',
    id: module.id,
    version: module.version,
    manifest,
    manifestHash: hash(manifest),
    contractHash: hash(contract),
  };
}
export function snapshotKit(kit: KitManifest): ManifestSnapshot {
  const manifest = metadata(kit) as Record<string, Json>;
  return {
    kind: 'kit',
    id: kit.id,
    version: kit.version,
    manifest,
    manifestHash: hash(manifest),
    contractHash: hash({}),
  };
}
