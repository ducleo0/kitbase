import { describe, expect, it } from 'vitest';
import { parseMigrationArguments, withDatabase } from './cli.js';

describe('migrate arguments (ADR-023 §7)', () => {
  it('keeps the plain operations', () => {
    expect(parseMigrationArguments(['migrate'])).toEqual({
      operation: 'migrate',
      confirmLocalReset: false,
    });
    expect(parseMigrationArguments(['reset', '--confirm-local-reset'])).toEqual(
      { operation: 'reset', confirmLocalReset: true },
    );
  });

  it('runs migrate and bootstrap on another database of the server', () => {
    expect(
      parseMigrationArguments(['bootstrap', '--database', 'kitbase_restore']),
    ).toEqual({
      operation: 'bootstrap',
      database: 'kitbase_restore',
      confirmLocalReset: false,
    });
    expect(
      parseMigrationArguments([
        'migrate',
        '--database',
        'kitbase_drill_20261224_100000',
      ]).database,
    ).toBe('kitbase_drill_20261224_100000');
  });

  it('rejects unknown operations, options and unsafe database names', () => {
    expect(() => parseMigrationArguments([])).toThrow(
      'Unknown migration operation',
    );
    expect(() => parseMigrationArguments(['drop'])).toThrow(
      'Unknown migration operation',
    );
    expect(() => parseMigrationArguments(['migrate', '--force'])).toThrow(
      'Unknown migration option',
    );
    // reset never targets another database; migrate never resets.
    expect(() =>
      parseMigrationArguments(['reset', '--database', 'kitbase_restore']),
    ).toThrow('Unknown migration option');
    expect(() =>
      parseMigrationArguments(['migrate', '--confirm-local-reset']),
    ).toThrow('Unknown migration option');
    for (const name of [
      undefined,
      '',
      'Kitbase',
      'kitbase;drop',
      'kitbase-restore',
      '1kitbase',
      'x'.repeat(64),
    ])
      expect(() =>
        parseMigrationArguments(
          name === undefined
            ? ['migrate', '--database']
            : ['migrate', '--database', name],
        ),
      ).toThrow('Invalid --database name');
  });

  it('changes only the database name of a connection URL', () => {
    expect(
      withDatabase(
        'postgres://kitbase_app:p%40ss%2Fw@postgres:5432/kitbase?sslmode=disable',
        'kitbase_restore',
      ),
    ).toBe(
      'postgres://kitbase_app:p%40ss%2Fw@postgres:5432/kitbase_restore?sslmode=disable',
    );
  });
});
