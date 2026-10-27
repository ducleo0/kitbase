import { sql } from 'kysely';
import { z } from 'zod';
import { acceptInvitation } from './accept-invitation.js';
import { memberCommands, memberEvents } from './members.js';
import { defineCommand, type CommandContext } from '../../command/index.js';
import {
  invitationCommands,
  invitationEvents,
  invitationAggregates,
} from './invitations.js';
import {
  normalizeWorkspaceName,
  workspaceNameError,
} from '../workspace-name.js';
export const workspaceNameSchema = z
  .string()
  .transform(normalizeWorkspaceName)
  .superRefine((value, context) => {
    const error = workspaceNameError(value);
    if (error) context.addIssue({ code: 'custom', message: error });
  });
const input = z.object({ name: workspaceNameSchema }).strict();
export const createWorkspace = defineCommand({
  name: 'identity.create_workspace',
  input,
  output: z.object({ workspaceId: z.uuid() }).strict(),
  permission: 'account',
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  audit: { input: ['name'], output: ['workspaceId'] },
  emits: ['identity.workspace_created', 'identity.member_joined'],
  inverse: { kind: 'none', reason: 'identity.inverse.workspace_created' },
  async handler(ctx: CommandContext<unknown>, value) {
    if (ctx.actor.kind !== 'account') ctx.reject('workspace.forbidden');
    const { accountId, email } = ctx.actor;
    const workspaceId = ctx.workspaceId;
    await sql`insert into identity.workspace (id,name,created_by,created_at,updated_at)
      values (${workspaceId},${value.name},${accountId},${ctx.now()},${ctx.now()})`.execute(
      ctx.db,
    );
    const memberId = ctx.newId();
    await sql`insert into identity.member (workspace_id,id,account_id,email,role,joined_at)
      values (${workspaceId},${memberId},${accountId},${email},'owner',${ctx.now()})`.execute(
      ctx.db,
    );
    ctx.emit(
      'identity.workspace_created',
      { workspaceId, createdBy: accountId },
      { type: 'workspace', id: workspaceId },
    );
    ctx.emit(
      'identity.member_joined',
      { memberId, accountId, role: 'owner' },
      { type: 'member', id: memberId },
    );
    return { workspaceId };
  },
});
export const renameWorkspace = defineCommand({
  name: 'identity.rename_workspace',
  input: input.extend({ expectedName: z.string().optional() }),
  output: z.object({}).strict(),
  permission: 'identity.manage_workspace',
  sources: ['admin', 'undo'],
  visibility: 'public',
  risk: 'write',
  agent: 'forbidden',
  audit: { input: ['name'] },
  emits: ['identity.workspace_renamed'],
  inverse: {
    kind: 'command',
    build: ({ changes }) => {
      const previous = changes.find(
        (change) => change.table === 'identity.workspace',
      )?.before?.name;
      if (typeof previous !== 'string')
        throw new Error('Missing workspace name history');
      return [
        {
          name: 'identity.rename_workspace',
          input: {
            name: previous,
            expectedName: changes.find(
              (change) => change.table === 'identity.workspace',
            )?.after?.name,
          },
        },
      ];
    },
  },
  async handler(ctx: CommandContext<unknown>, value) {
    await ctx.lock({ type: 'workspace', id: ctx.workspaceId });
    if (value.expectedName !== undefined) {
      const current = await sql<{
        name: string;
      }>`select name from identity.workspace where id=${ctx.workspaceId}`.execute(
        ctx.db,
      );
      if (current.rows[0]?.name !== value.expectedName)
        ctx.reject('command.undo_conflict');
    }
    const result = await sql<{
      id: string;
    }>`update identity.workspace set name=${value.name}, updated_at=${ctx.now()}
      where id=${ctx.workspaceId} returning id`.execute(ctx.db);
    if (!result.rows.length) ctx.reject('workspace.not_found');
    ctx.emit(
      'identity.workspace_renamed',
      { workspaceId: ctx.workspaceId },
      { type: 'workspace', id: ctx.workspaceId },
    );
    return {};
  },
});
export const workspaceCommands = [
  createWorkspace,
  renameWorkspace,
  ...invitationCommands,
  acceptInvitation,
  ...memberCommands,
];
export const workspaceEvents = [
  ...memberEvents,
  ...invitationEvents,
  {
    type: 'identity.workspace_created',
    version: 1,
    aggregateType: 'workspace',
    payload: z.object({ workspaceId: z.uuid(), createdBy: z.uuid() }).strict(),
  },
  {
    type: 'identity.workspace_renamed',
    version: 1,
    aggregateType: 'workspace',
    payload: z.object({ workspaceId: z.uuid() }).strict(),
  },
  {
    type: 'identity.member_joined',
    version: 1,
    aggregateType: 'member',
    payload: z
      .object({
        memberId: z.uuid(),
        accountId: z.uuid(),
        role: z.enum(['owner', 'staff']),
        invitationId: z.uuid().optional(),
      })
      .strict(),
  },
];
export const workspaceAggregates = [
  ...invitationAggregates,
  { type: 'workspace', table: 'identity.workspace' },
  { type: 'member', table: 'identity.member' },
];
