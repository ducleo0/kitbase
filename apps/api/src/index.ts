import { CommandBus } from '../../../packages/platform/command/index.js';
import { createWorkspaceModuleAccess } from '../../../packages/platform/registry/access.js';
import { createApplicationsReader } from '../../../packages/platform/registry/applications.js';
import { productApplicationLabels } from './composition.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../../packages/platform/registry/kit-install.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../../packages/platform/registry/install.js';
import {
  createCustomFieldCommands,
  customFieldEvents,
} from '../../../packages/platform/fields/commands.js';
import { memberDisplayNames } from '../../../packages/platform/identity/member-names.js';
import { createMemberSessionRevocation } from '../../../packages/platform/identity/member-sessions.js';
import {
  createWorkspaceAccess,
  workspaceCommands,
  workspaceEvents,
  workspaceAggregates,
  resolvePermissions,
} from '../../../packages/platform/identity/workspaces.js';
import { serve } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadApiEnvironment, type ApiEnvironment } from './env.js';
import { exitOnEnvironmentError } from '../../../packages/platform/env.js';
import {
  createProductRegistry,
  productCommands,
  productEvents,
} from './composition.js';
import { createAuth } from '../../../packages/platform/auth/index.js';
import {
  createAuthDatabase,
  createSystemTenancy,
  createTenancy,
} from '../../../packages/platform/tenancy/index.js';
import {
  smtpConfig,
  smtpMailer,
} from '../../../packages/platform/mail/index.js';
import {
  createSignupPolicy,
  signupAllowlistEnabled,
} from '../../../packages/platform/identity/index.js';

let env: ApiEnvironment;
try {
  env = loadApiEnvironment(process.env);
} catch (error) {
  exitOnEnvironmentError(error);
}
// Local fallback intentionally rotates on restart. Configure AUTH_SECRET for persistent sessions.
const secret = env.AUTH_SECRET ?? randomBytes(48).toString('base64url');
const invitationSecret = env.INVITATION_TOKEN_SECRET;
const mailer = smtpMailer(smtpConfig(env));
const database = await createAuthDatabase(env.DATABASE_SYS_URL);
const system = await createSystemTenancy(env.DATABASE_SYS_URL);
const canSignUp = createSignupPolicy(
  system,
  signupAllowlistEnabled(
    env.SIGNUP_ALLOWLIST_ENABLED,
    env.APP_ORIGIN,
    env.NODE_ENV,
  ),
);
const auth = createAuth({
  database,
  origin: env.APP_ORIGIN,
  secret,
  canSignUp,
  mailer,
  otpRateLimitMax: env.AUTH_OTP_RATE_LIMIT_MAX,
  rateLimitMax: env.AUTH_RATE_LIMIT_MAX,
});
const registry = createProductRegistry();
const tenancy = await createTenancy<unknown>({
  appUrl: env.DATABASE_APP_URL,
  sysUrl: env.DATABASE_SYS_URL,
  registrySnapshots: registry.snapshots(),
});
// Validate the complete composition before serving; core requires no workspace install rows.
const moduleAccess = createWorkspaceModuleAccess(() => registry);
const bus = new CommandBus({
  tenancy,
  registry,
  queryAccess: moduleAccess.queryGate,
  moduleAccess: moduleAccess.commandGate,
  commands: () => [
    ...workspaceCommands,
    ...createModuleCommands(() => registry),
    ...createKitCommands(() => registry),
    ...createCustomFieldCommands(moduleAccess.activeModules),
    ...productCommands,
  ],
  events: [
    ...workspaceEvents,
    ...moduleLifecycleEvents,
    ...kitLifecycleEvents,
    ...customFieldEvents,
    ...productEvents,
  ],
  aggregates: workspaceAggregates,
  actorNames: memberDisplayNames,
});
const app = createApp({
  auth,
  origin: env.APP_ORIGIN,
  secret,
  canSignUp,
  workspaces: {
    applications: createApplicationsReader(
      tenancy,
      registry,
      productApplicationLabels,
    ),
    queries: (workspaceId, actor, requests) =>
      createWorkspaceModuleAccess(() => registry).executeQueries(
        tenancy,
        workspaceId,
        actor,
        requests,
      ),
    access: createWorkspaceAccess(tenancy, async (workspaceId, actor) =>
      resolvePermissions({
        role: actor.role,
        ...(await createWorkspaceModuleAccess(() => registry).permissionPolicy(
          tenancy,
          workspaceId,
          actor,
        )),
      }),
    ),
    bus,
    revokeMemberSessions: createMemberSessionRevocation(tenancy),
  },
  invitations: {
    tenancy,
    secret: invitationSecret,
    bus,
    access: createWorkspaceAccess(tenancy),
  },
  // Self-host image: the built admin is served from the same origin
  // (ADR-022 §1). Dev keeps Vite and its /api proxy.
  ...(env.NODE_ENV === 'production'
    ? {
        adminRoot: fileURLToPath(new URL('../../admin/dist', import.meta.url)),
      }
    : {}),
});
const server = serve({
  fetch: app.fetch,
  hostname: env.API_HOST,
  port: env.API_PORT,
});
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(() => {
      void Promise.all([database.destroy(), system.close(), tenancy.close()]);
    });
  });
