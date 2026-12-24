import { z } from 'zod';

// Explicit future grants per ADR-003 §3 / ADR-014 §4; S00 grants no table access.
export const systemTables = {
  'auth.*': ['select', 'insert', 'update', 'delete'],
  'identity.member': ['select'],
  'identity.workspace': ['select:id,name'],
  'identity.invitation': ['select'],
  'identity.account_state': ['select', 'insert', 'update'],
  'identity.signup_allowlist': ['select', 'insert', 'delete'],
  'identity.site_domain': ['select'],
  'platform.webhook_endpoint': ['select'],
  'platform.outbox_event': ['select', 'update', 'delete'],
  'platform.module_install': ['select:workspace_id,module_id,status'],
  'platform.dispatch_cursor': ['select', 'insert', 'update'],
  'platform.webhook_inbox': ['select', 'insert'],
  'platform.changeset': ['select', 'update'],
  'platform.idempotency_key': ['select', 'delete'],
  'platform.processed_event': ['select', 'delete'],
  'pgboss.*': ['select', 'insert', 'update', 'delete'],
  'platform.job_failure': ['select', 'insert', 'update', 'delete'],
  'platform.ops_alert': ['select', 'insert', 'update', 'delete'],
  'platform.ops_run': ['select'],
} as const;

export const systemPurposeSchema = z.enum([
  'auth.session',
  'identity.membership',
  'account.overview',
  'account.state',
  'signup.allowlist',
  'invitation.lookup',
  'site.lookup',
  'webhook.ingress',
  'outbox.dispatch',
  'job.queue',
  'ops.jobs',
  'maintenance',
]);
export type SystemPurpose = z.infer<typeof systemPurposeSchema>;
