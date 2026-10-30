import { sql } from 'kysely';
import { z } from 'zod';
import { defineCommand, type CommandContext } from '../../sdk/src/command.js';
import { validateKitManifest } from '../../sdk/src/kit.js';
import type { ModuleManifest } from '../../sdk/src/module.js';
import { authorizeModuleManagement } from './install.js';
import { mergeConfiguration } from './configuration.js';
import { satisfies } from './semver.js';
import { snapshotModule, type Json } from './snapshot.js';

const modulePlan = z.object({
  moduleId: z.string(),
  version: z.string(),
  alwaysAvailable: z.boolean(),
  changed: z.boolean(),
  config: z.record(z.string(), z.json()),
});
const payload = z.object({ kitId: z.string(), version: z.string() });
export const kitLifecycleEvents = [
  {
    type: 'platform.kit_installed',
    version: 1,
    aggregateType: 'kit_install',
    payload,
  },
];

/** Kit data remains in its immutable snapshot; this command only installs its reference. */
export function createKitCommands(
  getRegistry: () => {
    get(id: string): ModuleManifest | undefined;
    list(): ModuleManifest[];
  },
) {
  return [
    defineCommand({
      name: 'platform.install_kit',
      input: z
        .object({
          kitId: z.string().min(1),
          version: z.string().min(1),
          executeSeed: z.boolean().optional(),
        })
        .strict(),
      output: z.object({
        kitId: z.string(),
        version: z.string(),
        changed: z.boolean(),
        modules: z.array(modulePlan),
        configuration: z.array(
          z.object({
            moduleId: z.string(),
            before: z.record(z.string(), z.json()),
            after: z.record(z.string(), z.json()),
          }),
        ),
        staffGrants: z.array(z.string()),
        presets: z.object({
          executed: z.literal(false),
          seedExecution: z.literal('unsupported'),
          metadata: z.record(z.string(), z.json()),
        }),
      }),
      permission: 'platform.manage_modules',
      sources: ['admin', 'agent'],
      visibility: 'public',
      risk: 'write',
      agent: 'propose',
      audit: { input: ['kitId', 'version', 'executeSeed'] },
      emits: ['platform.kit_installed'],
      inverse: {
        kind: 'none',
        reason:
          'C02 does not support removing/switching kits or undoing kit configuration and permissions.',
      },
      async handler(ctx: CommandContext<unknown>, input) {
        await authorizeModuleManagement(ctx);
        if (input.executeSeed) ctx.reject('platform.kit_seed_unsupported');
        const current = (
          await sql<{
            id: string;
            kit_id: string;
            version: string;
          }>`select id,kit_id,version from platform.kit_install where workspace_id=${ctx.workspaceId}`.execute(
            ctx.db,
          )
        ).rows[0];
        if (
          current &&
          (current.kit_id !== input.kitId || current.version !== input.version)
        )
          ctx.reject('platform.kit_change_unsupported');
        const snapshot = (
          await sql<{
            manifest: Record<string, Json>;
          }>`select manifest from platform.kit_version where id=${input.kitId} and version=${input.version}`.execute(
            ctx.db,
          )
        ).rows[0];
        if (!snapshot) ctx.reject('platform.kit_version_unavailable');
        const registry = getRegistry();
        // Revalidate public references and current grant policies, never execute preset code.
        let kit;
        try {
          kit = validateKitManifest(
            snapshot.manifest,
            registry.list().map((module) => ({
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
        } catch {
          ctx.reject('platform.kit_manifest_invalid');
        }
        const metadata: Record<string, Json> = {};
        for (const key of [
          'automations',
          'storefront',
          'onboarding',
          'agent',
          'seed',
        ] as const)
          if (kit[key] !== undefined) metadata[key] = z.json().parse(kit[key]);
        const result = {
          kitId: kit.id,
          version: kit.version,
          changed: !current,
          modules: [] as z.infer<typeof modulePlan>[],
          configuration: [] as {
            moduleId: string;
            before: Record<string, Json>;
            after: Record<string, Json>;
          }[],
          staffGrants: [...new Set(kit.roles?.staff ?? [])].sort(),
          presets: {
            executed: false as const,
            seedExecution: 'unsupported' as const,
            metadata,
          },
        };
        const lifecycle = registry.get('platform');
        ctx.recordPrecondition?.({
          kit: snapshot.manifest,
          current: current ?? null,
          contract: lifecycle ? snapshotModule(lifecycle).contractHash : null,
        });
        // A repeated installation does not reactivate modules the owner has disabled.
        if (current) return result;
        const rows = (
          await sql<{
            module_id: string;
            version: string;
            status: string;
          }>`select module_id,version,status from platform.module_install where workspace_id=${ctx.workspaceId} order by module_id`.execute(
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
        ctx.recordPrecondition?.({ installs: rows, overlays });
        const versions = new Map<string, string>();
        for (const [moduleId, range] of Object.entries(kit.modules).sort(
          ([a], [b]) => a.localeCompare(b),
        )) {
          const code = registry.get(moduleId);
          const version =
            rows.find((row) => row.module_id === moduleId)?.version ??
            code?.version;
          if (
            !code ||
            !version ||
            !satisfies(version, range) ||
            !satisfies(code.version, range)
          )
            ctx.reject('platform.kit_module_incompatible');
          versions.set(moduleId, version);
        }
        for (const [moduleId, version] of versions) {
          const installed = z.object({ modules: z.array(modulePlan) }).parse(
            await ctx.execute({
              name: 'platform.install_module',
              input: { moduleId, version },
            }),
          );
          for (const plan of installed.modules) {
            if (
              result.modules.some((module) => module.moduleId === plan.moduleId)
            )
              continue;
            result.modules.push(plan);
            const recorded = plan.alwaysAvailable
              ? (registry.get(plan.moduleId)?.configDefaults ?? {})
              : ((
                  await sql<{
                    manifest: Record<string, Json>;
                  }>`select manifest from platform.module_version where id=${plan.moduleId} and version=${plan.version}`.execute(
                    ctx.db,
                  )
                ).rows[0]?.manifest.configDefaults ?? {});
            const after = mergeConfiguration(
              z.record(z.string(), z.json()).parse(recorded),
              kit.config?.[plan.moduleId] ?? {},
              overlays.find((row) => row.module_id === plan.moduleId)?.config ??
                {},
            );
            if (kit.config?.[plan.moduleId])
              result.configuration.push({
                moduleId: plan.moduleId,
                before: plan.config,
                after,
              });
          }
        }
        const id = ctx.newId();
        await sql`insert into platform.kit_install(workspace_id,id,kit_id,version) values (${ctx.workspaceId},${id},${kit.id},${kit.version})`.execute(
          ctx.db,
        );
        ctx.emit(
          'platform.kit_installed',
          { kitId: kit.id, version: kit.version },
          { type: 'kit_install', id },
        );
        return result;
      },
    }),
  ];
}
