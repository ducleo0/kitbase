import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { adminServerOptions } from '../../apps/admin/vite.config.js';
import {
  LanError,
  buildEnvironments,
  certificateConfig,
  certificateFits,
  environmentProblems,
  isPrivateIPv4,
  pickLanAddress,
} from '../../infra/lan/lan.js';

// Issue #192: `pnpm dev:lan` opens the local stack to a phone on the home
// Wi-Fi without loosening any existing guard; the default stays loopback/http.

const ipv4 = (address: string, internal = false) => ({
  address,
  family: 'IPv4',
  internal,
});

describe('LAN address', () => {
  it.each(['10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.1.186'])(
    'accepts private %s',
    (ip) => {
      expect(isPrivateIPv4(ip)).toBe(true);
    },
  );

  it.each([
    '127.0.0.1',
    '8.8.8.8',
    '172.15.0.1',
    '172.32.0.1',
    '100.97.59.42',
    '169.254.1.1',
    '0.0.0.0',
    '192.168.1',
    '192.168.1.256',
    '192.168.01.1',
    '::1',
    '',
  ])('refuses %s', (ip) => {
    expect(isPrivateIPv4(ip)).toBe(false);
  });

  it('prefers the Wi-Fi/Ethernet interface over loopback and VPN', () => {
    expect(
      pickLanAddress({
        lo0: [ipv4('127.0.0.1', true)],
        utun3: [ipv4('10.8.0.2')],
        utun12: [ipv4('100.97.59.42')],
        en0: [
          { address: 'fe80::1', family: 'IPv6', internal: false },
          ipv4('192.168.1.186'),
        ],
      }),
    ).toBe('192.168.1.186');
  });

  it('never picks loopback or a public address', () => {
    expect(() =>
      pickLanAddress({
        lo0: [ipv4('127.0.0.1', true)],
        en0: [ipv4('203.0.113.7')],
      }),
    ).toThrow(LanError);
  });

  it('accepts a private override and refuses public or loopback overrides', () => {
    expect(pickLanAddress({}, '10.1.2.3')).toBe('10.1.2.3');
    for (const ip of [
      '203.0.113.7',
      '8.8.8.8',
      '127.0.0.1',
      '0.0.0.0',
      'localhost',
    ])
      expect(() => pickLanAddress({ en0: [ipv4('192.168.1.2')] }, ip)).toThrow(
        LanError,
      );
  });
});

describe('certificate', () => {
  it('binds the certificate to the IP for server auth', () => {
    const config = certificateConfig('192.168.1.186');
    expect(config).toContain('subjectAltName = IP:192.168.1.186');
    expect(config).toContain('extendedKeyUsage = serverAuth');
    expect(() => certificateConfig('8.8.8.8')).toThrow(LanError);
  });

  it('is reused only for the same IP and while valid for another day', () => {
    const now = new Date('2026-12-23T00:00:00Z');
    const facts = {
      subjectAltName: 'IP Address:192.168.1.186',
      validTo: 'Jan 20 00:00:00 2027 GMT',
    };
    expect(certificateFits(facts, '192.168.1.186', now)).toBe(true);
    expect(certificateFits(facts, '192.168.1.42', now)).toBe(false);
    expect(
      certificateFits(
        { ...facts, validTo: 'Dec 23 12:00:00 2026 GMT' },
        '192.168.1.186',
        now,
      ),
    ).toBe(false);
    expect(
      certificateFits(
        { ...facts, subjectAltName: 'IP Address:192.168.1.186, DNS:localhost' },
        '192.168.1.186',
        now,
      ),
    ).toBe(false);
  });
});

describe('child environments', () => {
  const shell = {
    PATH: '/usr/bin',
    INVITATION_TOKEN_SECRET: 'local-invitation-secret-0123456789abcdef',
    DATABASE_APP_URL: 'postgres://app@127.0.0.1:5432/kitbase',
    DATABASE_SYS_URL: 'postgres://sys@127.0.0.1:5432/kitbase',
    APP_ORIGIN: 'http://127.0.0.1:5173',
    API_HOST: '0.0.0.0',
  };
  const options = {
    ip: '192.168.1.186',
    certDir: '/Users/someone/.kitbase-dev/lan',
    authSecret: 'generated-auth-secret-0123456789abcdef',
    mailpitPassword: 'mailpit-password',
  };
  const looseners = [
    'AUTH_OTP_RATE_LIMIT_MAX',
    'AUTH_RATE_LIMIT_MAX',
    'SIGNUP_ALLOWLIST_ENABLED',
    'NODE_ENV',
  ];

  it('gives API and worker the same HTTPS origin and keeps the API on loopback', () => {
    const envs = buildEnvironments(shell, options);
    expect(envs.api.APP_ORIGIN).toBe('https://192.168.1.186:5173');
    expect(envs.workers.APP_ORIGIN).toBe(envs.api.APP_ORIGIN);
    expect(envs.api.API_HOST).toBe('127.0.0.1');
    expect(envs.api.AUTH_SECRET).toBe(options.authSecret);
    expect(envs.api.INVITATION_TOKEN_SECRET).toBe(
      envs.workers.INVITATION_TOKEN_SECRET,
    );
    expect(envs.admin.API_PROXY_TARGET).toBe('http://127.0.0.1:3000');
    expect(
      buildEnvironments({ ...shell, API_PORT: '3001' }, options).admin
        .API_PROXY_TARGET,
    ).toBe('http://127.0.0.1:3001');
  });

  it('adds no rate-limit, allowlist or production variable', () => {
    const envs = buildEnvironments(shell, options);
    for (const env of [envs.api, envs.workers, envs.admin, envs.mailpit])
      for (const name of looseners) expect(env).not.toHaveProperty(name);
  });

  it('leaves a shell rate-limit override for the API guard to refuse', () => {
    const envs = buildEnvironments(
      { ...shell, AUTH_OTP_RATE_LIMIT_MAX: '1000' },
      options,
    );
    expect(envs.api.AUTH_OTP_RATE_LIMIT_MAX).toBe('1000');
    expect(new URL(envs.api.APP_ORIGIN ?? '').hostname).not.toBe('127.0.0.1');
  });

  it('keeps secrets away from the admin dev server and docker compose', () => {
    const envs = buildEnvironments(
      { ...shell, AUTH_SECRET: 'x'.repeat(40) },
      options,
    );
    for (const env of [envs.admin, envs.mailpit])
      for (const name of [
        'AUTH_SECRET',
        'INVITATION_TOKEN_SECRET',
        'DATABASE_APP_URL',
        'DATABASE_SYS_URL',
      ])
        expect(env).not.toHaveProperty(name);
    expect(envs.admin.KITBASE_LAN_HOST).toBe('192.168.1.186');
    expect(envs.mailpit.KITBASE_LAN_IP).toBe('192.168.1.186');
    expect(envs.mailpit.KITBASE_LAN_MAILPIT_AUTH).toBe(
      'kitbase:mailpit-password',
    );
    expect(envs.api).not.toHaveProperty('KITBASE_LAN_MAILPIT_AUTH');
  });

  it('refuses a non-private address', () => {
    expect(() =>
      buildEnvironments(shell, { ...options, ip: '8.8.8.8' }),
    ).toThrow(LanError);
  });

  it('names missing variables and refuses a disabled allowlist', () => {
    expect(environmentProblems(shell)).toEqual([]);
    expect(environmentProblems({})).toEqual([
      'INVITATION_TOKEN_SECRET: missing',
      'DATABASE_APP_URL: missing',
      'DATABASE_SYS_URL: missing',
    ]);
    expect(
      environmentProblems({ ...shell, SIGNUP_ALLOWLIST_ENABLED: 'false' }),
    ).toEqual([
      'SIGNUP_ALLOWLIST_ENABLED: the signup allowlist stays on in LAN mode; unset it',
    ]);
  });
});

describe('admin dev server', () => {
  const noFiles = (path: string): string => {
    throw new Error(`unexpected read ${path}`);
  };

  it('stays loopback and http without LAN mode', () => {
    const server = adminServerOptions({}, noFiles);
    expect(server.host).toBe('127.0.0.1');
    expect(server.port).toBe(5173);
    expect(server.strictPort).toBe(true);
    expect(server).not.toHaveProperty('https');
    expect(server).not.toHaveProperty('hmr');
    expect(server.proxy).toEqual({
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
    });
  });

  it('serves HTTPS on the LAN host only with the certificate', () => {
    const server = adminServerOptions(
      { KITBASE_LAN_HOST: '192.168.1.186', KITBASE_LAN_CERT_DIR: '/certs' },
      (path) => `pem:${path}`,
    );
    expect(server.host).toBe('192.168.1.186');
    expect(server.https).toEqual({
      cert: 'pem:/certs/cert.pem',
      key: 'pem:/certs/key.pem',
    });
    expect(server.proxy).toEqual({
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false },
    });
  });

  it.each(['0.0.0.0', '::', '8.8.8.8', '127.0.0.1', '192.168.1', 'localhost'])(
    'refuses LAN host %s',
    (host) => {
      expect(() =>
        adminServerOptions(
          { KITBASE_LAN_HOST: host, KITBASE_LAN_CERT_DIR: '/certs' },
          (path) => `pem:${path}`,
        ),
      ).toThrow(/private IPv4/);
    },
  );

  it.each(['10.0.0.5', '172.20.1.2', '192.168.1.186'])(
    'accepts LAN host %s',
    (host) => {
      expect(
        adminServerOptions(
          { KITBASE_LAN_HOST: host, KITBASE_LAN_CERT_DIR: '/certs' },
          (path) => `pem:${path}`,
        ).host,
      ).toBe(host);
    },
  );

  it('refuses to start on the LAN without a certificate', () => {
    expect(() =>
      adminServerOptions({ KITBASE_LAN_HOST: '192.168.1.186' }, noFiles),
    ).toThrow(/never serves http/);
    expect(() =>
      adminServerOptions(
        { KITBASE_LAN_HOST: '192.168.1.186', KITBASE_LAN_CERT_DIR: '/missing' },
        noFiles,
      ),
    ).toThrow(/never serves http/);
  });

  it('adds Mailpit to the LAN only through the override file, guarded', () => {
    const base = readFileSync(
      new URL('../../infra/docker-compose.yml', import.meta.url),
      'utf8',
    );
    const lan = readFileSync(
      new URL('../../infra/docker-compose.lan.yml', import.meta.url),
      'utf8',
    );
    expect(base).not.toMatch(/KITBASE_LAN|MP_UI_AUTH/);
    expect(lan).toContain("'${KITBASE_LAN_IP:?set by pnpm dev:lan}:8025:8025'");
    expect(lan).toContain('MP_UI_AUTH:');
    expect(lan).toContain('MP_UI_TLS_CERT:');
    expect(lan).not.toMatch(/:1025|:5432/);
  });
});

describe('signal while the stack is starting (#206)', () => {
  const repo = fileURLToPath(new URL('../../', import.meta.url));
  const tsx = join(repo, 'node_modules/.bin/tsx');

  // A fake `docker` that records each call and hangs on the LAN `up`.
  const run = async (sig: NodeJS.Signals) => {
    const dir = mkdtempSync(join(tmpdir(), 'dev-lan-'));
    const log = join(dir, 'docker.log');
    const bin = join(dir, 'docker');
    writeFileSync(
      bin,
      [
        '#!/bin/sh',
        `echo "$*" >> '${log}'`,
        `case "$*" in *docker-compose.lan.yml*) trap 'exit 143' TERM INT; sleep 30 & wait;; esac`,
        'exit 0',
        '',
      ].join('\n'),
    );
    chmodSync(bin, 0o755);
    const child = spawn(tsx, ['infra/lan/dev-lan.ts'], {
      cwd: repo,
      env: {
        PATH: `${dir}:${process.env.PATH ?? ''}`,
        HOME: dir,
        KITBASE_LAN_IP: '192.168.1.186',
        INVITATION_TOKEN_SECRET: 'local-invitation-secret-0123456789abcdef',
        DATABASE_APP_URL: 'postgres://app@127.0.0.1:5432/kitbase',
        DATABASE_SYS_URL: 'postgres://sys@127.0.0.1:5432/kitbase',
      },
      stdio: 'ignore',
    });
    const exited = new Promise<number | null>((resolve) => {
      child.on('exit', (code) => {
        resolve(code);
      });
    });
    const started = Date.now();
    while (
      !(existsSync(log) && readFileSync(log, 'utf8').includes('lan.yml')) &&
      Date.now() - started < 20000
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    child.kill(sig);
    const code = await exited;
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    rmSync(dir, { recursive: true, force: true });
    return { code, calls };
  };

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'puts Mailpit back on localhost after %s during docker compose up',
    async (sig) => {
      const { code, calls } = await run(sig);
      expect(code).toBe(0);
      const last = calls[calls.length - 1] ?? '';
      expect(last).toContain('docker-compose.yml');
      expect(last).not.toContain('docker-compose.lan.yml');
      expect(last).toMatch(/up -d mailpit$/);
    },
    40000,
  );
});
