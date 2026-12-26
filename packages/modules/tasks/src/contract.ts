import { z } from 'zod';
import { customValuesInput } from '@kitbase/sdk';
import { taskStatuses } from './fields.js';

export const tasksPermissions = {
  view: 'tasks.view_tasks',
  edit: 'tasks.edit_tasks',
} as const;
export const tasksCommandNames = {
  create: 'tasks.create_task',
  update: 'tasks.update_task',
  changeStatus: 'tasks.change_task_status',
  assign: 'tasks.assign_task',
  restore: 'tasks.restore_task',
  revertCreation: 'tasks.revert_task_creation',
} as const;
export const tasksEventNames = {
  created: 'tasks.task_created',
  updated: 'tasks.task_updated',
  statusChanged: 'tasks.task_status_changed',
  assigned: 'tasks.task_assigned',
  removed: 'tasks.task_removed',
} as const;
export const tasksRejections = {
  taskNotFound: 'tasks.task_not_found',
  snapshotNotFound: 'tasks.snapshot_not_found',
  invalidTransition: 'tasks.transition_not_allowed',
  assigneeUnavailable: 'tasks.assignee_unavailable',
  contactUnavailable: 'tasks.contact_unavailable',
  taskInUse: 'tasks.task_in_use',
} as const;
export const tasksQueryNames = {
  resolve: 'tasks.resolve_tasks',
} as const;
/** ADR-018 §2 reference check: ids of tasks in this workspace, nothing else. */
export const resolveTasksInput = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100),
});
export const resolveTasksOutput = z.strictObject({
  items: z.array(z.strictObject({ id: z.uuid() })),
});
export const taskAggregateType = 'task';
/** Table accepting workspace custom fields (ADR-021 §3). */
export const taskEntity = 'tasks.task';
const title = z
  .string()
  .transform((s) => s.trim().normalize('NFC'))
  .refine((s) => s.length > 0, 'tasks.title_required')
  .refine((s) => Array.from(s).length <= 200, 'tasks.title_too_long');
const note = z
  .string()
  .transform((s) => s.trim().normalize('NFC'))
  .refine((s) => Array.from(s).length <= 5000, 'tasks.note_too_long')
  .nullable();
const dueDate = z.iso.date().nullable();
export const taskStatus = z.enum(taskStatuses);
export const createTaskInput = z.strictObject({
  title,
  contactId: z
    .uuid()
    .nullable()
    .optional()
    .transform((id) => id ?? null),
  assigneeMemberId: z
    .uuid()
    .nullable()
    .optional()
    .transform((id) => id ?? null),
  note: note.optional().transform((s) => s ?? null),
  dueDate: dueDate.optional().transform((s) => s ?? null),
  // ADR-021 §4: values of the workspace's own fields, checked by the core.
  custom: customValuesInput.optional(),
});
export const updateTaskInput = z
  .strictObject({
    taskId: z.uuid(),
    title: title.optional(),
    contactId: z.uuid().nullable().optional(),
    assigneeMemberId: z.uuid().nullable().optional(),
    note: note.optional(),
    dueDate: dueDate.optional(),
    custom: customValuesInput.optional(),
  })
  .refine(
    (i) =>
      Object.keys(i.custom ?? {}).length > 0 ||
      i.title !== undefined ||
      i.note !== undefined ||
      i.dueDate !== undefined ||
      i.contactId !== undefined ||
      i.assigneeMemberId !== undefined,
    'tasks.nothing_to_update',
  );
export const changeTaskStatusInput = z.strictObject({
  taskId: z.uuid(),
  status: taskStatus,
  // Optional for older callers; the generated board always sends the status
  // it saw so a moved card is not applied on top of a newer status (ADR-019 §2).
  expectedStatus: taskStatus.optional(),
});
export const assignTaskInput = z.strictObject({
  taskId: z.uuid(),
  assigneeMemberId: z.uuid().nullable(),
});
export const taskAssignmentEventPayload = assignTaskInput.extend({
  oldAssigneeMemberId: z.uuid().nullable(),
});
export const taskOutput = z.strictObject({ taskId: z.uuid() });
export const taskMutationOutput = z.strictObject({
  taskId: z.uuid(),
  snapshotId: z.uuid(),
});
export const restoreTaskInput = z.strictObject({
  taskId: z.uuid(),
  snapshotId: z.uuid(),
});
export const restoreTaskOutput = z.strictObject({
  taskId: z.uuid(),
  snapshotId: z.uuid().nullable(),
  recreated: z.boolean(),
});
export const taskEventPayload = taskOutput;
export const taskStatusEventPayload = z.strictObject({
  taskId: z.uuid(),
  oldStatus: taskStatus,
  newStatus: taskStatus,
});
export type CreateTaskInput = z.output<typeof createTaskInput>;
export type UpdateTaskInput = z.output<typeof updateTaskInput>;
export type ChangeTaskStatusInput = z.output<typeof changeTaskStatusInput>;
export type TaskOutput = z.output<typeof taskOutput>;
export type TaskMutationOutput = z.output<typeof taskMutationOutput>;
export type RestoreTaskInput = z.output<typeof restoreTaskInput>;
export type RestoreTaskOutput = z.output<typeof restoreTaskOutput>;
