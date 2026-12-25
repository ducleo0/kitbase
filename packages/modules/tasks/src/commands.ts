import {
  defineCommand,
  findTransition,
  type CommandContext,
} from '@kitbase/sdk';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  contactsQueryNames,
  resolveContactsOutput,
} from '@kitbase/mod-contacts/contract';
import type { DB } from './database.js';
import { taskStatusMachine, taskStatusMachineName } from './fields.js';
import {
  tasksPermissions,
  tasksCommandNames as names,
  tasksEventNames as events,
  tasksRejections as errors,
  taskAggregateType,
  taskEntity,
  taskStatus,
  createTaskInput,
  updateTaskInput,
  changeTaskStatusInput,
  assignTaskInput,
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
async function validateContact(
  ctx: Context,
  next: string | null,
  previous: string | null,
) {
  if (next === null || next === previous) return;
  const result = resolveContactsOutput.parse(
    await ctx.query(contactsQueryNames.resolve, { ids: [next] }),
  );
  if (!result.items.some((contact) => contact.id === next))
    ctx.reject(errors.contactUnavailable, ['contactId']);
}
const memberResolution = z.strictObject({
  items: z.array(z.strictObject({ id: z.uuid(), active: z.boolean() })),
});
async function validateAssignee(
  ctx: Context,
  next: string | null,
  previous: string | null,
) {
  if (next === null || next === previous) return;
  const result = memberResolution.parse(
    await ctx.query('identity.resolve_members', { ids: [next] }),
  );
  if (!result.items.some((member) => member.id === next && member.active))
    ctx.reject(errors.assigneeUnavailable, ['assigneeMemberId']);
}
function emitAssignment(
  ctx: Context,
  taskId: string,
  previous: string | null,
  next: string | null,
) {
  if (next !== previous)
    ctx.emit(
      events.assigned,
      { taskId, oldAssigneeMemberId: previous, assigneeMemberId: next },
      ref(taskId),
    );
}
async function snapshot(ctx: Context, row: Row) {
  const id = ctx.newId();
  await ctx.db
    .insertInto('tasks.task_snapshot')
    .values({
      workspace_id: ctx.workspaceId,
      id,
      task_id: row.id,
      assignee_member_id: row.assignee_member_id,
      contact_id: row.contact_id,
      title: row.title,
      note: row.note,
      due_date: row.due_date,
      status: row.status,
      custom: JSON.stringify(row.custom),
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
  emits: [events.created, events.assigned],
  audit: { output: ['taskId'] },
  inverse: {
    kind: 'command',
    build: ({ output }) => [{ name: names.revertCreation, input: output }],
  },
  async handler(ctx, input) {
    await validateAssignee(ctx, input.assigneeMemberId, null);
    await validateContact(ctx, input.contactId, null);
    const custom =
      input.custom === undefined
        ? {}
        : await (await ctx.customFields(taskEntity)).write({}, input.custom);
    const taskId = ctx.newId();
    await ctx.db
      .insertInto('tasks.task')
      .values({
        workspace_id: ctx.workspaceId,
        id: taskId,
        title: input.title,
        assignee_member_id: input.assigneeMemberId,
        contact_id: input.contactId,
        note: input.note,
        due_date: input.dueDate,
        status: 'todo',
        custom: JSON.stringify(custom),
        revision: 1,
        created_at: ctx.now(),
        updated_at: ctx.now(),
      })
      .execute();
    ctx.emit(events.created, { taskId }, ref(taskId));
    emitAssignment(ctx, taskId, null, input.assigneeMemberId);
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
  emits: [events.updated, events.assigned],
  audit: { input: ['taskId'], output: ['taskId', 'snapshotId'] },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    const assignee =
      input.assigneeMemberId === undefined
        ? current.assignee_member_id
        : input.assigneeMemberId;
    await validateAssignee(ctx, assignee, current.assignee_member_id);
    const contact =
      input.contactId === undefined ? current.contact_id : input.contactId;
    await validateContact(ctx, contact, current.contact_id);
    // ADR-021 §4: only sent keys change; archived fields' values stay.
    const custom =
      input.custom === undefined
        ? current.custom
        : await (
            await ctx.customFields(taskEntity)
          ).write(current.custom, input.custom);
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .updateTable('tasks.task')
      .set({
        title: input.title ?? current.title,
        assignee_member_id: assignee,
        contact_id: contact,
        note: input.note === undefined ? current.note : input.note,
        due_date:
          input.dueDate === undefined ? current.due_date : input.dueDate,
        custom: JSON.stringify(custom),
        revision: current.revision + 1,
        updated_at: ctx.now(),
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    ctx.emit(events.updated, { taskId: current.id }, ref(current.id));
    emitAssignment(ctx, current.id, current.assignee_member_id, assignee);
    return { taskId: current.id, snapshotId };
  },
});
export const assignTask = defineCommand<
  z.output<typeof assignTaskInput>,
  TaskMutationOutput,
  DB
>({
  ...publicWrite,
  name: names.assign,
  input: assignTaskInput,
  output: taskMutationOutput,
  emits: [events.assigned],
  audit: {
    input: ['taskId', 'assigneeMemberId'],
    output: ['taskId', 'snapshotId'],
  },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    await validateAssignee(
      ctx,
      input.assigneeMemberId,
      current.assignee_member_id,
    );
    const snapshotId = await snapshot(ctx, current);
    await ctx.db
      .updateTable('tasks.task')
      .set({
        assignee_member_id: input.assigneeMemberId,
        revision: current.revision + 1,
        updated_at: ctx.now(),
      })
      .where('workspace_id', '=', ctx.workspaceId)
      .where('id', '=', current.id)
      .execute();
    emitAssignment(
      ctx,
      current.id,
      current.assignee_member_id,
      input.assigneeMemberId,
    );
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
  audit: {
    input: ['taskId', 'status', 'expectedStatus'],
    output: ['taskId', 'snapshotId'],
  },
  inverse: { kind: 'command', build: restoreInverse },
  async handler(ctx, input) {
    const current = await lock(ctx, input.taskId);
    if (!current) return ctx.reject(errors.taskNotFound, ['taskId']);
    const from = taskStatus.parse(current.status);
    // Checked under the row lock: a stale source is refused even when the
    // newer status also has an edge to the same target (ADR-019 §2).
    if (input.expectedStatus !== undefined && from !== input.expectedStatus)
      return ctx.reject(errors.invalidTransition, ['expectedStatus']);
    if (
      !findTransition(
        taskStatusMachine,
        taskStatusMachineName,
        from,
        input.status,
        await ctx.config(),
      )
    )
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
  emits: [
    events.created,
    events.updated,
    events.statusChanged,
    events.assigned,
  ],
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
    await validateAssignee(
      ctx,
      saved.assignee_member_id,
      current?.assignee_member_id ?? null,
    );
    const values = {
      contact_id: saved.contact_id,
      assignee_member_id: saved.assignee_member_id,
      title: saved.title,
      note: saved.note,
      due_date: saved.due_date,
      status: saved.status,
      custom: JSON.stringify(saved.custom),
    };
    await validateContact(ctx, saved.contact_id, current?.contact_id ?? null);
    // ADR-025 §3.6: Relation ids the undo would link again are checked again.
    if (Object.keys(saved.custom ?? {}).length)
      await (
        await ctx.customFields(taskEntity)
      ).validateRestore(current?.custom ?? {}, saved.custom);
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
      emitAssignment(ctx, input.taskId, null, saved.assignee_member_id);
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
    emitAssignment(
      ctx,
      current.id,
      current.assignee_member_id,
      saved.assignee_member_id,
    );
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
    // ADR-025 §3.1, §3.4: a task still linked by a Relation value stays.
    const referencedBy = await ctx.references({
      table: taskEntity,
      id: current.id,
    });
    if (referencedBy.length)
      return ctx.reject(errors.taskInUse, undefined, { referencedBy });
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
