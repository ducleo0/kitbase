/**
 * Pure helpers for `pnpm dev:lan` (issue #192): pick the LAN address, describe
 * the self-signed certificate and build each child process environment.
 * I/O lives in `dev-lan.ts` so these rules stay unit-tested.
 *
 * LAN mode passes valid configuration into the existing guards; it never
 * loosens them. No http outside loopback, no CORS or trusted origins, no
 * forwarded-IP trust, the signup allowlist stays on and rate-limit overrides
 * are never added.
 */

type Source = Readonly<Record<string, string | undefined>>;
export type Environment = Record<string, string | undefined>;

export const ADMIN_PORT = 5173;
export const MAILPIT_UI_PORT = 8025;
export const MAILPIT_USER = 'kitbase';
export const CERTIFICATE_DAYS = 30;

export class LanError extends Error {
  override name = 'LanError';
}

export interface NetworkAddress {
  address: string;
  family: string | number;
  internal: boolean;
}

function ipv4Octets(ip: string): number[] | undefined {
  const parts = ip.split('.');
  if (parts.length !== 4) return undefined;
  const octets = parts.map((part) =>
    /^(0|[1-9][0-9]{0,2})$/.test(part) ? Number(part) : Number.NaN,
  );
  return octets.every((octet) => octet >= 0 && octet <= 255)
    ? octets
    : undefined;
}

/** True only for RFC 1918 ranges: 10/8, 172.16/12, 192.168/16. */
export function isPrivateIPv4(ip: string): boolean {
  const octets = ipv4Octets(ip);
  if (!octets) return false;
  const [a = -1, b = -1] = octets;
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}

/**
 * The address the admin and Mailpit UI listen on. `KITBASE_LAN_IP` overrides
 * detection but must still be a private IPv4 address: loopback, link-local,
 * carrier-grade NAT/VPN and public addresses are refused.
 */
export function pickLanAddress(
  interfaces: Readonly<Record<string, readonly NetworkAddress[] | undefined>>,
  override?: string,
): string {
  if (override !== undefined && override !== '') {
    if (!isPrivateIPv4(override))
      throw new LanError(
        'KITBASE_LAN_IP must be a private IPv4 address (10.x, 172.16-31.x, 192.168.x).',
      );
    return override;
  }
  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses ?? [])
      .filter(
        (entry) =>
          (entry.family === 'IPv4' || entry.family === 4) &&
          !entry.internal &&
          isPrivateIPv4(entry.address),
      )
      .map((entry) => ({ name, address: entry.address })),
  );
  // macOS names Wi-Fi and Ethernet en0, en1...; VPN tunnels come after them.
  const preferred =
    candidates.find((candidate) => /^en\d+$/.test(candidate.name)) ??
    candidates[0];
  if (!preferred)
    throw new LanError(
      'No private IPv4 address found. Join the home Wi-Fi, or set KITBASE_LAN_IP.',
    );
  return preferred.address;
}

export const adminOrigin = (ip: string) =>
  `https://${ip}:${String(ADMIN_PORT)}`;
export const mailpitOrigin = (ip: string) =>
  `https://${ip}:${String(MAILPIT_UI_PORT)}`;

/** openssl configuration for a self-signed server certificate bound to `ip`. */
export function certificateConfig(ip: string): string {
  if (!isPrivateIPv4(ip))
    throw new LanError('Certificate address must be a private IPv4 address.');
  return [
    '[req]',
    'distinguished_name = dn',
    'x509_extensions = ext',
    'prompt = no',
    '[dn]',
    'CN = Kitbase local LAN',
    '[ext]',
    `subjectAltName = IP:${ip}`,
    'extendedKeyUsage = serverAuth',
    'basicConstraints = critical,CA:FALSE',
    'keyUsage = critical,digitalSignature,keyEncipherment',
    '',
  ].join('\n');
}

export interface CertificateFacts {
  subjectAltName: string | undefined;
  validTo: string;
}

/**
 * Reuse the stored certificate only when it names exactly this address and
 * stays valid for at least another day; otherwise a new one is made.
 */
export function certificateFits(
  facts: CertificateFacts,
  ip: string,
  now: Date,
): boolean {
  const names = (facts.subjectAltName ?? '')
    .split(',')
    .map((name) => name.trim());
  const expires = Date.parse(facts.validTo);
  return (
    names.length === 1 &&
    names[0] === `IP Address:${ip}` &&
    Number.isFinite(expires) &&
    expires - now.getTime() > 24 * 3600 * 1000
  );
}

/** Variable names LAN mode needs from the shell; values are never read out. */
export function environmentProblems(source: Source): string[] {
  const problems = (
    ['INVITATION_TOKEN_SECRET', 'DATABASE_APP_URL', 'DATABASE_SYS_URL'] as const
  )
    .filter((name) => !source[name])
    .map((name) => `${name}: missing`);
  if (source.SIGNUP_ALLOWLIST_ENABLED === 'false')
    problems.push(
      'SIGNUP_ALLOWLIST_ENABLED: the signup allowlist stays on in LAN mode; unset it',
    );
  return problems;
}

// Admin and docker compose need no database or signing secret.
const SECRETS = [
  'AUTH_SECRET',
  'INVITATION_TOKEN_SECRET',
  'MIGRATION_DATABASE_URL',
  'DATABASE_APP_URL',
  'DATABASE_SYS_URL',
];

const without = (env: Environment, names: readonly string[]): Environment =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !names.includes(name)),
  );

export interface LanEnvironments {
  api: Environment;
  workers: Environment;
  admin: Environment;
  mailpit: Environment;
}

/**
 * One HTTPS origin shared by API and worker, so session cookies are `Secure`
 * and links in login and invitation mail open on the phone. API stays on
 * loopback behind the admin proxy. Nothing here adds `AUTH_*_RATE_LIMIT_MAX`,
 * `SIGNUP_ALLOWLIST_ENABLED` or `NODE_ENV`: if the shell carries a rate-limit
 * override, the API's own guard refuses it for a non-loopback origin.
 */
export function buildEnvironments(
  source: Source,
  options: {
    ip: string;
    certDir: string;
    authSecret: string;
    mailpitPassword: string;
  },
): LanEnvironments {
  if (!isPrivateIPv4(options.ip))
    throw new LanError('LAN address must be a private IPv4 address.');
  const origin = adminOrigin(options.ip);
  const shared = without({ ...source }, ['KITBASE_LAN_MAILPIT_AUTH']);
  const apiPort = source.API_PORT ?? '3000';
  const admin: Environment = {
    ...without(shared, SECRETS),
    KITBASE_LAN_HOST: options.ip,
    KITBASE_LAN_CERT_DIR: options.certDir,
    API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
  };
  const mailpit: Environment = {
    ...without(shared, SECRETS),
    KITBASE_LAN_IP: options.ip,
    KITBASE_LAN_CERT_DIR: options.certDir,
    KITBASE_LAN_MAILPIT_AUTH: `${MAILPIT_USER}:${options.mailpitPassword}`,
  };
  return {
    api: {
      ...shared,
      APP_ORIGIN: origin,
      AUTH_SECRET: options.authSecret,
      API_HOST: '127.0.0.1',
    },
    workers: { ...shared, APP_ORIGIN: origin },
    admin,
    mailpit,
  };
}
