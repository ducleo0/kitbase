import { expect, it } from 'vitest';
import { collationRepairStatements } from './collation.js';

it('rebuilds every affected index before recording the new collation version', () => {
  expect(
    collationRepairStatements([
      {
        kind: 'collation',
        collation: 'pg_catalog."vi-x-icu"',
        recorded: '153.120',
        actual: '153.128',
        indexes: ['contacts.contact_name', 'tasks.task_title'],
      },
      {
        kind: 'database',
        database: '"kitbase"',
        recorded: '2.36',
        actual: '2.41',
      },
    ]),
  ).toEqual([
    'REINDEX INDEX contacts.contact_name;',
    'REINDEX INDEX tasks.task_title;',
    'ALTER COLLATION pg_catalog."vi-x-icu" REFRESH VERSION;',
    'REINDEX DATABASE "kitbase";',
    'ALTER DATABASE "kitbase" REFRESH COLLATION VERSION;',
  ]);
  expect(collationRepairStatements([])).toEqual([]);
});
