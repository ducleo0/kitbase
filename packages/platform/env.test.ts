import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  EnvironmentError,
  exitOnEnvironmentError,
  parseEnvironment,
} from './env.js';

const schema = z.object({
  DATABASE_SYS_URL: z.url(),
  INVITATION_TOKEN_SECRET: z.string().min(32),
  BUILD_SHA: z.string().min(1),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

const secret = 'local-secret-value-that-must-not-leak';
const dbPassword = 'db-password-must-not-leak';

function failure(source: Record<string, string | undefined>): EnvironmentError {
  try {
    parseEnvironment(schema, source);
  } catch (error) {
    if (error instanceof EnvironmentError) return error;
    throw error;
  }
  throw new Error('Expected an environment error');
}

describe('parseEnvironment', () => {
  it('returns parsed values and defaults when every variable is valid', () => {
    expect(
      parseEnvironment(schema, {
        DATABASE_SYS_URL: `postgres://sys:${dbPassword}@127.0.0.1:5432/kitbase`,
        INVITATION_TOKEN_SECRET: secret,
        BUILD_SHA: 'local',
      }),
    ).toEqual({
      DATABASE_SYS_URL: `postgres://sys:${dbPassword}@127.0.0.1:5432/kitbase`,
      INVITATION_TOKEN_SECRET: secret,
      BUILD_SHA: 'local',
      API_PORT: 3000,
    });
  });

  it('names every missing variable, treating empty values as missing', () => {
    const error = failure({
      DATABASE_SYS_URL: `postgres://sys:${dbPassword}@127.0.0.1:5432/kitbase`,
      BUILD_SHA: '',
    });
    expect(error.variables).toEqual(['INVITATION_TOKEN_SECRET', 'BUILD_SHA']);
    expect(error.message).toBe(
      [
        'Missing or invalid environment variables:',
        '  INVITATION_TOKEN_SECRET: missing',
        '  BUILD_SHA: missing',
        'See README "Chạy Kitbase trên máy" for the list of variables.',
      ].join('\n'),
    );
  });

  it('describes invalid values without echoing them', () => {
    const error = failure({
      DATABASE_SYS_URL: `not a url ${dbPassword}`,
      INVITATION_TOKEN_SECRET: 'short-secret-leak',
      BUILD_SHA: 'local',
      API_PORT: '99999',
    });
    expect(error.variables).toEqual([
      'DATABASE_SYS_URL',
      'INVITATION_TOKEN_SECRET',
      'API_PORT',
    ]);
    expect(error.message).toContain('DATABASE_SYS_URL: must be a URL');
    expect(error.message).toContain(
      'INVITATION_TOKEN_SECRET: must be at least 32 characters',
    );
    expect(error.message).toContain('API_PORT: invalid value');
    expect(error.message).not.toContain(dbPassword);
    expect(error.message).not.toContain('short-secret-leak');
    expect(error.message).not.toContain('99999');
    expect(JSON.stringify(error)).not.toContain(dbPassword);
    expect(error.cause).toBeUndefined();
  });
});

describe('exitOnEnvironmentError', () => {
  it('prints only the message and exits with code 1', () => {
    const host = { error: vi.fn(), exit: vi.fn() };
    const error = failure({});
    expect(() => exitOnEnvironmentError(error, host)).toThrow(error);
    expect(host.error).toHaveBeenCalledWith(error.message);
    expect(host.exit).toHaveBeenCalledWith(1);
  });

  it('rethrows other errors untouched', () => {
    const host = { error: vi.fn(), exit: vi.fn() };
    const other = new Error('boom');
    expect(() => exitOnEnvironmentError(other, host)).toThrow(other);
    expect(host.error).not.toHaveBeenCalled();
    expect(host.exit).not.toHaveBeenCalled();
  });
});
