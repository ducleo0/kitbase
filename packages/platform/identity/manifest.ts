import { defineModule } from '../../sdk/src/module.js';
import { identityPermissions } from './permissions.js';
import {
  getAccountOverview,
  getWorkspaceContext,
  listMembers,
  workspaceCommands,
  workspaceEvents,
} from './workspaces.js';

export const identityManifest = defineModule({
  id: 'identity',
  version: '1.0.0',
  core: true,
  labelKey: 'permissions.identity.view_workspace',
  dependsOn: {},
  permissions: [...identityPermissions],
  tables: {},
  commands: workspaceCommands,
  queries: [getAccountOverview, getWorkspaceContext, listMembers],
  events: workspaceEvents,
  migrations: '../tenancy/migrations/sql',
});
