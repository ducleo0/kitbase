import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  startMailpit,
  type StartedMailpit,
} from '../../packages/config/mailpit.js';
import {
  invitationEmail,
  loginEmail,
  MailDeliveryError,
  smtpMailer,
  type SmtpConfig,
} from '../../packages/platform/mail/index.js';

// C15-S03: the customer's SMTP server, real Mailpit containers standing in
// for it (plain + login, STARTTLS required, TLS from the first byte).
const root = fileURLToPath(new URL('../../', import.meta.url));
const tsx = fileURLToPath(
  new URL('../../node_modules/.bin/tsx', import.meta.url),
);
const user = 'kitbase-smtp';
const password = 'sentinel-smtp-password-must-not-leak';
const allowed = 'owner@allowed.test';
const from = { name: 'Tiệm Lan', address: 'mail@tiemlan.test' };

let certDir: string;
let certFile: string;
let plain: StartedMailpit;
let starttls: StartedMailpit;
let implicitTls: StartedMailpit;

interface MailpitSummary {
  ID: string;
  From: { Name: string; Address: string };
  To: { Address: string }[];
  Subject: string;
}

async function messages(mailpit: StartedMailpit): Promise<MailpitSummary[]> {
  const response = await fetch(`${mailpit.api}/messages`);
  return ((await response.json()) as { messages: MailpitSummary[] }).messages;
}

async function text(mailpit: StartedMailpit, id: string): Promise<string> {
  const response = await fetch(`${mailpit.api}/message/${id}`);
  return ((await response.json()) as { Text: string }).Text;
}

interface Outcome {
  code: number | null;
  output: string;
}

function mailTest(
  address: string,
  env: Record<string, string>,
  args: readonly string[] = [address],
): Promise<Outcome> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      tsx,
      ['packages/platform/mail/mail-test-cli.ts', ...args],
      {
        cwd: root,
        // Clean environment: only what the install passes to `mail-test`.
        env: {
          PATH: process.env.PATH ?? '',
          HOME: process.env.HOME ?? '',
          ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`mail-test did not stop: ${output}`));
    }, 45_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });
}

const production = (
  mailpit: StartedMailpit,
  security: 'starttls' | 'tls',
  overrides: Record<string, string> = {},
) => ({
  NODE_ENV: 'production',
  NODE_EXTRA_CA_CERTS: certFile,
  SMTP_HOST: mailpit.host,
  SMTP_PORT: String(mailpit.smtpPort),
  SMTP_SECURITY: security,
  SMTP_USER: user,
  SMTP_PASSWORD: password,
  MAIL_FROM_ADDRESS: from.address,
  MAIL_FROM_NAME: from.name,
  ...overrides,
});

function expectQuiet(outcome: Outcome, recipient: string): void {
  expect(outcome.output).not.toContain(password);
  expect(outcome.output).not.toContain(recipient);
  expect(outcome.output).not.toMatch(/\n\s+at |"code":/);
}

beforeAll(async () => {
  certDir = await mkdtemp(join(tmpdir(), 'kitbase-smtp-tls-'));
  certFile = join(certDir, 'cert.pem');
  const keyFile = join(certDir, 'key.pem');
  await promisify(execFile)('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    keyFile,
    '-out',
    certFile,
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ]);
  const files = [
    { content: await readFile(certFile, 'utf8'), target: '/certs/cert.pem' },
    { content: await readFile(keyFile, 'utf8'), target: '/certs/key.pem' },
  ];
  const common = {
    MP_SMTP_AUTH: `${user}:${password}`,
    MP_SMTP_ALLOWED_RECIPIENTS: '@allowed\\.test$',
  };
  const tls = {
    ...common,
    MP_SMTP_TLS_CERT: '/certs/cert.pem',
    MP_SMTP_TLS_KEY: '/certs/key.pem',
  };
  [plain, starttls, implicitTls] = await Promise.all([
    startMailpit({
      environment: { ...common, MP_SMTP_AUTH_ALLOW_INSECURE: 'true' },
    }),
    startMailpit({
      environment: { ...tls, MP_SMTP_REQUIRE_STARTTLS: 'true' },
      files,
    }),
    startMailpit({
      environment: { ...tls, MP_SMTP_REQUIRE_TLS: 'true' },
      files,
    }),
  ]);
});

afterAll(async () => {
  // Unset when beforeAll failed early; testcontainers reaps those anyway.
  for (const mailpit of [plain, starttls, implicitTls] as (
    StartedMailpit | undefined
  )[])
    await mailpit?.stop();
  if (certDir) await rm(certDir, { recursive: true, force: true });
});

describe(
  'mail-test command against the customer SMTP server',
  { timeout: 60_000 },
  () => {
    it('AC1: STARTTLS with login delivers to the mailbox and reports sent', async () => {
      const outcome = await mailTest(allowed, production(starttls, 'starttls'));
      expect(outcome).toMatchObject({ code: 0 });
      expect(outcome.output.trim()).toBe('mail-test: sent');
      expectQuiet(outcome, allowed);
      const [message] = await messages(starttls);
      expect(message?.To.map((to) => to.Address)).toEqual([allowed]);
      expect(message?.From).toEqual({ Name: from.name, Address: from.address });
      expect(message?.Subject).toBe('Kitbase mail-test');
    });

    it('AC1: TLS from the first byte (port 465 style) also delivers', async () => {
      const outcome = await mailTest(allowed, production(implicitTls, 'tls'));
      expect(outcome).toMatchObject({ code: 0 });
      expect(outcome.output.trim()).toBe('mail-test: sent');
      expect((await messages(implicitTls)).length).toBe(1);
    });

    it('AC2: a wrong password reports auth_failed without the password', async () => {
      const outcome = await mailTest(
        allowed,
        production(starttls, 'starttls', {
          SMTP_PASSWORD: `${password}-wrong`,
        }),
      );
      expect(outcome.code).toBe(1);
      expect(outcome.output.trim()).toMatch(
        /^mail-test: auth_failed \(SMTP 5\d\d\)$/,
      );
      expectQuiet(outcome, allowed);
    });

    it('AC2: a refused recipient reports rejected with the SMTP reply code', async () => {
      const recipient = 'stranger@elsewhere.test';
      const outcome = await mailTest(
        recipient,
        production(starttls, 'starttls'),
      );
      expect(outcome.code).toBe(1);
      expect(outcome.output.trim()).toMatch(
        /^mail-test: rejected \(SMTP 5\d\d\)$/,
      );
      expectQuiet(outcome, recipient);
    });

    it('AC2: no server, an untrusted certificate or no STARTTLS all report unreachable', async () => {
      const cases = [
        production(starttls, 'starttls', { SMTP_PORT: '1' }),
        production(starttls, 'starttls', { SMTP_HOST: 'smtp.invalid' }),
        // Certificates are always verified: without the CA the send stops.
        production(starttls, 'starttls', { NODE_EXTRA_CA_CERTS: '' }),
        // `starttls` never falls back to an unencrypted session.
        production(plain, 'starttls'),
      ];
      for (const env of cases) {
        const outcome = await mailTest(allowed, env);
        expect(outcome.code).toBe(1);
        expect(outcome.output.trim()).toMatch(
          /^mail-test: unreachable( \(SMTP \d+\))?$/,
        );
        expectQuiet(outcome, allowed);
      }
      expect(await messages(plain)).toEqual([]);
    });

    it('stops on missing production settings, naming variables only', async () => {
      const outcome = await mailTest(allowed, {
        NODE_ENV: 'production',
        SMTP_HOST: 'smtp.tiemlan.test',
        SMTP_PASSWORD: password,
      });
      expect(outcome.code).toBe(1);
      for (const line of [
        'SMTP_PORT: missing',
        'SMTP_SECURITY: missing',
        'SMTP_USER: missing',
        'MAIL_FROM_ADDRESS: missing',
      ])
        expect(outcome.output).toContain(line);
      expect(outcome.output).not.toContain('smtp.tiemlan.test');
      expectQuiet(outcome, allowed);
    });

    it('rejects a missing or malformed address before connecting', async () => {
      for (const args of [[], ['not-an-email'], [allowed, allowed]]) {
        const outcome = await mailTest(
          allowed,
          production(starttls, 'starttls'),
          args,
        );
        expect(outcome.code).toBe(2);
        expect(outcome.output.trim()).toBe('Usage: mail-test <email address>');
      }
    });
  },
);

describe(
  'login and invitation email through the customer SMTP server',
  { timeout: 60_000 },
  () => {
    const config = (pass = password): SmtpConfig => ({
      host: plain.host,
      port: plain.smtpPort,
      security: 'plain',
      auth: { user, pass },
      from,
    });
    const origin = 'https://kitbase.tiemlan.vn';

    it('AC3, AC4: sender from configuration, links on the public address', async () => {
      const mailer = smtpMailer(config());
      await mailer.send(loginEmail(allowed, '123456', origin));
      await mailer.send(
        invitationEmail({
          email: allowed,
          inviter: 'lan@tiemlan.vn',
          workspace: 'Tiệm Lan',
          role: 'staff',
          expiresAt: new Date('2027-01-01T00:00:00Z'),
          token: 'token-for-test',
          origin,
        }),
      );
      const received = await messages(plain);
      expect(received).toHaveLength(2);
      for (const message of received) {
        expect(message.From).toEqual({
          Name: from.name,
          Address: from.address,
        });
        const links = (await text(plain, message.ID)).match(/https?:\/\/\S+/g);
        expect(links?.length).toBeGreaterThan(0);
        for (const link of links ?? [])
          expect(new URL(link).origin).toBe(origin);
      }
    });

    it('AC6: failures surface only a fixed class, never server text or the recipient', async () => {
      const failures: unknown[] = [];
      for (const [mailer, to] of [
        [smtpMailer(config(`${password}-wrong`)), allowed],
        [smtpMailer(config()), 'stranger@elsewhere.test'],
      ] as const)
        await mailer
          .send(loginEmail(to, '654321', origin))
          .catch((error: unknown) => failures.push(error));
      expect(
        failures.map((error) => error instanceof MailDeliveryError),
      ).toEqual([true, true]);
      expect(
        failures.map((error) => (error as MailDeliveryError).reason),
      ).toEqual(['auth_failed', 'rejected']);
      const visible = failures
        .map((error) => `${String(error)} ${JSON.stringify(error)}`)
        .join(' ');
      expect(visible).not.toMatch(/stranger@|allowed\.test|654321|sentinel/);
    });
  },
);
