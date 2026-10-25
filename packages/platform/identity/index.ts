import { sql } from 'kysely';
import { emailSchema } from '../auth/policy.js';
import type { Tenancy } from '../tenancy/index.js';
export { signupAllowlistEnabled, maskEmail } from './signup-policy.js';

type SystemAccess = Pick<Tenancy<unknown>, 'withSystem'>;

export function createSignupPolicy(system: SystemAccess, enabled: boolean) {
  return async (input: string): Promise<boolean> => {
    const email = emailSchema.parse(input);
    if (!enabled) return true;
    return system.withSystem('signup.allowlist', async (database) => {
      const allowed = await sql<{ allowed: boolean }>`
      select exists(select 1 from auth."user" where email = ${email})
        or exists(select 1 from identity.signup_allowlist where email = ${email}) as allowed
    `.execute(database);
      if (allowed.rows[0]?.allowed) return true;
      // S08 precedes invitation migrations (S04). Once present, use their ADR-014
      // SELECT grant; permission or query errors fail closed rather than bypassing.
      const invitation = await sql<{ available: boolean }>`
      select to_regclass('identity.invitation') is not null as available
    `.execute(database);
      if (!invitation.rows[0]?.available) return false;
      const invited = await sql<{ allowed: boolean }>`
      select exists(select 1 from identity.invitation
        where email = ${email} and status = 'pending' and expires_at > now()) as allowed
    `.execute(database);
      return invited.rows[0]?.allowed === true;
    });
  };
}

// Global system data: ADR-014 §4 explicitly authorizes these administrative writes.
export function createAllowlistAdmin(system: SystemAccess) {
  return {
    async add(input: string): Promise<void> {
      const email = emailSchema.parse(input);
      await system.withSystem('signup.allowlist', async (database) => {
        await sql`insert into identity.signup_allowlist (email) values (${email})
          on conflict (email) do nothing`.execute(database);
      });
    },
    async remove(input: string): Promise<void> {
      const email = emailSchema.parse(input);
      await system.withSystem('signup.allowlist', async (database) => {
        await sql`delete from identity.signup_allowlist where email = ${email}`.execute(
          database,
        );
      });
    },
    async list(): Promise<string[]> {
      return system.withSystem('signup.allowlist', async (database) => {
        const result = await sql<{ email: string }>`
          select email from identity.signup_allowlist order by email
        `.execute(database);
        return result.rows.map((row) => row.email);
      });
    },
  };
}
