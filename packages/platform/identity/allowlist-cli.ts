import { z } from 'zod';
import { emailSchema } from '../auth/policy.js';
import { createSystemTenancy } from '../tenancy/index.js';
import { createAllowlistAdmin, maskEmail } from './index.js';

async function main(): Promise<void> {
  const [rawOperation, input, ...extra] = process.argv.slice(2);
  const operation = z.enum(['add', 'remove', 'list']).parse(rawOperation);
  if (extra.length || (operation === 'list' ? input !== undefined : !input))
    throw new Error('Invalid arguments');
  const email = operation === 'list' ? undefined : emailSchema.parse(input);
  const system = await createSystemTenancy(
    z.url().parse(process.env.DATABASE_SYS_URL),
    // The CLI returns only masked results. Its fixed audit purpose carries no PII.
    {
      info: () => {
        console.error('System transaction: signup.allowlist');
      },
    },
  );
  try {
    const admin = createAllowlistAdmin(system);
    if (operation === 'list') {
      for (const address of await admin.list()) console.log(maskEmail(address));
    } else if (email) {
      if (operation === 'add') await admin.add(email);
      else await admin.remove(email);
      console.log(`${operation}: ${maskEmail(email)}`);
    }
  } finally {
    await system.close();
  }
}

// PostgreSQL and validation errors can contain the submitted email or connection
// URL. Never print raw errors, argv, or environment values in this admin command.
void main().catch(() => {
  console.error(
    'Allowlist command failed. Use add <email>, remove <email>, or list; check server configuration.',
  );
  process.exitCode = 1;
});
