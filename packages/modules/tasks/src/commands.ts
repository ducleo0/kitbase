import { defineCommand, type CommandContext } from '@kitbase/sdk';
import { sql } from 'kysely';
import type { DB } from './database.js';
import { canTransition } from './fields.js';
import {
  tasksPermissions,
  tasksCommandNames as names,
  tasksEventNames as events,
  tasksRejections as errors,
  taskAggregateType,
  taskStatus,
  createTaskInput,
  updateTaskInput,
  changeTaskStatusInput,
  taskOutput,
  taskMutationOutput,
  restoreTaskInput,
  restoreTaskOutput,
  type CreateTaskInput,
  type UpdateTaskInput,
  type ChangeTaskStatusInput,
  type TaskOutput,
  type TaskMutationOutput,
  type RestoreTaskInput,
  type RestoreTaskOutput,
} from './contract.js';

type Context = CommandContext<DB>;
const ref = (id: string) => ({ type: taskAggregateType, id });
// Read DATE as text explicitly: pg's default DATE parser creates a local Date.
const lock = (ctx: Context, id: string) =>
  ctx.db
    .selectFrom('tasks.task')
    .selectAll()
    .select(sql<string | null>`due_date::text`.as('due_date'))
    .where('workspace_id', '=', ctx.workspaceId)
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
type Row = NonNullable<Awaited<ReturnType<typeof lock>>>;
async function snapshot(ctx: Context, row: Row) {
  const id = ctx.newId();
  await ctx.db
    .insertInto('tasks.task_snapshot')
    .values({
      workspace_id: ctx.workspaceId,
      id,
      task_id: row.id,
      title: row.title,
      note: row.note,
      due_date: row.due_date,
      status: row.status,
      revision: row.revision,
      task_created_at: row.created_at,
      created_at: ctx.now(),
    })
    .execute();
  return id;
}
const publicWrite = {
  permission: tasksPermissions.edit,
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
} as const;
const restoreInverse = ({ output }: { output: TaskMutationOutput }) => [
  { name: names.restore, input: output },
];

export const createTask = defineCommand<CreateTaskInput, TaskOutput, DB>({
  ...publicWrite,
  name: names.create,
  input: createTaskInput,
  output: taskOutput,
  emits: [events.created],
  audit: { output: ['taskId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [{ name: names.revertCreation, input: output }],
  },
  async handler(ctx, input) {
    const taskId = ctx.newId();
    await ctx.db
      .insertInto('tasks.task')
      .values({
        workspace_id: ctx.workspaceId,
        id: taskId,
        title: input.title,
        note: input.note,
        due_date: input.dueDate,
        status: 'todo',
        revision: 1,
        created_at: ctx.now(),
        updated_at: ctx.now(),
      })
      .execute();
    ctx.emit(events.created, { taskId }, ref(taskId));
    return { taskId };
  },
});
export const updateTask = defineCommand<
  UpdateTaskInput,
  TaskMutationOutput,
  DB
>({
  ...publicWrite,
  name: names.update,
  input: updateTaskInput,
  output: taskMutationOutput,
  emits: [events.updated],
  audit: { input: ['taskId'], output: ['taskId', 'snapshotId'] },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .updateTable('tasks.task')
      .set({
        title: input.title ?? current.title,
        note: input.note === undefined ? current.note : input.note,
        due_date:
          input.dueDate === undefined ? current.due_date : input.dueDate,
        revision: current.revision + 1,
        updated_at: ctx.now(),
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(events.updated, { taskId: current.id }, ref(current.id));
    return { taskId: current.id, snapshotId };
  },
});
export const changeTaskStatus = defineCommand<
  ChangeTaskStatusInput,
  TaskMutationOutput,
  DB
>({
  ...publicWrite,
  name: names.changeStatus,
  input: changeTaskStatusInput,
  output: taskMutationOutput,
  emits: [events.statusChanged],
  audit: { input: ['taskId', 'status'], output: ['taskId', 'snapshotId'] },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    if (!canTransition(taskStatus.parse(current.status), input.status))
      return ctx.reject(errors.invalidTransition, ['status']);
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .updateTable('tasks.task')
      .set({
        status: input.status,
        revision: current.revision + 1,
        updated_at: ctx.now(),
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(
      events.statusChanged,
      {
        taskId: current.id,
        oldStatus: current.status,
        newStatus: input.status,
      },
      ref(current.id),
    );
    return { taskId: current.id, snapshotId };
  },
});
export const restoreTask = defineCommand<
  RestoreTaskInput,
  RestoreTaskOutput,
  DB
>({
  name: names.restore,
  permission: tasksPermissions.edit,
  input: restoreTaskInput,
  output: restoreTaskOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: [events.created, events.updated, events.statusChanged],
  audit: {
    input: ['taskId', 'snapshotId'],
    output: ['taskId', 'snapshotId', 'recreated'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) =>
      output.recreated || !output.snapshotId
        ? [{ name: names.revertCreation, input: { taskId: output.taskId } }]
        : [
            {
              name: names.restore,
              input: { taskId: output.taskId, snapshotId: output.snapshotId },
            },
          ],
  },
  async handler(ctx, input) {
    const saved = await ctx.db
      .selectFrom('tasks.task_snapshot')
      .selectAll()
      .select(sql<string | null>`due_date::text`.as('due_date'))
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', input.snapshotId)
      .where('task_id', '=', input.taskId)
      .executeTakeFirst();
    if (!saved) return ctx.reject(errors.snapshotNotFound, ['snapshotId']);
    const current = await lock(ctx, input.taskId);
    const values = {
      title: saved.title,
      note: saved.note,
      due_date: saved.due_date,
      status: saved.status,
    };
    if (!current) {
      await ctx.db
        .insertInto('tasks.task')
        .values({
          workspace_id: ctx.workspaceId,
          id: input.taskId,
          ...values,
          revision: saved.revision + 1,
          created_at: saved.task_created_at,
          updated_at: ctx.now(),
        })
        .execute();
      ctx.emit(events.created, { taskId: input.taskId }, ref(input.taskId));
      return { taskId: input.taskId, snapshotId: null, recreated: true };
    }
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .updateTable('tasks.task')
      .set({ ...values, revision: current.revision + 1, updated_at: ctx.now() })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    if (current.status !== saved.status)
      ctx.emit(
        events.statusChanged,
        {
          taskId: current.id,
          oldStatus: current.status,
          newStatus: saved.status,
        },
        ref(current.id),
      );
    else ctx.emit(events.updated, { taskId: current.id }, ref(current.id));
    return { taskId: current.id, snapshotId, recreated: false };
  },
});
export const revertTaskCreation = defineCommand<
  TaskOutput,
  TaskMutationOutput,
  DB
>({
  name: names.revertCreation,
  permission: tasksPermissions.edit,
  input: taskOutput,
  output: taskMutationOutput,
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  destructive: true,
  emits: [events.removed],
  audit: { input: ['taskId'], output: ['taskId', 'snapshotId'] },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .deleteFrom('tasks.task')
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(events.removed, { taskId: current.id }, ref(current.id));
    return { taskId: current.id, snapshotId };
  },
});
