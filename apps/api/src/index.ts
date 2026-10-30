import { CommandBus } from '../../../packages/platform/command/index.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';
import { createWorkspaceModuleAccess } from '../../../packages/platform/registry/access.js';
import {
  createKitCommands,
  kitLifecycleEvents,
} from '../../../packages/platform/registry/kit-install.js';
import {
  createModuleCommands,
  moduleLifecycleEvents,
} from '../../../packages/platform/registry/install.js';
import { createInvitationDelivery } from '../../../packages/platform/identity/invitations.js';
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
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { createAuth } from '../../../packages/platform/auth/index.js';
import {
  createAuthDatabase,
  createSystemTenancy,
  createTenancy,
} from '../../../packages/platform/tenancy/index.js';
import { smtpMailer } from '../../../packages/platform/mail/index.js';
import {
  createSignupPolicy,
  signupAllowlistEnabled,
} from '../../../packages/platform/identity/index.js';

const env = z
  .object({
    API_HOST: z.string().default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_ORIGIN: z.url().default('http://127.0.0.1:5173'),
    DATABASE_APP_URL: z
      .url()
      .default(
        'postgres://kitbase_app:kitbase_app_local@127.0.0.1:5432/kitbase',
      ),
    DATABASE_SYS_URL: z
      .url()
      .default(
        'postgres://kitbase_sys:kitbase_sys_local@127.0.0.1:5432/kitbase',
      ),
    AUTH_SECRET: z.string().min(32).optional(),
    INVITATION_TOKEN_SECRET: z.string().min(32).optional(),
    AUTH_OTP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
    NODE_ENV: z.string().optional(),
    SIGNUP_ALLOWLIST_ENABLED: z.enum(['true', 'false']).optional(),
    SMTP_HOST: z.string().default('127.0.0.1'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  })
  .parse(process.env);
if (
  !env.AUTH_SECRET &&
  (env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1'].includes(new URL(env.APP_ORIGIN).hostname))
)
  throw new Error('AUTH_SECRET is required outside localhost');
if (env.AUTH_OTP_RATE_LIMIT_MAX !== undefined && env.NODE_ENV === 'production')
  throw new Error('AUTH_OTP_RATE_LIMIT_MAX is for the e2e server only');
// Local fallback intentionally rotates on restart. Configure AUTH_SECRET for persistent sessions.
const secret = env.AUTH_SECRET ?? randomBytes(48).toString('base64url');
if (
  !env.INVITATION_TOKEN_SECRET &&
  (env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1'].includes(new URL(env.APP_ORIGIN).hostname))
)
  throw new Error('INVITATION_TOKEN_SECRET is required outside localhost');
const invitationSecret =
  env.INVITATION_TOKEN_SECRET ?? randomBytes(32).toString('base64url');
const mailer = smtpMailer({ host: env.SMTP_HOST, port: env.SMTP_PORT });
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
});
const registry = createModuleRegistry(platformModules);
const tenancy = await createTenancy<unknown>({
  appUrl: env.DATABASE_APP_URL,
  sysUrl: env.DATABASE_SYS_URL,
  registrySnapshots: registry.snapshots(),
});
// Validate the complete composition before serving; core requires no workspace install rows.
const bus = new CommandBus({
  tenancy,
  moduleAccess: createWorkspaceModuleAccess(() => registry).commandGate,
  commands: () => [
    ...workspaceCommands,
    ...createModuleCommands(() => registry),
    ...createKitCommands(() => registry),
  ],
  events: [...workspaceEvents, ...moduleLifecycleEvents, ...kitLifecycleEvents],
  aggregates: workspaceAggregates,
  actorNames: memberDisplayNames,
});
const app = createApp({
  auth,
  origin: env.APP_ORIGIN,
  secret,
  canSignUp,
  workspaces: {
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
    sendInvitations: createInvitationDelivery({
      tenancy,
      mailer,
      secret: invitationSecret,
      origin: env.APP_ORIGIN,
    }),
  },
  invitations: {
    tenancy,
    secret: invitationSecret,
    bus,
    access: createWorkspaceAccess(tenancy),
  },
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
