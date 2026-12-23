import { z } from 'zod';
import { exitOnEnvironmentError, parseEnvironment } from '../env.js';
import { mailEnvironment, smtpConfig, type SmtpConfig } from './config.js';
import { smtpMailer } from './index.js';
import { formatMailTestResult, runMailTest } from './mail-test.js';

// `pnpm mail:test <address>`; the install script wraps it as
// `./kitbase mail-test <address>` (C15-S02). Exit 0 only when the server
// accepted the message. Never prints the password or the recipient.
const mailTestEnvironment = z.object({
  NODE_ENV: z.string().optional(),
  ...mailEnvironment,
});

async function main(): Promise<number> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const address = z.email().safeParse(args[0]);
  if (args.length !== 1 || !address.success) {
    console.error('Usage: mail-test <email address>');
    return 2;
  }
  let config: SmtpConfig;
  try {
    config = smtpConfig(parseEnvironment(mailTestEnvironment, process.env));
  } catch (error) {
    exitOnEnvironmentError(error);
  }
  const outcome = await runMailTest(smtpMailer(config), address.data);
  const line = formatMailTestResult(outcome);
  if (outcome.result === 'sent') console.log(line);
  else console.error(line);
  return outcome.result === 'sent' ? 0 : 1;
}

process.exitCode = await main();
