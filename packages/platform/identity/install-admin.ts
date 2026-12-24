import { createSystemTenancy } from '../tenancy/index.js';
import { createAllowlistAdmin } from './index.js';

type AuditLogger = Parameters<typeof createSystemTenancy>[1];

/**
 * Last step of `migrate` on an install (ADR-022 §2 step 3, §6): the email in
 * `KITBASE_ADMIN_EMAIL` may sign up without an invitation. Same system write
 * as `pnpm admin:allowlist add` (ADR-014 §4), so running it again is a no-op.
 * A previous admin email is never removed: that person already has an account.
 * Nothing printed here carries the email, not even masked (C15-S04 AC7).
 */
export async function allowInstallAdmin(
  sysUrl: string,
  email: string,
  logger?: AuditLogger,
): Promise<void> {
  const system = await createSystemTenancy(sysUrl, logger);
  try {
    await createAllowlistAdmin(system).add(email);
  } finally {
    await system.close();
  }
}
