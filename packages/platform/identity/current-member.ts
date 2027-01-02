import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { defineQuery } from '../../sdk/src/query.js';
import type { CommandActor } from '../../sdk/src/command.js';

// K01-S07: who the signed-in user is in this workspace, for document defaults.
export const currentMember = defineQuery({
  name: 'identity.current_member',
  permission: 'identity.view_members',
  input: z.strictObject({}),
  output: z.strictObject({ id: z.uuid().nullable() }),
  async handler(ctx: {
    actor: CommandActor;
    db: Transaction<unknown>;
    workspaceId: string;
  }) {
    if (ctx.actor.kind !== 'user') return { id: null };
    const result = await sql<{ id: string }>`
      select id from identity.member
      where workspace_id=${ctx.workspaceId} and account_id=${ctx.actor.accountId} and status='active'
    `.execute(ctx.db);
    return { id: result.rows[0]?.id ?? null };
  },
});
