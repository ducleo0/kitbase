import { sql, type Transaction } from 'kysely';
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

/**
 * Effective configuration per installed module of one workspace: snapshot
 * defaults, then kit, then workspace overlay (ADR-005/016). Runs inside the
 * caller's workspace transaction; `core` supplies code defaults for core modules.
 */
export async function readModuleConfigs<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  core: readonly {
    id: string;
    configDefaults?: Record<string, Json> | undefined;
  }[] = [],
): Promise<Map<string, Record<string, Json>>> {
  const installed = await sql<{
    module_id: string;
    defaults: Json;
    overlay: Json;
  }>`select i.module_id, v.manifest->'configDefaults' as defaults, o.config as overlay
    from platform.module_install i
    join platform.module_version v on v.id=i.module_id and v.version=i.version
    left join platform.workspace_overlay o on o.workspace_id=i.workspace_id and o.module_id=i.module_id
    where i.workspace_id=${workspaceId}`.execute(db);
  const kit = await sql<{
    config: Json;
  }>`select v.manifest->'config' as config from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version where i.workspace_id=${workspaceId}`.execute(
    db,
  );
  const kitConfig = kit.rows[0]?.config;
  const kits = kitConfig && object(kitConfig) ? kitConfig : {};
  const result = new Map<string, Record<string, Json>>();
  for (const module of core)
    result.set(module.id, structuredClone(module.configDefaults ?? {}));
  for (const row of installed.rows) {
    const fromKit = kits[row.module_id];
    result.set(
      row.module_id,
      mergeConfiguration(
        row.defaults && object(row.defaults) ? row.defaults : {},
        fromKit && object(fromKit) ? fromKit : {},
        row.overlay && object(row.overlay) ? row.overlay : {},
      ),
    );
  }
  return result;
}
