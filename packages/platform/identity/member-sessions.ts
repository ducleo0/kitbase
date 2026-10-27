import { sql } from 'kysely';
import type { Tenancy } from '../tenancy/index.js';
import type { UserActor } from '../command/index.js';

// Called only after the command transaction commits. Repeat on idempotent
// replay so a failed post-commit cleanup can be retried safely.
export function createMemberSessionRevocation(
  tenancy: Pick<Tenancy<unknown>, 'withSystem' | 'withWorkspace'>,
) {
  return async (workspaceId: string, runId: string, actor: UserActor) => {
    const events = await tenancy.withWorkspace(workspaceId, actor, (db) =>
      sql<{
        accountId: string;
      }>`select payload->>'accountId' as "accountId" from platform.outbox_event
        where workspace_id=${workspaceId} and command_run_id=${runId} and type='identity.member_removed'`.execute(
        db,
      ),
    );
    if (!events.rows.length) return;
    await tenancy.withSystem('auth.session', async (db) => {
      for (const event of events.rows) {
        await sql`delete from auth.session s where s."userId"=${event.accountId}::uuid
          and not exists (select 1 from identity.member m where m.account_id=s."userId" and m.status='active')`.execute(
          db,
        );
      }
    });
  };
}
