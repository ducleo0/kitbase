import { sql, type Kysely } from 'kysely';
import type { ManifestSnapshot } from './snapshot.js';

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
