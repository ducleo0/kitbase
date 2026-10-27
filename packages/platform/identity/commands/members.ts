import { sql } from 'kysely';
import { z } from 'zod';
import { defineCommand, type CommandContext } from '../../command/index.js';

const role = z.enum(['owner', 'staff']);
const memberId = z.object({ memberId: z.uuid() }).strict();
const base = {
  permission: 'identity.manage_members',
  sources: ['admin', 'undo'] as ['admin', 'undo'],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'forbidden' as const,
  audit: { input: ['memberId', 'role'], output: ['accountId'] },
};
async function lockMember(ctx: CommandContext<unknown>, id: string) {
  await ctx.lock({ type: 'workspace', id: ctx.workspaceId });
  // Recheck under the lock: an actor resolved before a concurrent demotion
  // must not retain their former owner capability.
  if (ctx.actor.kind !== 'user') ctx.reject('workspace.forbidden');
  const actor =
    await sql`select id from identity.member where workspace_id=${ctx.workspaceId}
    and account_id=${ctx.actor.accountId} and role='owner' and status='active'`.execute(
      ctx.db,
    );
  if (!actor.rows.length) ctx.reject('workspace.forbidden');
  const rows = await sql<{
    account_id: string;
    role: 'owner' | 'staff';
  }>`select account_id,role from identity.member
    where workspace_id=${ctx.workspaceId} and id=${id} and status='active' for update`.execute(
    ctx.db,
  );
  const member = rows.rows[0];
  if (!member) ctx.reject('workspace.not_found');
  return member;
}
async function keepOwner(ctx: CommandContext<unknown>, currentRole: string) {
  if (currentRole !== 'owner') return;
  const owners = await sql<{
    count: string;
  }>`select count(*) from identity.member
    where workspace_id=${ctx.workspaceId} and role='owner' and status='active'`.execute(
    ctx.db,
  );
  if (Number(owners.rows[0]?.count) <= 1)
    ctx.reject('members.error_last_owner');
}
export const changeMemberRole = defineCommand({
  ...base,
  name: 'identity.change_member_role',
  input: memberId.extend({ role, expectedRole: role.optional() }),
  output: z.object({ accountId: z.uuid() }).strict(),
  emits: ['identity.member_role_changed'],
  inverse: {
    kind: 'command',
    build: ({ input, changes }) => {
      const change = changes.find(
        (item) =>
          item.table === 'identity.member' && item.rowId === input.memberId,
      );
      return [
        {
          name: 'identity.change_member_role',
          input: {
            memberId: input.memberId,
            role: role.parse(change?.before?.role),
            expectedRole: role.parse(change?.after?.role),
          },
        },
      ];
    },
  },
  async handler(ctx: CommandContext<unknown>, value) {
    const member = await lockMember(ctx, value.memberId);
    if (value.expectedRole !== undefined && member.role !== value.expectedRole)
      ctx.reject('command.undo_conflict');
    if (value.role === 'staff') await keepOwner(ctx, member.role);
    await sql`update identity.member set role=${value.role},updated_at=${ctx.now()}
      where workspace_id=${ctx.workspaceId} and id=${value.memberId}`.execute(
      ctx.db,
    );
    ctx.emit(
      'identity.member_role_changed',
      {
        memberId: value.memberId,
        accountId: member.account_id,
        role: value.role,
      },
      { type: 'member', id: value.memberId },
    );
    return { accountId: member.account_id };
  },
});
export const removeMember = defineCommand({
  ...base,
  sources: ['admin'],
  name: 'identity.remove_member',
  input: memberId,
  output: z.object({ accountId: z.uuid() }).strict(),
  destructive: true,
  emits: ['identity.member_removed'],
  inverse: { kind: 'none', reason: 'identity.inverse.invite_again' },
  async handler(ctx: CommandContext<unknown>, value) {
    const member = await lockMember(ctx, value.memberId);
    await keepOwner(ctx, member.role);
    await sql`update identity.member set status='removed',removed_at=${ctx.now()},updated_at=${ctx.now()}
      where workspace_id=${ctx.workspaceId} and id=${value.memberId}`.execute(
      ctx.db,
    );
    ctx.emit(
      'identity.member_removed',
      { memberId: value.memberId, accountId: member.account_id },
      { type: 'member', id: value.memberId },
    );
    return { accountId: member.account_id };
  },
});
export const memberCommands = [changeMemberRole, removeMember];
export const memberEvents = [
  {
    type: 'identity.member_role_changed',
    version: 1,
    aggregateType: 'member',
    payload: memberId.extend({ accountId: z.uuid(), role }),
  },
  {
    type: 'identity.member_removed',
    version: 1,
    aggregateType: 'member',
    payload: memberId.extend({ accountId: z.uuid() }),
  },
];
