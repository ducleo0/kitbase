// Architecture allowlist (ADR-003 §3, ADR-014 §4), not permission grants.
// New entries require Tech Lead review; the actual tables arrive in later stories.
export const globalTables = [
  'auth.*',
  'identity.workspace', // Tenant isolation uses id instead of workspace_id.
  'identity.account_state',
  'identity.signup_allowlist',
  'identity.site_domain',
  'platform.webhook_endpoint',
  'platform.module_version',
  'platform.kit_version',
  'platform.job_failure',
  'platform.ops_alert',
  'platform.ops_run', // ADR-023 §8: install-wide operation runs.
  'pgboss.*',
] as const;
