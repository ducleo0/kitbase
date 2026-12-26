import { sql, type Kysely } from 'kysely';
import type { ManifestSnapshot } from './snapshot.js';
import { compareVersions } from './semver.js';
import { z } from 'zod';

const subscriptionMetadata = z.object({
  id: z.string(),
  ordered: z.boolean(),
  retry: z.enum(['internal', 'external']),
});

/** Queues are provisioned from the same immutable build snapshots as the registry. */
async function provisionSubscriberQueues(
  db: Kysely<unknown>,
  snapshots: readonly ManifestSnapshot[],
): Promise<void> {
  for (const snapshot of snapshots.filter((entry) => entry.kind === 'module')) {
    const subscriptions = z
      .array(subscriptionMetadata)
      .parse(snapshot.manifest.subscriptions ?? []);
    for (const subscriber of subscriptions) {
      const deadLetter = `dlq.${subscriber.id}`;
      await sql`select pgboss.create_queue(${deadLetter}, ${JSON.stringify({ policy: 'standard', retryLimit: 0, expireInSeconds: 120, deleteAfterSeconds: 2_592_000 })}::jsonb)`.execute(
        db,
      );
      const retry =
        subscriber.retry === 'internal'
          ? { retryLimit: 5, retryDelay: 5, retryDelayMax: 600 }
          : { retryLimit: 10, retryDelay: 10, retryDelayMax: 3600 };
      await sql`select pgboss.create_queue(${subscriber.id}, ${JSON.stringify({
        policy: subscriber.ordered ? 'key_strict_fifo' : 'standard',
        ...retry,
        retryBackoff: true,
        expireInSeconds: 120,
        deleteAfterSeconds: 604_800,
        ...(subscriber.ordered ? { retentionSeconds: 2_592_000 } : {}),
        deadLetter,
      })}::jsonb)`.execute(db);
    }
  }
}

export interface Deployment {
  registry: { snapshots(): ManifestSnapshot[] };
  build: string;
  actor: string;
}

/** Only the migration connection invokes this, after SQL migrations commit. */
export async function registerDeployment(
  db: Kysely<unknown>,
  deployment: Deployment,
) {
  if (!deployment.build.trim() || !deployment.actor.trim())
    throw new Error('Deployment requires build and actor');
  const snapshots = deployment.registry.snapshots();
  await db.transaction().execute(async (tx) => {
    for (const snapshot of [...snapshots].sort((a, b) =>
      `${a.kind}/${a.id}`.localeCompare(`${b.kind}/${b.id}`),
    )) {
      const table = `platform.${snapshot.kind}_version`;
      await sql`insert into ${sql.table(table)} (id, version, manifest_hash, contract_hash, manifest, build, registered_by)
        values (${snapshot.id},${snapshot.version},${snapshot.manifestHash},${snapshot.contractHash},${JSON.stringify(snapshot.manifest)}::jsonb,${deployment.build},${deployment.actor})
        on conflict (id,version) do nothing`.execute(tx);
      const result = await sql<{
        manifest_hash: string;
        contract_hash: string;
      }>`select manifest_hash,contract_hash from ${sql.table(table)} where id=${snapshot.id} and version=${snapshot.version}`.execute(
        tx,
      );
      if (
        result.rows[0]?.manifest_hash !== snapshot.manifestHash ||
        result.rows[0].contract_hash !== snapshot.contractHash
      )
        throw new Error(
          `Snapshot conflict: ${snapshot.kind}/${snapshot.id}@${snapshot.version}`,
        );
    }
    await provisionSubscriberQueues(tx, snapshots);
  });
  return {
    build: deployment.build,
    actor: deployment.actor,
    snapshots: snapshots.map(
      ({ kind, id, version, manifestHash, contractHash }) => ({
        kind,
        id,
        version,
        manifestHash,
        contractHash,
      }),
    ),
  };
}

export interface UnsupportedInstalledModule {
  moduleId: string;
  version: string;
  installs: string;
  code?: string;
}

/**
 * ADR-023 §5, §7 step 7: every module version a workspace installed must have
 * code of the same major and not older. Returns the unsupported installs; a
 * database without `platform.module_install` (not migrated yet) has none.
 * Reads counts per (module, version) only, never a workspace.
 */
export async function unsupportedInstalledModules(
  db: Kysely<unknown>,
  snapshots: readonly ManifestSnapshot[],
): Promise<UnsupportedInstalledModule[]> {
  const table = await sql<{
    present: string | null;
  }>`select to_regclass('platform.module_install')::text as present`.execute(
    db,
  );
  if (!table.rows[0]?.present) return [];
  const rows = await sql<{
    module_id: string;
    version: string;
    installs: string;
  }>`select module_id, version, count(*)::text as installs from platform.module_install group by module_id, version order by module_id, version`.execute(
    db,
  );
  return rows.rows.flatMap((row) => {
    const code = snapshots.find(
      (s) => s.kind === 'module' && s.id === row.module_id,
    );
    return !code ||
      code.version.split('.')[0] !== row.version.split('.')[0] ||
      compareVersions(code.version, row.version) < 0
      ? [
          {
            moduleId: row.module_id,
            version: row.version,
            installs: row.installs,
            ...(code ? { code: code.version } : {}),
          },
        ]
      : [];
  });
}

export async function assertInstalledModulesSupported(
  db: Kysely<unknown>,
  snapshots: readonly ManifestSnapshot[],
) {
  for (const row of await unsupportedInstalledModules(db, snapshots))
    throw new Error(
      `Installed module not supported: ${row.moduleId}@${row.version} in ${row.installs} workspace(s), code ${row.code ?? 'missing'}`,
    );
}

/** Startup uses SELECT only and never scans private workspace state. */
export async function assertDeploymentReady(
  db: Kysely<unknown>,
  snapshots: readonly ManifestSnapshot[],
) {
  for (const kind of ['module', 'kit'] as const) {
    const rows = await sql<{
      id: string;
      version: string;
      manifest_hash: string;
      contract_hash: string;
    }>`select id,version,manifest_hash,contract_hash from ${sql.table(`platform.${kind}_version`)}`.execute(
      db,
    );
    for (const expected of snapshots.filter((s) => s.kind === kind)) {
      const row = rows.rows.find(
        (r) => r.id === expected.id && r.version === expected.version,
      );
      if (
        row?.manifest_hash !== expected.manifestHash ||
        row.contract_hash !== expected.contractHash
      )
        throw new Error(
          `Registry not ready: missing or mismatched ${kind}/${expected.id}@${expected.version}`,
        );
    }
    if (kind === 'module')
      for (const row of rows.rows) {
        const current = snapshots.find(
          (s) => s.kind === kind && s.id === row.id,
        );
        if (
          !current ||
          current.version.split('.')[0] !== row.version.split('.')[0]
        )
          throw new Error(
            `Registry not ready: missing compatible code ${row.id}@${row.version}`,
          );
      }
  }
}
