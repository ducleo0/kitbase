import { defineModule } from '../../sdk/src/module.js';
import { identityPermissions } from './permissions.js';
import { currentMember } from './current-member.js';
import { resolveMembers } from './resolve-members.js';
import {
  getAccountOverview,
  getWorkspaceContext,
  listMembers,
  workspaceCommands,
  workspaceEvents,
} from './workspaces.js';

export const identityManifest = defineModule({
  id: 'identity',
  version: '1.3.0',
  core: true,
  labelKey: 'permissions.identity.view_workspace',
  dependsOn: {},
  permissions: [...identityPermissions],
  tables: {},
  commands: workspaceCommands,
  queries: [
    getAccountOverview,
    getWorkspaceContext,
    listMembers,
    resolveMembers,
    currentMember,
  ],
  events: workspaceEvents,
  subscriptions: [
    {
      id: 'identity.send_invitation_email',
      on: ['identity.member_invited', 'identity.invitation_resent'],
      kind: 'external',
      retry: 'external',
      ordered: false,
      // The platform worker owns the SMTP capability, outside event transactions.
      handler: () => Promise.reject(new Error('subscriber.worker_only')),
    },
  ],
  migrations: '../tenancy/migrations/sql',
});
