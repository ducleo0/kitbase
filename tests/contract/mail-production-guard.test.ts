import { describe, expect, it } from 'vitest';
import { EnvironmentError } from '../../packages/platform/env.js';
import { startWorkersFromEnvironment } from '../../packages/platform/worker-runtime.js';

// C15-S03 (QA): production stops before touching the database when the SMTP
// settings or the public origin are wrong, in the worker as well as the API.
const base = {
  NODE_ENV: 'production',
  DATABASE_SYS_URL: 'postgres://sys:db-password-sentinel@127.0.0.1:1/x',
  DATABASE_APP_URL: 'postgres://app:db-password-sentinel@127.0.0.1:1/x',
  INVITATION_TOKEN_SECRET: 'invitation-secret-sentinel-at-least-32-chars',
};
const registry = {} as Parameters<typeof startWorkersFromEnvironment>[0];

async function failure(
  source: Record<string, string>,
): Promise<EnvironmentError> {
  // The start function throws synchronously on a bad configuration.
  const error = await (async () =>
    startWorkersFromEnvironment(registry, source))().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(EnvironmentError);
  return error as EnvironmentError;
}

describe('worker refuses a production start without a usable mail setup', () => {
  it('no SMTP and the default localhost APP_ORIGIN: names variables only', async () => {
    const error = await failure(base);
    expect(error.variables).toEqual(
      expect.arrayContaining([
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURITY',
        'SMTP_USER',
        'SMTP_PASSWORD',
        'MAIL_FROM_ADDRESS',
        'APP_ORIGIN',
      ]),
    );
    expect(error.message).not.toMatch(/sentinel|127\.0\.0\.1/);
  });

  it('unencrypted mode and an http or IP origin are refused', async () => {
    const smtp = {
      SMTP_HOST: 'smtp.example.vn',
      SMTP_PORT: '587',
      SMTP_USER: 'u',
      SMTP_PASSWORD: 'smtp-password-sentinel',
      MAIL_FROM_ADDRESS: 'no-reply@example.vn',
    };
    const plain = await failure({
      ...base,
      ...smtp,
      SMTP_SECURITY: 'plain',
      APP_ORIGIN: 'https://kitbase.example.vn',
    });
    expect(plain.variables).toEqual(['SMTP_SECURITY']);
    for (const origin of [
      'http://kitbase.example.vn',
      'https://203.0.113.7',
      'https://localhost',
    ]) {
      const error = await failure({
        ...base,
        ...smtp,
        SMTP_SECURITY: 'starttls',
        APP_ORIGIN: origin,
      });
      expect(error.variables).toEqual(['APP_ORIGIN']);
      expect(error.message).not.toMatch(/sentinel|203\.0\.113/);
    }
  });
});
