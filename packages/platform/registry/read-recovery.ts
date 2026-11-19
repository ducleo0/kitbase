import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import {
  moduleVersionRangeSchema,
  moduleVersionSchema,
  type ModuleManifest,
} from '../../sdk/src/module.js';
import type { CommandActor, UserActor } from '../../sdk/src/command.js';
import { resolvePermissions } from '../identity/permissions.js';
import type { ModuleRegistry } from './index.js';
import { readModuleInstallState } from './install-state.js';
import { compareVersions, satisfies } from './semver.js';

export const installedDependenciesSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]*$/),
  moduleVersionRangeSchema,
);

/** ADR-020: retain every compatibility check; only dependency status may differ. */
export async function recoverableSources<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  registry: ModuleRegistry,
) {
  const rows = await readModuleInstallState(db, workspaceId, true);
  const accepted = new Map<string, boolean>();
  const compatible = (module: ModuleManifest): boolean => {
    if (module.core) return true;
    const previous = accepted.get(module.id);
    if (previous !== undefined) return previous;
    accepted.set(module.id, false);
    const row = rows.find((row) => row.module_id === module.id);
    const dependencies = installedDependenciesSchema.safeParse(row?.depends_on);
    if (
      !row ||
      !['active', 'disabled'].includes(row.status) ||
      !moduleVersionSchema.safeParse(row.version).success ||
      !dependencies.success ||
      row.version.split('.')[0] !== module.version.split('.')[0] ||
      compareVersions(module.version, row.version) < 0
    )
      return false;
    for (const [id, range] of [
      ...Object.entries(dependencies.data),
      ...Object.entries(module.dependsOn),
    ]) {
      const dependency = registry.get(id);
      const installed = rows.find((row) => row.module_id === id);
      if (
        !dependency ||
        (!dependency.core &&
          (!installed ||
            !moduleVersionSchema.safeParse(installed.version).success ||
            !satisfies(installed.version, range))) ||
        !satisfies(dependency.version, range) ||
        !compatible(dependency)
      )
        return false;
    }
    accepted.set(module.id, true);
    return true;
  };
  return registry
    .list()
    .filter(
      (module) =>
        (module.core ||
          rows.some(
            (row) => row.module_id === module.id && row.status === 'active',
          )) &&
        compatible(module),
    );
}

/** Read-only actor derived from current membership and kit; never mutates execution permissions. */
export async function recoveryActor<Database>(
  db: Transaction<Database>,
  workspaceId: string,
  actor: CommandActor,
  modules: readonly ModuleManifest[],
): Promise<UserActor> {
  if (actor.kind !== 'user') throw new Error('workspace.forbidden');
  const member = (
    await sql<{
      role: string;
      status: string;
    }>`select role,status from identity.member where workspace_id=${workspaceId} and account_id=${actor.accountId}`.execute(
      db,
    )
  ).rows[0];
  if (
    !member ||
    member.status !== 'active' ||
    (member.role !== 'owner' && member.role !== 'staff')
  )
    throw new Error('workspace.forbidden');
  const kit = (
    await sql<{
      staff: unknown;
    }>`select v.manifest->'roles'->'staff' as staff from platform.kit_install i join platform.kit_version v on v.id=i.kit_id and v.version=i.version where i.workspace_id=${workspaceId}`.execute(
      db,
    )
  ).rows[0];
  return {
    ...actor,
    role: member.role,
    permissions: resolvePermissions({
      role: member.role,
      declared: modules.flatMap((module) => module.permissions),
      kitStaffGrants: z.array(z.string()).parse(kit?.staff ?? []),
    }),
  };
}
