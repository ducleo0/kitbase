import { defineModule } from '@kitbase/sdk';
import { listTasks, listContactTasks } from './queries.js';
import {
  createTask,
  updateTask,
  changeTaskStatus,
  restoreTask,
  revertTaskCreation,
  assignTask,
} from './commands.js';
import {
  taskAggregateType,
  taskEventPayload,
  taskStatusEventPayload,
  taskAssignmentEventPayload,
  tasksCommandNames,
  tasksEventNames,
  tasksPermissions,
} from './contract.js';
import { taskStatuses } from './fields.js';

const personal = { pii: true } as const;
const values = {
  title: { kind: 'text', ...personal },
  note: { kind: 'longtext', ...personal },
  due_date: { kind: 'date' },
  status: { kind: 'enum', enumValues: [...taskStatuses] as string[] },
  assignee_member_id: { kind: 'member' },
  contact_id: { kind: 'ref', ref: 'contacts.contact' },
} as const;
export const tasksCommands = [
  createTask,
  updateTask,
  changeTaskStatus,
  assignTask,
  restoreTask,
  revertTaskCreation,
] as const;
export const tasksManifest = defineModule({
  id: 'tasks',
  version: '4.0.0',
  labelKey: 'tasks.module.label',
  dependsOn: { contacts: '^1.0.0' },
  permissions: [
    { key: tasksPermissions.view, labelKey: 'permissions.tasks.view' },
    { key: tasksPermissions.edit, labelKey: 'permissions.tasks.edit' },
  ],
  tables: {
    task: {
      labelKey: 'tasks.module.label',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        ...values,
        queue_rank: { kind: 'int', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
        updated_at: { kind: 'datetime', readOnly: true },
      },
    },
    task_snapshot: {
      labelKey: 'tasks.module.label',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        task_id: { kind: 'id', readOnly: true },
        title: { ...values.title, readOnly: true },
        note: { ...values.note, readOnly: true },
        due_date: { ...values.due_date, readOnly: true },
        status: { ...values.status, readOnly: true },
        assignee_member_id: { ...values.assignee_member_id, readOnly: true },
        contact_id: { kind: 'id', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        task_created_at: { kind: 'datetime', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
  },
  commands: [...tasksCommands],
  queries: [listTasks, listContactTasks],
  events: [
    {
      type: tasksEventNames.assigned,
      version: 1,
      aggregateType: taskAggregateType,
      payload: taskAssignmentEventPayload,
    },
    ...[
      tasksEventNames.created,
      tasksEventNames.updated,
      tasksEventNames.removed,
    ].map((type) => ({
      type,
      version: 1,
      aggregateType: taskAggregateType,
      payload: taskEventPayload,
    })),
    {
      type: tasksEventNames.statusChanged,
      version: 1,
      aggregateType: taskAggregateType,
      payload: taskStatusEventPayload,
    },
  ],
  migrations: '../migrations',
  agent: {
    tools: [
      { use: tasksCommandNames.create },
      { use: tasksCommandNames.update },
      { use: tasksCommandNames.changeStatus },
      { use: tasksCommandNames.assign },
      { use: listTasks.name },
      { use: listContactTasks.name },
    ],
  },
});
export const tasksMigrations = new URL('../migrations/', import.meta.url);
export const tasksEvents = tasksManifest.events;
