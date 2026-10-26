import { describe, expect, it } from 'vitest';
import { journalFields } from './journal.js';

describe('journal data minimization', () => {
  it('stores nothing without an explicit field allowlist', () => {
    expect(journalFields({ id: '123', email: 'private@example.test' })).toEqual(
      {},
    );
  });
  it('stores only necessary scalar fields, excluding credentials and structured payloads', () => {
    expect(
      journalFields(
        {
          id: '123',
          count: 0,
          enabled: false,
          accessToken: 'secret',
          password: 'secret',
          email: 'private@example.test',
          payload: { token: 'secret' },
          list: ['secret'],
        },
        [
          'id',
          'count',
          'enabled',
          'accessToken',
          'password',
          'email',
          'payload',
          'list',
        ],
      ),
    ).toEqual({ id: '123', count: 0, enabled: false });
  });
});

it.each([
  'apiKey',
  'api_key',
  'API-KEY',
  'privateKey',
  'private_key',
  'PRIVATE-KEY',
  'access_key',
  'authKey',
  'client_key',
  'signingKey',
  'encryption_key',
  'sshKey',
])(
  'excludes normalized credential field %s while retaining ordinary IDs',
  (field) => {
    expect(
      journalFields({ id: 'public-id', [field]: 'credential-value' }, [
        'id',
        field,
      ]),
    ).toEqual({ id: 'public-id' });
  },
);
