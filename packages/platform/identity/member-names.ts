import { sql, type Transaction } from 'kysely';

// Same convention as the members list (C01-S04): the part of the email before
// "@". Only the display name leaves this function; the email never does.
export const memberDisplayName = (email: string) =>
  email.split('@')[0] ?? email;

// Runs inside a workspace transaction, so RLS and the workspace filter keep the
// lookup to people who belong to this workspace (removed members included, so
// older journal entries still say who acted).
export async function memberDisplayNames<Database>(
  tx: Transaction<Database>,
  workspaceId: string,
  accountIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!accountIds.length) return new Map();
  const { rows } = await sql<{
    account_id: string;
    email: string;
  }>`select account_id,email from identity.member
    where workspace_id=${workspaceId} and account_id in (${sql.join(accountIds)})`.execute(
    tx,
  );
  return new Map(
    rows.map((row) => [row.account_id, memberDisplayName(row.email)]),
  );
}
