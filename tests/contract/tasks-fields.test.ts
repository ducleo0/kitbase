import { describe, expect, it } from 'vitest';
import {
  createTaskInput,
  updateTaskInput,
} from '../../packages/modules/tasks/src/contract.js';
import { canTransition } from '../../packages/modules/tasks/src/fields.js';

describe('task fields and state machine (C06-S02)', () => {
  it('accepts only the approved transitions', () => {
    const allowed = new Set([
      'todo:doing',
      'todo:done',
      'doing:done',
      'todo:cancelled',
      'doing:cancelled',
      'done:todo',
      'cancelled:todo',
    ]);
    for (const from of ['todo', 'doing', 'done', 'cancelled'] as const)
      for (const to of ['todo', 'doing', 'done', 'cancelled'] as const)
        expect(canTransition(from, to)).toBe(allowed.has(`${from}:${to}`));
  });
  it('checks real calendar dates and allows past dates without time zones', () => {
    for (const dueDate of ['2000-02-29', '2024-02-29', '1999-01-01'])
      expect(createTaskInput.parse({ title: ' Việc ', dueDate }).dueDate).toBe(
        dueDate,
      );
    for (const dueDate of [
      '2026-02-31',
      '2026-02-29',
      '2026-04-31',
      '2026-11-03T00:00:00+07:00',
    ])
      expect(
        createTaskInput.safeParse({ title: 'Việc', dueDate }).success,
      ).toBe(false);
  });
  it('validates create and edit fields, including Unicode boundaries', () => {
    const taskId = crypto.randomUUID();
    for (const fields of [
      { title: '' },
      { title: '   ' },
      { title: 'a'.repeat(201) },
      { title: 'Việc', note: 'x'.repeat(5001) },
    ]) {
      expect(createTaskInput.safeParse(fields).success).toBe(false);
      expect(updateTaskInput.safeParse({ taskId, ...fields }).success).toBe(
        false,
      );
    }
    expect(
      createTaskInput.parse({ title: '😀'.repeat(200), note: 'a'.repeat(5000) })
        .title,
    ).toHaveLength(400);
    expect(updateTaskInput.safeParse({ taskId }).success).toBe(false);
    expect(
      updateTaskInput.parse({ taskId, note: null, dueDate: null }),
    ).toMatchObject({ note: null, dueDate: null });
  });
});
