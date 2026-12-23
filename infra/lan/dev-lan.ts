/**
 * `pnpm dev:lan`: run the local stack so a phone on the same home Wi-Fi can
 * open it (issue #192). Admin is served over self-signed HTTPS on the LAN
 * address only; API, worker health, Postgres and Mailpit SMTP stay on
 * 127.0.0.1. Mailpit's web UI joins the LAN behind a fresh password and goes
 * back to localhost-only when this command stops.
 */
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CERTIFICATE_DAYS,
  LanError,
  MAILPIT_USER,
  adminOrigin,
  buildEnvironments,
  certificateConfig,
  certificateFits,
  environmentProblems,
  mailpitOrigin,
  pickLanAddress,
} from './lan.js';
import type { Environment } from './lan.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const baseCompose = join(root, 'infra/docker-compose.yml');
const lanCompose = join(root, 'infra/docker-compose.lan.yml');
// Outside the repo: Vite cannot serve it and git cannot pick it up.
const certDir = join(homedir(), '.kitbase-dev', 'lan');

function say(line = ''): void {
  process.stdout.write(`${line}\n`);
}

function fail(message: string): never {
  process.stderr.write(`dev:lan: ${message}\n`);
  process.exit(1);
}

function ensureCertificate(ip: string): void {
  mkdirSync(certDir, { recursive: true, mode: 0o700 });
  chmodSync(certDir, 0o700);
  const certPath = join(certDir, 'cert.pem');
  const keyPath = join(certDir, 'key.pem');
  if (existsSync(certPath) && existsSync(keyPath)) {
    try {
      const cert = new X509Certificate(readFileSync(certPath));
      if (certificateFits(cert, ip, new Date())) return;
    } catch {
      // Unreadable certificate: make a new one below.
    }
  }
  const configPath = join(certDir, 'openssl.cnf');
  writeFileSync(configPath, certificateConfig(ip), { mode: 0o600 });
  const made = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      String(CERTIFICATE_DAYS),
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-config',
      configPath,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' },
  );
  if (made.status !== 0)
    fail(`openssl could not create the certificate.\n${made.stderr}`);
  chmodSync(keyPath, 0o600);
  chmodSync(certPath, 0o600);
  say(
    `Created a self-signed certificate for ${ip} (valid ${String(CERTIFICATE_DAYS)} days).`,
  );
}

function compose(
  files: readonly string[],
  args: readonly string[],
  env: Environment,
): boolean {
  const result = spawnSync(
    'docker',
    ['compose', ...files.flatMap((file) => ['-f', file]), ...args],
    { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] },
  );
  return result.status === 0;
}

/** Async so a signal can arrive (and be handled) while compose is working. */
function composeAsync(
  files: readonly string[],
  args: readonly string[],
  env: Environment,
  onStart: (child: ChildProcess) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      'docker',
      ['compose', ...files.flatMap((file) => ['-f', file]), ...args],
      { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit'] },
    );
    onStart(child);
    child.on('error', () => {
      resolve(false);
    });
    child.on('close', (code) => {
      resolve(code === 0);
    });
  });
}

function restoreMailpit(): void {
  say('Returning Mailpit to localhost only...');
  const env: Environment = { ...process.env };
  delete env.KITBASE_LAN_MAILPIT_AUTH;
  if (!compose([baseCompose], ['up', '-d', 'mailpit'], env))
    process.stderr.write(
      'dev:lan: could not restore Mailpit. Run: docker compose -f infra/docker-compose.yml up -d mailpit\n',
    );
}

async function main(): Promise<void> {
  const problems = environmentProblems(process.env);
  if (problems.length)
    fail(
      [
        'Missing or invalid environment variables:',
        ...problems.map((problem) => `  ${problem}`),
        'See README "Chạy Kitbase trên máy" for the list of variables.',
      ].join('\n'),
    );

  // Cleanup is armed before anything can put Mailpit on the LAN: a signal at
  // any point from here on ends with Mailpit back on 127.0.0.1 only.
  const children: ChildProcess[] = [];
  let stopping = false;
  const isStopping = () => stopping;
  let startingUp: ChildProcess | undefined;
  let handler: (code: number) => void = (code) => {
    if (stopping) return;
    stopping = true;
    const finish = () => {
      restoreMailpit();
      process.exit(code);
    };
    const pending = startingUp;
    if (pending && pending.exitCode === null && pending.signalCode === null) {
      pending.once('close', finish);
      pending.kill('SIGTERM');
    } else finish();
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(sig, () => {
      handler(0);
    });
  process.on('uncaughtException', (error) => {
    process.stderr.write(`dev:lan: ${error.message}\n`);
    handler(1);
  });

  let ip: string;
  try {
    ip = pickLanAddress(networkInterfaces(), process.env.KITBASE_LAN_IP);
  } catch (error) {
    if (error instanceof LanError) fail(error.message);
    throw error;
  }

  ensureCertificate(ip);

  // A shell AUTH_SECRET is passed as is: the API validates it.
  const shellSecret = process.env.AUTH_SECRET;
  const authSecret = shellSecret || randomBytes(32).toString('base64url');
  const mailpitPassword = randomBytes(18).toString('base64url');
  const envs = buildEnvironments(process.env, {
    ip,
    certDir,
    authSecret,
    mailpitPassword,
  });

  const up = await composeAsync(
    [baseCompose, lanCompose],
    ['up', '-d', '--wait', 'postgres', 'mailpit'],
    envs.mailpit,
    (child) => {
      startingUp = child;
    },
  );
  // A signal during startup already restored Mailpit and is exiting.
  if (isStopping()) return;
  if (!up) {
    restoreMailpit();
    fail('docker compose failed. Is Docker Desktop running?');
  }

  const stop = (code: number) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) signal(child, 'SIGTERM');
    const deadline = setTimeout(() => {
      for (const child of children) signal(child, 'SIGKILL');
    }, 5000);
    const waitAll = () => {
      if (
        children.some(
          (child) => child.exitCode === null && child.signalCode === null,
        )
      ) {
        setTimeout(waitAll, 100);
        return;
      }
      clearTimeout(deadline);
      restoreMailpit();
      process.exit(code);
    };
    waitAll();
  };

  const start = (name: string, args: readonly string[], env: Environment) => {
    // Own process group so stop() reaches pnpm and everything it started.
    const child = spawn('pnpm', args, {
      cwd: root,
      env,
      detached: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.on('exit', (code, sig) => {
      if (stopping) return;
      process.stderr.write(
        `dev:lan: ${name} stopped (${sig ?? `exit ${String(code)}`}); stopping the rest.\n`,
      );
      stop(1);
    });
    child.on('error', () => {
      if (!stopping) stop(1);
    });
    children.push(child);
  };

  handler = stop;

  // No `tsx watch`: a crash (for example a refused variable) must end the
  // process so this command stops everything instead of serving half a stack.
  start(
    'api',
    ['--filter', '@kitbase/api', 'exec', 'tsx', 'src/index.ts'],
    envs.api,
  );
  start(
    'workers',
    ['--filter', '@kitbase/workers', 'exec', 'tsx', 'src/index.ts'],
    envs.workers,
  );
  // `exec vite` (not the package `dev` script, which forces --host 127.0.0.1)
  // so the LAN host from the config applies.
  start('admin', ['--filter', '@kitbase/admin', 'exec', 'vite'], envs.admin);

  say();
  say('Kitbase LAN mode (same home Wi-Fi only; Ctrl+C to stop)');
  say(`  Admin:   ${adminOrigin(ip)}`);
  say(`  Mailpit: ${mailpitOrigin(ip)}`);
  say(`  Mailpit user: ${MAILPIT_USER}`);
  say(`  Mailpit password (this run only, do not share): ${mailpitPassword}`);
  say(
    '  The certificate is self-signed: accept the browser warning once on each device.',
  );
  say(
    '  127.0.0.1:5173 is not served in LAN mode; open the Admin address above.',
  );
  say(
    '  First login: add the owner email with `pnpm admin:allowlist add <email>`.',
  );
  if (!shellSecret)
    say(
      '  AUTH_SECRET is not set: a random one is used, so a restart signs everyone out.',
    );
  say();
}

function signal(child: ChildProcess, sig: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, sig);
  } catch {
    // Group already gone.
  }
}

void main();
