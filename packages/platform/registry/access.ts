import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import pino from 'pino';
import { collectionLookup } from '../query/collection.js';
import { nestedQuery } from '../query/nested.js';
import type { CollectionContext } from '../../sdk/src/query.js';
import type { CommandActor } from '../../sdk/src/command.js';
import type { ModuleManifest, ModuleQuery } from '../../sdk/src/module.js';
import { moduleAgentTools, moduleVersionSchema } from '../../sdk/src/module.js';
import type { Tenancy } from '../tenancy/index.js';
import type { ModuleRegistry } from './index.js';
import { compareVersions, satisfies } from './semver.js';
import { readModuleInstallState } from './install-state.js';
import {
  installedDependenciesSchema,
  recoverableSources,
  recoveryActor,
} from './read-recovery.js';
import {
  isCoreListQuery,
  type CollectionListInput,
  type NestedQuery,
} from '../../sdk/src/query.js';
import { workspaceSchemaQuery } from './schema.js';

/** Reads are shared within a transaction and invalidated synchronously by lifecycle writes. */
export function createWorkspaceModuleAccess(
  getRegistry: () => ModuleRegistry,
  logger: {
    info(fields: {
      query: string;
      workspace_id: string;
      actor: string;
      duration: number;
      rows: number;
      code: string | null;
    }): void;
  } = pino(),
  now: () => Date = () => new Date(),
) {
  async function available<Database>(
    db: Transaction<Database>,
    workspaceId: string,
    readOnly = false,
  ) {
    const rows = await readModuleInstallState(db, workspaceId, readOnly);
    const registry = getRegistry();
    const accepted = new Map<string, boolean>();
    const active = (module: ModuleManifest): boolean => {
      if (module.core) return true;
      const previous = accepted.get(module.id);
      if (previous !== undefined) return previous;
      accepted.set(module.id, false);
      const row = rows.find((r) => r.module_id === module.id);
      const snapshotDependencies = installedDependenciesSchema.safeParse(
        row?.depends_on,
      );
      if (
        !row ||
        row.status !== 'active' ||
        !moduleVersionSchema.safeParse(row.version).success ||
        !snapshotDependencies.success ||
        row.version.split('.')[0] !== module.version.split('.')[0] ||
        compareVersions(module.version, row.version) < 0
      )
        return false;
      const dependencies = [
        ...Object.entries(snapshotDependencies.data),
        ...Object.entries(module.dependsOn),
      ];
      if (
        dependencies.some(([id, range]) => {
          const target = registry.get(id);
          return (
            !target || !satisfies(target.version, range) || !active(target)
          );
        })
      )
        return false;
      accepted.set(module.id, true);
      return true;
    };
    return registry.list().filter(active);
  }
  return {
    async executeQueries<Database>(
      tenancy: Tenancy<Database>,
      workspaceId: string,
      actor: CommandActor,
      requests: readonly { name: string; input: unknown }[],
    ) {
      if (actor.kind !== 'user') throw new Error('workspace.forbidden');
      if (requests.length < 1 || requests.length > 20)
        throw new Error('query.invalid_input');
      return tenancy.withWorkspace(
        workspaceId,
        actor,
        async (db) => {
          const readTime = now();
          const readClock = () => readTime;
          await sql`set local statement_timeout = '3s'`.execute(db);
          const modules = await available(db, workspaceId, true);
          let recovery:
            | {
                modules: ModuleManifest[];
                actor: Awaited<ReturnType<typeof recoveryActor>>;
              }
            | undefined;
          const collection = collectionLookup(
            db,
            workspaceId,
            actor,
            modules,
            readClock,
          );
          const context = {
            actor,
            db,
            workspaceId,
            modules,
            collection,
            // ADR-026 §6.8 A: a module's own query reads queries of others.
            query: nestedQuery({ actor, db, workspaceId, modules, collection }),
          };
          const results: (
            | { ok: true; data: unknown }
            | { ok: false; code: string; paths?: string[] }
          )[] = [];
          for (const [ordinal, request] of requests.entries()) {
            const started = performance.now();
            let queryName = 'unknown';
            try {
              const query =
                request.name === workspaceSchemaQuery.name
                  ? workspaceSchemaQuery
                  : getRegistry()
                      .list()
                      .flatMap((module) => module.queries)
                      .find((query) => query.name === request.name);
              if (!query) {
                results.push({ ok: false, code: 'query.not_found' });
                continue;
              }
              queryName = query.name;
              const active =
                query === workspaceSchemaQuery ||
                modules.some((module) => module.queries.includes(query));
              if (!active) {
                const sources = isCoreListQuery(query)
                  ? await recoverableSources(db, workspaceId, getRegistry())
                  : [];
                if (!sources.some((module) => module.queries.includes(query))) {
                  results.push({ ok: false, code: 'query.unavailable' });
                  continue;
                }
                recovery ??= {
                  modules: sources,
                  actor: await recoveryActor(db, workspaceId, actor, sources),
                };
              }
              if (
                !(active ? actor : recovery?.actor)?.permissions.has(
                  query.permission,
                )
              ) {
                results.push({ ok: false, code: 'workspace.forbidden' });
                continue;
              }
              const parsed = query.input.safeParse(request.input);
              if (!parsed.success) {
                results.push({
                  ok: false,
                  code: 'query.invalid_input',
                  paths: parsed.error.issues.map((issue) =>
                    issue.path.join('.'),
                  ),
                });
                continue;
              }
              try {
                const executable = query as ModuleQuery & {
                  execute(
                    context: CollectionContext & {
                      db: Transaction<Database>;
                      workspaceId: string;
                    },
                    input: unknown,
                  ): Promise<unknown>;
                };
                results.push({
                  ok: true,
                  data:
                    !active && recovery && query.collection
                      ? query.output.parse(
                          await collectionLookup(
                            db,
                            workspaceId,
                            recovery.actor,
                            modules,
                            readClock,
                            recovery.modules,
                          )(
                            query.collection,
                            parsed.data as CollectionListInput,
                          ),
                        )
                      : await executable.execute(context, parsed.data),
                });
              } catch (error) {
                if (error instanceof z.ZodError)
                  results.push({ ok: false, code: 'query.invalid_input' });
                else if (
                  error instanceof Error &&
                  [
                    'query.cursor_expired',
                    'query.invalid_input',
                    // A nested read (ADR-026 §6.8 A) the handler let through.
                    'query.unavailable',
                    'workspace.forbidden',
                  ].includes(error.message)
                ) {
                  // C16-S03: a refused custom field names its input path.
                  const paths =
                    'paths' in error &&
                    Array.isArray(error.paths) &&
                    error.paths.every((path) => typeof path === 'string')
                      ? error.paths
                      : undefined;
                  results.push({
                    ok: false,
                    code: error.message,
                    ...(paths ? { paths } : {}),
                  });
                } else throw error;
              }
            } catch (error) {
              logger.info({
                query: queryName,
                workspace_id: workspaceId,
                actor: actor.kind,
                duration: performance.now() - started,
                rows: 0,
                code:
                  typeof error === 'object' &&
                  error !== null &&
                  'code' in error &&
                  error.code === '57014'
                    ? 'query.timeout'
                    : 'query.failed',
              });
              throw error;
            } finally {
              const result = results[results.length - 1];
              // Every completed query emits only the allowlisted metadata.
              if (
                results.length > 0 &&
                result &&
                results.length === ordinal + 1
              )
                logger.info({
                  query: queryName,
                  workspace_id: workspaceId,
                  actor: actor.kind,
                  duration: performance.now() - started,
                  rows:
                    result.ok &&
                    typeof result.data === 'object' &&
                    result.data !== null &&
                    'items' in result.data &&
                    Array.isArray(result.data.items)
                      ? result.data.items.length
                      : 0,
                  code: result.ok ? null : result.code,
                });
            }
          }
          return { results };
        },
        { readOnly: true, isolationLevel: 'repeatable read' },
      );
    },
    /** Modules active now, under the lifecycle lock of a write transaction. */
    activeModules: <Database>(db: Transaction<Database>, workspaceId: string) =>
      available(db, workspaceId),
    queryGate: async <Database>(
      db: Transaction<Database>,
      workspaceId: string,
      query: ModuleQuery,
    ) =>
      (await available(db, workspaceId)).some((module) =>
        module.queries.includes(query),
      ),
    subscriberGate: async <Database>(
      db: Transaction<Database>,
      workspaceId: string,
      subscriberId: string,
    ) =>
      (await available(db, workspaceId)).some((module) =>
        module.subscriptions?.some(
          (subscriber) => subscriber.id === subscriberId,
        ),
      ),
    async permissionPolicy<Database>(
      tenancy: Tenancy<Database>,
      workspaceId: string,
      actor: CommandActor,
    ) {
      return tenancy.withWorkspace(
        workspaceId,
        actor,
        async (db) => {
          const modules = await available(db, workspaceId);
          const kit = (
            await sql<{
              staff: string[] | null;
            }>`select v.manifest->'roles'->'staff' as staff from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version where i.workspace_id=${workspaceId}`.execute(
              db,
            )
          ).rows[0];
          return {
            declared: modules.flatMap((module) => module.permissions),
            kitStaffGrants: kit?.staff ?? [],
          };
        },
        { isolationLevel: 'repeatable read' },
      );
    },
    commandGate: async <Database>(
      db: Transaction<Database>,
      workspaceId: string,
      name: string,
    ) => {
      const registry = getRegistry();
      // Core account commands must work before the workspace exists, without metadata reads.
      if (
        registry
          .list()
          .some((m) => m.core && m.commands.some((c) => c.name === name))
      )
        return true;
      return (await available(db, workspaceId)).some((m) =>
        m.commands.some((c) => c.name === name),
      );
    },
    async capabilities<Database>(
      tenancy: Tenancy<Database>,
      workspaceId: string,
      actor: CommandActor,
    ) {
      return tenancy.withWorkspace(workspaceId, actor, async (db) =>
        (await available(db, workspaceId)).map((module) => ({
          id: module.id,
          commands: module.commands.filter((c) => c.visibility === 'public'),
          queries: module.queries,
          tools: moduleAgentTools(module),
          admin: module.admin,
        })),
      );
    },
    async executeQuery<Database, Actor extends CommandActor, Input, Output>(
      tenancy: Tenancy<Database>,
      workspaceId: string,
      actor: Actor,
      query: ModuleQuery & {
        name: string;
        execute(
          context: {
            actor: Actor;
            db: Transaction<Database>;
            workspaceId: string;
            collection: CollectionContext['collection'];
            query: NestedQuery;
          },
          input: Input,
        ): Promise<Output>;
      },
      input: Input,
    ): Promise<Output> {
      return tenancy.withWorkspace(
        workspaceId,
        actor,
        async (db) => {
          await sql`set local statement_timeout = '3s'`.execute(db);
          const modules = await available(db, workspaceId, true);
          // Check object identity too: a caller cannot substitute a handler under a known name.
          if (!modules.some((m) => m.queries.some((q) => q === query))) {
            const sources = isCoreListQuery(query)
              ? await recoverableSources(db, workspaceId, getRegistry())
              : [];
            if (
              !sources.some((module) => module.queries.includes(query)) ||
              !query.collection
            )
              throw new Error('platform.module_unavailable');
            const reader = await recoveryActor(db, workspaceId, actor, sources);
            if (!reader.permissions.has(query.permission))
              throw new Error('workspace.forbidden');
            return query.output.parse(
              await collectionLookup(
                db,
                workspaceId,
                reader,
                modules,
                now,
                sources,
              )(
                query.collection,
                query.input.parse(input) as CollectionListInput,
              ),
            ) as Output;
          }
          const collection = collectionLookup(db, workspaceId, actor, modules);
          return query.execute(
            {
              actor,
              db,
              workspaceId,
              collection,
              query: nestedQuery({
                actor,
                db,
                workspaceId,
                modules,
                collection,
              }),
            },
            input,
          );
        },
        { readOnly: true, isolationLevel: 'repeatable read' },
      );
    },
  };
}
