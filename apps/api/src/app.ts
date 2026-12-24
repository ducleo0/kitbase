import { workspaceRoutes, type WorkspaceOptions } from './workspaces.js';
import {
  workspaceCommandRoutes,
  type WorkspaceCommandOptions,
} from './commands.js';
import { Hono } from 'hono';
import { invitationRoutes, type InvitationOptions } from './invitations.js';
import { adminStaticHandlers } from './admin-static.js';
import { z } from 'zod';
import {
  authLogger,
  clientIp,
  emailSchema,
  LoginFailureLimiter,
  LoginLimiter,
  normalizeEmail,
  type Auth,
  safeReturnPath,
  withLoginReturnPath,
} from '../../../packages/platform/auth/index.js';
import { mailFailureCode } from '../../../packages/platform/mail/errors.js';

export function createApp<Database = Record<string, never>>(options?: {
  auth: Auth;
  origin: string;
  secret: string;
  canSignUp?: (email: string) => Promise<boolean>;
  commands?: WorkspaceCommandOptions<Database>;
  workspaces?: WorkspaceOptions;
  invitations?: InvitationOptions;
  /** Built admin directory; set only in production (ADR-022 §1). */
  adminRoot?: string;
}) {
  const app = new Hono().get('/healthz', (context) =>
    context.json({ status: 'ok' }),
  );
  if (!options) return app;
  const { auth, origin } = options;
  const limiter = new LoginLimiter(options.secret);
  const failures = new LoginFailureLimiter(options.secret);
  app.use('/api/*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    context.header('Referrer-Policy', 'no-referrer');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(context.req.method)) {
      if (context.req.header('Origin') !== origin)
        return context.json({ code: 'INVALID_ORIGIN' }, 403);
      if (
        context.req.header('Content-Type')?.split(';')[0]?.trim() !==
        'application/json'
      )
        return context.json({ code: 'INVALID_CONTENT_TYPE' }, 415);
    }
    await next();
  });
  if (options.workspaces)
    app.route('/', workspaceRoutes(auth, options.workspaces));
  if (options.invitations)
    app.route('/', invitationRoutes(auth, options.invitations));
  if (options.commands)
    app.route('/', workspaceCommandRoutes(options.commands));
  app.post('/api/auth/login/start', async (context) => {
    const parsed = z
      .object({ email: emailSchema, returnTo: z.string().max(512).optional() })
      .safeParse(await context.req.json().catch(() => null));
    if (!parsed.success) return context.json({ code: 'INVALID_EMAIL' }, 400);
    const { email } = parsed.data;
    const limited = (code: string, retryAt: number) => {
      context.header(
        'Retry-After',
        String(Math.ceil((retryAt - Date.now()) / 1000)),
      );
      return context.json({ code, retryAt }, 429);
    };
    // Failed sends are budgeted per client IP as well (#215): checked first so
    // a blocked IP does not use up the address's own budget.
    const ip = clientIp(auth, context.req.raw);
    const failureSlot = failures.take(ip);
    if (!failureSlot.allowed) {
      authLogger.warn({ result: 'login_email_ip_limited' });
      return limited('RATE_LIMITED', failureSlot.retryAt);
    }
    const budget = limiter.take(email);
    if (!budget.allowed) {
      failures.release(ip, failureSlot.slot);
      return limited(
        budget.reason === 'hourly' ? 'RATE_LIMITED' : 'RESEND_COOLDOWN',
        budget.retryAt,
      );
    }
    try {
      if (options.canSignUp && !(await options.canSignUp(email))) {
        failures.release(ip, failureSlot.slot);
        // Event code only: no email, not even masked or hashed (C15-S04 AC7).
        authLogger.info({ result: 'signup_not_allowed' });
        return context.json({ code: 'SIGNUP_NOT_ALLOWED' }, 403);
      }
      await withLoginReturnPath(safeReturnPath(parsed.data.returnTo), () =>
        auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } }),
      );
      failures.release(ip, failureSlot.slot);
      authLogger.info({
        result: 'login_email_sent',
        subject: limiter.fingerprint(email),
      });
      return context.json({ ok: true, resendAt: budget.resendAt });
    } catch (error) {
      // Nothing was sent: lift the cooldown so "Thử lại" works right away. The
      // attempt keeps its hourly slot and the IP failure slot (#215).
      limiter.markUnsent(email, budget.resendAt);
      authLogger.error({
        result: 'login_email_failed',
        subject: limiter.fingerprint(email),
        // Fixed SMTP class and reply code only (auth_failed, unreachable,
        // rejected); never the nodemailer message (C15-S03 AC7).
        error: mailFailureCode(error) ?? 'unknown',
      });
      return context.json({ code: 'EMAIL_SEND_FAILED' }, 503);
    }
  });
  // Expose only S01 endpoints: plugin helper routes must not bypass send budget,
  // disclose a code, or modify account credentials outside this story.
  const allowed = new Map([
    ['/api/auth/get-session', 'GET'],
    ['/api/auth/sign-in/email-otp', 'POST'],
    ['/api/auth/sign-out', 'POST'],
    ['/api/auth/revoke-sessions', 'POST'],
  ]);
  app.all('/api/auth/*', async (context) => {
    if (allowed.get(context.req.path) !== context.req.method)
      return context.json({ code: 'NOT_FOUND' }, 404);
    let request = context.req.raw;
    if (context.req.path === '/api/auth/sign-in/email-otp') {
      const parsed = z
        .object({ email: emailSchema, otp: z.string().regex(/^\d{6}$/) })
        .safeParse(await context.req.json().catch(() => null));
      if (!parsed.success) return context.json({ code: 'INVALID_OTP' }, 400);
      request = new Request(request, {
        body: JSON.stringify({
          ...parsed.data,
          email: normalizeEmail(parsed.data.email),
        }),
      });
    }
    const response = await auth.handler(request);
    authLogger.info({
      result: response.ok ? 'auth_success' : 'auth_rejected',
      route: context.req.path,
    });
    return response;
  });
  // Registered last: every API route above answers first.
  if (options.adminRoot) {
    const [file, fallback] = adminStaticHandlers(options.adminRoot);
    app.get('*', file, fallback);
  }
  return app;
}
export const app = createApp();
