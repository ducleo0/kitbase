import { sql, type Transaction } from 'kysely';
import { z } from 'zod';
import { defineQuery } from '../../sdk/src/query.js';
import type { CommandActor } from '../../sdk/src/command.js';

// ADR-018 §2: resolve identifiers only, including removed members, under RLS.
export const resolveMembers = defineQuery({
  name: 'identity.resolve_members',
  permission: 'identity.view_members',
  input: z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) }),
  output: z.strictObject({
    items: z.array(z.strictObject({ id: z.uuid(), active: z.boolean() })),
  }),
  async handler(
    ctx: { actor: CommandActor; db: Transaction<unknown>; workspaceId: string },
    input,
  ) {
    const result = await sql<{ id: string; active: boolean }>`
      select id, status = 'active' as active from identity.member
      where workspace_id=${ctx.workspaceId} and id in (${sql.join(input.ids)})
      order by id
    `.execute(ctx.db);
    return { items: result.rows };
  },
});
