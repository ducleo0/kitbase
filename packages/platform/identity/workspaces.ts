import { sql } from 'kysely';
import { z } from 'zod';
import { v5 as uuidv5 } from 'uuid';
import type { Tenancy } from '../tenancy/index.js';
import type { CommandActor, UserActor } from '../command/index.js';
import { defineQuery } from '../query/index.js';
import { resolvePermissions } from './permissions.js';
import { listMembers } from './invitations.js';
export { listMembers } from './invitations.js';
export {
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
} from './commands/workspaces.js';
export { corePermissions, resolvePermissions } from './permissions.js';
const roleSchema = z.enum(['owner', 'staff']);
export const workspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: roleSchema,
});
export const overviewSchema = z.object({
  // C05-309: the signed-in account only; older mocked responses may omit it.
  accountId: z.uuid().optional(),
  email: z.email(),
  workspaces: z.array(workspaceSummarySchema),
  lastWorkspaceId: z.uuid().nullable(),
});
export type AccountOverview = z.infer<typeof overviewSchema>;
export const workspaceContextSchema = z.object({
  workspace: z.object({ id: z.uuid(), name: z.string() }),
  role: roleSchema,
  permissions: z.array(z.string()),
});
export type WorkspaceContext = z.infer<typeof workspaceContextSchema>;
type Context = {
  actor: CommandActor;
  tenancy: Pick<Tenancy<unknown>, 'withSystem' | 'withWorkspace'>;
};
export const getAccountOverview = defineQuery({
  name: 'identity.get_account_overview',
  permission: 'account',
  input: z.object({}).strict(),
  output: overviewSchema,
  async handler({ actor, tenancy }: Context) {
    if (actor.kind !== 'account') throw new Error('workspace.forbidden');
    return tenancy.withSystem('account.overview', async (db) => {
      const workspaces = await sql<{
        id: string;
        name: string;
        role: 'owner' | 'staff';
      }>`select w.id,w.name,m.role from identity.member m
        join identity.workspace w on w.id=m.workspace_id where m.account_id=${actor.accountId} and m.status='active'
        order by m.joined_at desc, w.id`.execute(db);
      const state = await sql<{
        last_workspace_id: string | null;
      }>`select last_workspace_id from identity.account_state where account_id=${actor.accountId}`.execute(
        db,
      );
      const last = state.rows[0]?.last_workspace_id;
      return {
        accountId: actor.accountId,
        email: actor.email,
        workspaces: workspaces.rows,
        lastWorkspaceId:
          workspaces.rows.find((w) => w.id === last)?.id ??
          workspaces.rows[0]?.id ??
          null,
      };
    });
  },
});
export const getWorkspaceContext = defineQuery({
  name: 'identity.get_workspace_context',
  permission: 'identity.view_workspace',
  input: z.object({ workspaceId: z.uuid() }).strict(),
  output: workspaceContextSchema,
  async handler({ actor, tenancy }: Context, { workspaceId }) {
    if (actor.kind !== 'user') throw new Error('workspace.forbidden');
    return tenancy.withWorkspace(workspaceId, actor, async (db) => {
      const rows = await sql<{
        id: string;
        name: string;
      }>`select w.id,w.name from identity.workspace w join identity.member m on m.workspace_id=w.id
        where w.id=${workspaceId} and m.account_id=${actor.accountId} and m.status='active'`.execute(
        db,
      );
      const workspace = rows.rows[0];
      if (!workspace) throw new Error('NOT_FOUND');
      return {
        workspace,
        role: actor.role,
        permissions: [...actor.permissions],
      };
    });
  },
});
// The new tenant must be known before entering withWorkspace. Deriving it from
// the account and client operation UUID keeps retries in the same bus namespace.
export const newWorkspaceId = (
  accountId: string,
  idempotencyKey: string,
): string => uuidv5(idempotencyKey, accountId);
export function createWorkspaceAccess(
  tenancy: Context['tenancy'],
  resolveWorkspacePermissions?: (
    workspaceId: string,
    actor: UserActor,
  ) => Promise<Set<string>>,
) {
  return {
    async membership(
      accountId: string,
      workspaceId: string,
    ): Promise<
      | { status: 'active'; actor: UserActor }
      | { status: 'removed'; name: string }
      | null
    > {
      return tenancy.withSystem('identity.membership', async (db) => {
        const result = await sql<{
          status: 'active' | 'removed';
          role: 'owner' | 'staff';
          name: string;
        }>`select m.status,m.role,w.name from identity.member m
          join identity.workspace w on w.id=m.workspace_id where m.account_id=${accountId} and m.workspace_id=${workspaceId}`.execute(
          db,
        );
        const member = result.rows[0];
        if (!member) return null;
        if (member.status === 'removed')
          return { status: 'removed', name: member.name };
        const actor: UserActor = {
          kind: 'user',
          accountId,
          role: member.role,
          permissions: resolvePermissions({ role: member.role }),
        };
        if (resolveWorkspacePermissions)
          actor.permissions = await resolveWorkspacePermissions(
            workspaceId,
            actor,
          );
        return {
          status: 'active',
          actor,
        };
      });
    },
    async remember(accountId: string, workspaceId: string): Promise<boolean> {
      return tenancy.withSystem('account.state', async (db) => {
        const rows =
          await sql`insert into identity.account_state (account_id,last_workspace_id,updated_at)
          select ${accountId},workspace_id,now() from identity.member where account_id=${accountId} and workspace_id=${workspaceId} and status='active'
          on conflict (account_id) do update set last_workspace_id=excluded.last_workspace_id,updated_at=excluded.updated_at returning account_id`.execute(
            db,
          );
        return rows.rows.length === 1;
      });
    },
    overview: (actor: CommandActor) =>
      getAccountOverview.execute({ actor, tenancy }, {}),
    context: (actor: UserActor, workspaceId: string) =>
      getWorkspaceContext.execute({ actor, tenancy }, { workspaceId }),
    members: (actor: UserActor, workspaceId: string) =>
      listMembers.execute({ actor, tenancy }, { workspaceId }),
  };
}
export type WorkspaceAccess = ReturnType<typeof createWorkspaceAccess>;
