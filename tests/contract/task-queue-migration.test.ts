import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { validateModuleMigration } from '../../packages/platform/tenancy/module-migration.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';

it('accepts only the owned, approved ADR-018 calendar queue expression', async () => {
  const migration = await readFile(
    new URL(
      '../../packages/modules/tasks/migrations/1004_task_queue.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const module = tasksManifest;
  expect(() => {
    validateModuleMigration(module, migration);
  }).not.toThrow();
  for (const source of [
    migration.replaceAll('tasks.task', 'foreign.task'),
    migration.replace('COALESCE(due_date', 'public.evil(due_date'),
    migration.replace("DATE '0001-01-01'", 'public.evil()'),
    migration.replace('STORED;', 'STORED; SELECT public.evil();'),
  ])
    expect(() => {
      validateModuleMigration(module, source);
    }).toThrow();
});
