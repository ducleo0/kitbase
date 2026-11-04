import { sql, type Transaction } from 'kysely';

type InstallState = {
  module_id: string;
  version: string;
  status: string;
  depends_on: Record<string, string>;
};

// Transaction objects are never reused by tenancy. Weak keys also release aborted attempts.
const installStates = new WeakMap<
  object,
  Map<string, Promise<InstallState[]>>
>();

export function invalidateModuleInstallState(db: object, workspaceId: string) {
  installStates.get(db)?.delete(workspaceId);
}

export async function readModuleInstallState<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  readOnly = false,
) {
  let workspaceStates = installStates.get(db);
  if (!workspaceStates) {
    workspaceStates = new Map();
    installStates.set(db, workspaceStates);
  }
  let state = workspaceStates.get(workspaceId);
  if (!state) {
    state = (async () => {
      // Same lock as lifecycle handlers. Row locks force a retry for a stale serializable undo.
      if (!readOnly)
        await sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId},0))`.execute(
          db,
        );
      return (
        await sql<InstallState>`select i.module_id,i.version,i.status,v.manifest->'dependsOn' as depends_on from platform.module_install i join platform.module_version v on v.id=i.module_id and v.version=i.version where i.workspace_id=${workspaceId}${readOnly ? sql`` : sql` for update of i`}`.execute(
          db,
        )
      ).rows;
    })();
    workspaceStates.set(workspaceId, state);
  }
  return state;
}
