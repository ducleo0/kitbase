import { sql } from 'kysely';
import type { UserActor } from '../../sdk/src/command.js';
import { applicationsSchema } from '../../sdk/src/applications.js';
import { kitManifestSchema } from '../../sdk/src/kit.js';
import type { Tenancy } from '../tenancy/index.js';
import type { ModuleRegistry } from './index.js';

/** Member-facing projection; read installed snapshots and live status together. */
export function createApplicationsReader(
  tenancy: Tenancy<unknown>,
  registry: ModuleRegistry,
  labelAliases: Readonly<Record<string, string>> = {},
) {
  return (workspaceId: string, actor: UserActor) =>
    tenancy.withWorkspace(
      workspaceId,
      actor,
      async (db) => {
        const member =
          await sql`select 1 from identity.member where workspace_id=${workspaceId} and account_id=${actor.accountId} and status='active'`.execute(
            db,
          );
        if (!member.rows.length) throw new Error('workspace.forbidden');
        const installed = (
          await sql<{ manifest: unknown; installed_at: Date | null }>`
        select v.manifest, (select min(r.started_at) from platform.audit_change a
          join platform.command_run r on r.workspace_id=a.workspace_id and r.id=a.command_run_id
          where a.workspace_id=i.workspace_id and a.row_id=i.id and a.table_name='platform.kit_install' and a.op='insert') as installed_at
        from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version
        where i.workspace_id=${workspaceId}`.execute(db)
        ).rows[0];
        const modules = (
          await sql<{
            module_id: string;
            status: 'active' | 'disabled';
            manifest: {
              labelKey: string;
              permissions: { key: string; labelKey?: string }[];
            };
          }>`
        select i.module_id,i.status,v.manifest from platform.module_install i
        join platform.module_version v on v.id=i.module_id and v.version=i.version
        where i.workspace_id=${workspaceId}`.execute(db)
        ).rows;
        const kits = installed
          ? [kitManifestSchema.parse(installed.manifest)]
          : registry
              .snapshots()
              .filter((s) => s.kind === 'kit')
              .map((s) => kitManifestSchema.parse(s.manifest));
        return applicationsSchema.parse({
          kits: kits.map((kit) => ({
            id: kit.id,
            version: kit.version,
            labelKey: `kits.${kit.id}.name`,
            summaryKey: `kits.${kit.id}.summary`,
            installed: !!installed,
            installedAt: installed?.installed_at?.toISOString() ?? null,
            modules: Object.keys(kit.modules)
              .sort()
              .map((id) => {
                const row = modules.find((m) => m.module_id === id);
                const manifest = row?.manifest ?? registry.get(id);
                if (!manifest)
                  throw new Error('platform.module_version_unavailable');
                return {
                  id,
                  labelKey:
                    labelAliases[manifest.labelKey] ?? manifest.labelKey,
                  summaryKey: `${id}.module.summary`,
                  status: row?.status ?? 'not_installed',
                  staffPermissionKeys: manifest.permissions
                    .filter((p) => kit.roles?.staff.includes(p.key))
                    .map((p) => p.labelKey)
                    .filter((key): key is string => !!key)
                    .map((key) => labelAliases[key] ?? key),
                };
              }),
          })),
        });
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
}
