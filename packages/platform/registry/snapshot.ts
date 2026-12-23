import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ModuleManifest } from '../../sdk/src/module.js';
import type { KitManifest } from '../../sdk/src/kit.js';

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
  const contract = metadata({
    commands: operations,
    queries,
    events: module.events,
    permissions: module.permissions,
    operationAdapters: module.operationAdapters,
    // Keep existing contracts unchanged when optional display metadata is absent.
    ...(() => {
      const forms = (module.admin?.views ?? []).flatMap((view) =>
        view.kind === 'form' && view.form
          ? [
              {
                entity: view.entity,
                command: view.command,
                query: view.query,
                fields: view.fields,
                ...view.form,
              },
            ]
          : [],
      );
      // ADR-019 §6: only machines a board moves with are contract; inert
      // legacy records keep existing hashes unchanged.
      const machines = Object.fromEntries(
        (module.admin?.views ?? []).flatMap((view) => {
          const name =
            view.kind === 'kanban' && view.moveWith?.startsWith('stateMachine:')
              ? view.moveWith.slice('stateMachine:'.length)
              : undefined;
          const machine = name ? module.stateMachines?.[name] : undefined;
          return name && machine ? [[name, machine]] : [];
        }),
      );
      const boards = (module.admin?.views ?? []).flatMap((view) =>
        view.kind === 'kanban' && view.moveWith
          ? [
              {
                entity: view.entity,
                query: view.query,
                groupBy: view.groupBy,
                moveWith: view.moveWith,
              },
            ]
          : [],
      );
      const admin = {
        ...(Object.keys(machines).length
          ? { stateMachines: machines, boards }
          : {}),
        ...(module.admin?.icon === undefined
          ? {}
          : { icon: module.admin.icon }),
        // ADR-019 §6: bindings and reference queries are part of the contract.
        ...(forms.length ? { forms } : {}),
        ...(module.admin?.referenceQueries
          ? { referenceQueries: module.admin.referenceQueries }
          : {}),
      };
      return Object.keys(admin).length ? { admin } : {};
    })(),
  });
  const manifest = metadata({
    ...module,
    commands: operations,
    queries,
  }) as Record<string, Json>;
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
