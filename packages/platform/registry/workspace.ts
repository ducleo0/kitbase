import { sql } from 'kysely';
import { z } from 'zod';
import { defineQuery } from '../../sdk/src/query.js';
import type { CommandActor } from '../../sdk/src/command.js';
import type { Tenancy } from '../tenancy/index.js';
import type { ModuleRegistry } from './index.js';
import { compareVersions, satisfies } from './semver.js';
import type { Json } from './snapshot.js';

const object = (v: Json): v is Record<string, Json> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export function mergeConfiguration(
  ...layers: Record<string, Json>[]
): Record<string, Json> {
  const result: Record<string, Json> = Object.create(null) as Record<
    string,
    Json
  >;
  for (const layer of layers)
    for (const [key, value] of Object.entries(layer)) {
      const previous = result[key];
      result[key] =
        previous !== undefined && object(previous) && object(value)
          ? mergeConfiguration(previous, value)
          : structuredClone(value);
    }
  return result;
}

export function createWorkspaceRegistryQuery(registry: ModuleRegistry) {
  return defineQuery({
    name: 'platform.get_workspace_registry',
    permission: 'identity.view_workspace',
    input: z.object({ workspaceId: z.uuid() }),
    output: z.object({
      modules: z.array(
        z.object({
          id: z.string(),
          installedVersion: z.string(),
          codeVersion: z.string().nullable(),
          manifestHash: z.string(),
          contractHash: z.string(),
          status: z.enum(['active', 'disabled']),
          unavailableReason: z.string().nullable(),
          config: z.record(z.string(), z.json()),
        }),
      ),
      kit: z.json().nullable(),
    }),
    async handler(
      { actor, tenancy }: { actor: CommandActor; tenancy: Tenancy<unknown> },
      { workspaceId },
    ) {
      if (actor.kind !== 'user') throw new Error('workspace.forbidden');
      return tenancy.withWorkspace(
        workspaceId,
        actor,
        async (db) => {
          const member =
            await sql`select 1 from identity.member where workspace_id=${workspaceId} and account_id=${actor.accountId} and status='active'`.execute(
              db,
            );
          if (!member.rows.length) throw new Error('workspace.forbidden');
          const installed = await sql<{
            module_id: string;
            version: string;
            status: 'active' | 'disabled';
            manifest_hash: string;
            contract_hash: string;
            manifest: Record<string, Json>;
          }>`
          select i.module_id,i.version,i.status,v.manifest_hash,v.contract_hash,v.manifest from platform.module_install i
          join platform.module_version v on v.id=i.module_id and v.version=i.version where i.workspace_id=${workspaceId}`.execute(
            db,
          );
          const kitRows = await sql<{
            manifest: Record<string, Json>;
          }>`select v.manifest from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version where i.workspace_id=${workspaceId}`.execute(
            db,
          );
          const overlays = await sql<{
            module_id: string;
            config: Record<string, Json>;
          }>`select module_id,config from platform.workspace_overlay where workspace_id=${workspaceId}`.execute(
            db,
          );
          const kit = kitRows.rows[0]?.manifest ?? null;
          const configs = kit?.config && object(kit.config) ? kit.config : {};
          const modules = installed.rows.map((row) => {
            const code = registry.get(row.module_id);
            const recordedDependencies = row.manifest.dependsOn;
            const dependencies =
              recordedDependencies && object(recordedDependencies)
                ? Object.entries(recordedDependencies).filter(
                    (entry): entry is [string, string] =>
                      typeof entry[1] === 'string',
                  )
                : [];
            const unavailableReason = !code
              ? 'code_missing'
              : code.version.split('.')[0] !== row.version.split('.')[0]
                ? 'major_mismatch'
                : compareVersions(code.version, row.version) < 0
                  ? 'code_older_than_installed'
                  : [...dependencies, ...Object.entries(code.dependsOn)].some(
                        ([id, range]) => {
                          const dependency = registry.get(id);
                          return (
                            !dependency || !satisfies(dependency.version, range)
                          );
                        },
                      )
                    ? 'dependency_mismatch'
                    : null;
            const defaults = row.manifest.configDefaults;
            const kitConfig = configs[row.module_id];
            return {
              id: row.module_id,
              installedVersion: row.version,
              codeVersion: code?.version ?? null,
              manifestHash: row.manifest_hash,
              contractHash: row.contract_hash,
              status: row.status,
              unavailableReason,
              config: mergeConfiguration(
                defaults && object(defaults) ? defaults : {},
                kitConfig && object(kitConfig) ? kitConfig : {},
                overlays.rows.find((o) => o.module_id === row.module_id)
                  ?.config ?? {},
              ),
            };
          });
          for (const core of registry.list().filter((m) => m.core)) {
            const snapshot = registry
              .snapshots()
              .find((s) => s.kind === 'module' && s.id === core.id);
            if (!snapshot) throw new Error(`Missing core snapshot: ${core.id}`);
            modules.push({
              id: core.id,
              installedVersion: core.version,
              codeVersion: core.version,
              manifestHash: snapshot.manifestHash,
              contractHash: snapshot.contractHash,
              status: 'active',
              unavailableReason: null,
              config: core.configDefaults ?? {},
            });
          }
          return { modules, kit };
        },
        { isolationLevel: 'repeatable read' },
      );
    },
  });
}
