import { sql, type Transaction } from 'kysely';
import type { CommandActor } from '../../sdk/src/command.js';
import type { ModuleManifest, ModuleQuery } from '../../sdk/src/module.js';
import { moduleAgentTools } from '../../sdk/src/module.js';
import type { Tenancy } from '../tenancy/index.js';
import type { ModuleRegistry } from './index.js';
import { compareVersions, satisfies } from './semver.js';
import { readModuleInstallState } from './install-state.js';

/** Reads are shared within a transaction and invalidated synchronously by lifecycle writes. */
export function createWorkspaceModuleAccess(getRegistry: () => ModuleRegistry) {
  async function available<Database>(
    db: Transaction<Database>,
    workspaceId: string,
  ) {
    const rows = await readModuleInstallState(db, workspaceId);
    const registry = getRegistry();
    const accepted = new Map<string, boolean>();
    const active = (module: ModuleManifest): boolean => {
      if (module.core) return true;
      const previous = accepted.get(module.id);
      if (previous !== undefined) return previous;
      accepted.set(module.id, false);
      const row = rows.find((r) => r.module_id === module.id);
      if (
        !row ||
        row.status !== 'active' ||
        row.version.split('.')[0] !== module.version.split('.')[0] ||
        compareVersions(module.version, row.version) < 0
      )
        return false;
      const dependencies = [
        ...Object.entries(row.depends_on),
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
          },
          input: Input,
        ): Promise<Output>;
      },
      input: Input,
    ): Promise<Output> {
      return tenancy.withWorkspace(workspaceId, actor, async (db) => {
        const modules = await available(db, workspaceId);
        // Check object identity too: a caller cannot substitute a handler under a known name.
        if (!modules.some((m) => m.queries.some((q) => q === query)))
          throw new Error('platform.module_unavailable');
        return query.execute({ actor, db, workspaceId }, input);
      });
    },
  };
}
