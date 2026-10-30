import { sql } from 'kysely';
import { z } from 'zod';
import { defineCommand, type CommandContext } from '../../sdk/src/command.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { snapshotModule, type Json } from './snapshot.js';
import { compareVersions, satisfies } from './semver.js';
import { mergeConfiguration } from './configuration.js';
import { invalidateModuleInstallState } from './install-state.js';

const installed = z.object({
  id: z.uuid(),
  moduleId: z.string(),
  version: z.string(),
});
const modulePlan = z.object({
  moduleId: z.string(),
  version: z.string(),
  alwaysAvailable: z.boolean(),
  changed: z.boolean(),
  config: z.record(z.string(), z.json()),
});
const output = z.object({
  modules: z.array(modulePlan),
  changed: z.array(installed),
});
type InstallRow = {
  id: string;
  module_id: string;
  version: string;
  status: string;
};
type SnapshotRow = { manifest: Record<string, Json>; contract_hash: string };
const payload = z.object({ moduleId: z.string(), version: z.string() });
export const moduleLifecycleEvents = [
  {
    type: 'platform.module_installed',
    version: 1,
    aggregateType: 'module_install',
    payload,
  },
  {
    type: 'platform.module_uninstalled',
    version: 1,
    aggregateType: 'module_install',
    payload,
  },
];

export async function authorizeModuleManagement(ctx: CommandContext<unknown>) {
  if (
    ctx.actor.kind !== 'user' ||
    !ctx.actor.permissions.has('platform.manage_modules')
  )
    ctx.reject('workspace.forbidden');
  await sql`select pg_advisory_xact_lock(hashtextextended(${ctx.workspaceId},0))`.execute(
    ctx.db,
  );
  const member =
    await sql`select 1 from identity.member where workspace_id=${ctx.workspaceId} and account_id=${ctx.actor.accountId} and status='active'`.execute(
      ctx.db,
    );
  if (!member.rows.length) ctx.reject('workspace.forbidden');
  ctx.recordPrecondition?.({ permissions: [...ctx.actor.permissions].sort() });
}

export function createModuleCommands(
  getRegistry: () => { get(id: string): ModuleManifest | undefined },
) {
  const install = defineCommand({
    name: 'platform.install_module',
    input: z
      .object({ moduleId: z.string().min(1), version: z.string().min(1) })
      .strict(),
    output,
    permission: 'platform.manage_modules',
    sources: ['admin', 'agent', 'undo'],
    visibility: 'public',
    risk: 'write',
    agent: 'propose',
    audit: { input: ['moduleId', 'version', 'activatedModules'] },
    emits: ['platform.module_installed'],
    inverse: {
      kind: 'command',
      build: ({ input }) => {
        // Audit stores scalars; retain only the identifiers activated by this run.
        const modules = z
          .array(installed)
          .parse(
            JSON.parse(
              String((input as Record<string, unknown>).activatedModules),
            ),
          )
          .reverse();
        return modules.length
          ? [{ name: 'platform.undo_install_modules', input: { modules } }]
          : [];
      },
    },
    async handler(ctx: CommandContext<unknown>, input) {
      await authorizeModuleManagement(ctx);
      const registry = getRegistry();
      const target = registry.get(input.moduleId);
      if (!target) ctx.reject('platform.module_not_registered');
      const rows = (
        await sql<InstallRow>`select id,module_id,version,status from platform.module_install where workspace_id=${ctx.workspaceId} order by module_id`.execute(
          ctx.db,
        )
      ).rows;
      const overlays = (
        await sql<{
          module_id: string;
          config: Record<string, Json>;
        }>`select module_id,config from platform.workspace_overlay where workspace_id=${ctx.workspaceId} order by module_id`.execute(
          ctx.db,
        )
      ).rows;
      const kit = (
        await sql<{
          manifest: Record<string, Json>;
        }>`select v.manifest from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version where i.workspace_id=${ctx.workspaceId}`.execute(
          ctx.db,
        )
      ).rows[0]?.manifest;
      const lifecycle = registry.get('platform');
      ctx.recordPrecondition?.({
        installs: rows,
        overlays,
        kit: kit ?? null,
        contract: lifecycle ? snapshotModule(lifecycle).contractHash : null,
      });
      const planned = new Map<
        string,
        { version: string; snapshot: SnapshotRow; core: boolean }
      >();
      const visiting = new Set<string>();
      const visit = async (
        moduleId: string,
        version: string,
      ): Promise<void> => {
        if (visiting.has(moduleId))
          ctx.reject('platform.module_dependency_cycle');
        const previous = planned.get(moduleId);
        if (previous) {
          if (previous.version !== version)
            ctx.reject('platform.module_dependency_incompatible');
          return;
        }
        const code = registry.get(moduleId);
        if (!code) ctx.reject('platform.module_not_registered');
        const row = rows.find((r) => r.module_id === moduleId);
        // Core is release-owned: no per-workspace version selection or writes.
        if (code.core) {
          planned.set(moduleId, {
            version: code.version,
            snapshot: {
              manifest: snapshotModule(code).manifest,
              contract_hash: snapshotModule(code).contractHash,
            },
            core: true,
          });
          return;
        }
        if (row && row.version !== version)
          ctx.reject('platform.module_upgrade_unsupported');
        if (
          code.version.split('.')[0] !== version.split('.')[0] ||
          compareVersions(code.version, version) < 0
        )
          ctx.reject('platform.module_version_unavailable');
        const snapshot = (
          await sql<SnapshotRow>`select manifest,contract_hash from platform.module_version where id=${moduleId} and version=${version}`.execute(
            ctx.db,
          )
        ).rows[0];
        if (!snapshot) ctx.reject('platform.module_version_unavailable');
        visiting.add(moduleId);
        const dependencies = z
          .record(z.string(), z.string())
          .parse(snapshot.manifest.dependsOn);
        for (const [dependency, range] of Object.entries(dependencies).sort(
          ([a], [b]) => a.localeCompare(b),
        )) {
          const dependencyCode = registry.get(dependency);
          const dependencyVersion =
            rows.find((r) => r.module_id === dependency)?.version ??
            dependencyCode?.version;
          if (
            !dependencyCode ||
            !dependencyVersion ||
            !satisfies(dependencyVersion, range) ||
            !satisfies(dependencyCode.version, range)
          )
            ctx.reject('platform.module_dependency_incompatible');
          await visit(dependency, dependencyVersion);
        }
        visiting.delete(moduleId);
        ctx.recordPrecondition?.({
          moduleId,
          version,
          contract: snapshotModule(code).contractHash,
          major: code.version.split('.')[0],
          snapshot,
        });
        planned.set(moduleId, { version, snapshot, core: false });
      };
      await visit(input.moduleId, input.version);
      const result: z.infer<typeof output> = { modules: [], changed: [] };
      for (const [moduleId, plan] of planned) {
        const row = rows.find((r) => r.module_id === moduleId);
        const defaults = z
          .record(z.string(), z.json())
          .parse(plan.snapshot.manifest.configDefaults ?? {});
        const kitConfig = z
          .record(z.string(), z.json())
          .parse(kit?.config ?? {});
        const config = mergeConfiguration(
          defaults,
          z.record(z.string(), z.json()).parse(kitConfig[moduleId] ?? {}),
          overlays.find((r) => r.module_id === moduleId)?.config ?? {},
        );
        const changed = !plan.core && row?.status !== 'active';
        result.modules.push({
          moduleId,
          version: plan.version,
          alwaysAvailable: plan.core,
          changed,
          config,
        });
        if (!changed) continue;
        const id = row?.id ?? ctx.newId();
        await sql`insert into platform.module_install(workspace_id,id,module_id,version,status) values (${ctx.workspaceId},${id},${moduleId},${plan.version},'active') on conflict(workspace_id,module_id) do update set status='active'`.execute(
          ctx.db,
        );
        invalidateModuleInstallState(ctx.db, ctx.workspaceId);
        result.changed.push({ id, moduleId, version: plan.version });
        ctx.emit(
          'platform.module_installed',
          { moduleId, version: plan.version },
          { type: 'module_install', id },
        );
      }
      ctx.recordAuditInput({
        activatedModules: JSON.stringify(result.changed),
      });
      return result;
    },
  });
  const uninstall = defineCommand({
    name: 'platform.uninstall_module',
    input: z.object({ moduleId: z.string().min(1) }).strict(),
    output: z.object({
      moduleId: z.string(),
      version: z.string().nullable(),
      changed: z.boolean(),
    }),
    permission: 'platform.manage_modules',
    sources: ['admin', 'agent', 'undo'],
    visibility: 'public',
    risk: 'write',
    agent: 'propose',
    audit: { input: ['moduleId', 'version', 'changed'] },
    emits: ['platform.module_uninstalled'],
    inverse: {
      kind: 'command',
      build: ({ input }) => {
        const saved = input as Record<string, unknown>;
        return saved.changed
          ? [
              {
                name: 'platform.install_module',
                input: { moduleId: saved.moduleId, version: saved.version },
              },
            ]
          : [];
      },
    },
    async handler(ctx: CommandContext<unknown>, input) {
      await authorizeModuleManagement(ctx);
      const registry = getRegistry();
      if (!registry.get(input.moduleId))
        ctx.reject('platform.module_not_registered');
      if (registry.get(input.moduleId)?.core)
        ctx.reject('platform.core_module');
      const rows = (
        await sql<
          InstallRow & { depends_on: Record<string, string> }
        >`select i.id,i.module_id,i.version,i.status,v.manifest->'dependsOn' as depends_on from platform.module_install i join platform.module_version v on v.id=i.module_id and v.version=i.version where i.workspace_id=${ctx.workspaceId} order by i.module_id for update of i`.execute(
          ctx.db,
        )
      ).rows;
      const row = rows.find((r) => r.module_id === input.moduleId);
      const blockers = new Set<string>();
      let added = true;
      while (added) {
        added = false;
        for (const candidate of rows.filter(
          (r) => r.status === 'active' && r.module_id !== input.moduleId,
        )) {
          const dependencies = [
            ...Object.keys(candidate.depends_on),
            ...Object.keys(registry.get(candidate.module_id)?.dependsOn ?? {}),
          ];
          if (
            !blockers.has(candidate.module_id) &&
            dependencies.some((id) => id === input.moduleId || blockers.has(id))
          ) {
            blockers.add(candidate.module_id);
            added = true;
          }
        }
      }
      if (row?.status === 'active' && blockers.size)
        ctx.reject('platform.module_has_dependents', [...blockers].sort());
      const lifecycle = registry.get('platform');
      ctx.recordPrecondition?.({
        installs: rows,
        contract: lifecycle ? snapshotModule(lifecycle).contractHash : null,
      });
      const changed = row?.status === 'active';
      if (changed) {
        await sql`update platform.module_install set status='disabled' where workspace_id=${ctx.workspaceId} and id=${row.id}`.execute(
          ctx.db,
        );
        invalidateModuleInstallState(ctx.db, ctx.workspaceId);
        ctx.emit(
          'platform.module_uninstalled',
          { moduleId: row.module_id, version: row.version },
          { type: 'module_install', id: row.id },
        );
      }
      ctx.recordAuditInput({ version: row?.version ?? null, changed });
      return {
        moduleId: input.moduleId,
        version: row?.version ?? null,
        changed,
      };
    },
  });
  const undo = defineCommand({
    name: 'platform.undo_install_modules',
    input: z.object({ modules: z.array(installed).min(1) }).strict(),
    output: z.object({}).strict(),
    permission: 'platform.manage_modules',
    sources: ['undo'],
    visibility: 'internal',
    risk: 'write',
    agent: 'forbidden',
    emits: ['platform.module_uninstalled'],
    inverse: { kind: 'none', reason: 'platform.inverse_already_undo' },
    async handler(ctx: CommandContext<unknown>, input) {
      await authorizeModuleManagement(ctx);
      for (const module of input.modules) {
        if (getRegistry().get(module.moduleId)?.core)
          ctx.reject('platform.core_module');
        const dependents = await sql<{
          module_id: string;
          depends_on: Record<string, string>;
        }>`select i.module_id,v.manifest->'dependsOn' as depends_on from platform.module_install i join platform.module_version v on v.id=i.module_id and v.version=i.version where i.workspace_id=${ctx.workspaceId} and i.status='active'`.execute(
          ctx.db,
        );
        if (dependents.rows.some((r) => module.moduleId in r.depends_on))
          ctx.reject('platform.module_has_dependents');
        const result =
          await sql`update platform.module_install set status='disabled' where workspace_id=${ctx.workspaceId} and id=${module.id} and module_id=${module.moduleId} and version=${module.version} and status='active' returning id`.execute(
            ctx.db,
          );
        if (!result.rows.length) ctx.reject('platform.module_install_conflict');
        invalidateModuleInstallState(ctx.db, ctx.workspaceId);
        ctx.emit(
          'platform.module_uninstalled',
          { moduleId: module.moduleId, version: module.version },
          { type: 'module_install', id: module.id },
        );
      }
      return {};
    },
  });
  return [install, uninstall, undo];
}
