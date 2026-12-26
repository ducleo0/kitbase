import { defineModule } from '@kitbase/sdk';
import { listTasks, listContactTasks, resolveTasks } from './queries.js';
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
  tasksQueryNames,
} from './contract.js';
import {
  taskStatuses,
  taskStatusMachine,
  taskStatusMachineName,
} from './fields.js';

const personal = { pii: true } as const;
const values = {
  title: { kind: 'text', labelKey: 'tasks.field.title', ...personal },
  note: { kind: 'longtext', labelKey: 'tasks.field.note', ...personal },
  due_date: { kind: 'date', labelKey: 'tasks.field.due_date' },
  status: {
    kind: 'enum',
    labelKey: 'tasks.field.status',
    enumValues: [...taskStatuses] as string[],
  },
  assignee_member_id: { kind: 'member', labelKey: 'tasks.field.assignee' },
  contact_id: {
    kind: 'ref',
    labelKey: 'tasks.field.contact',
    ref: 'contacts.contact',
  },
} as const;
// Generated admin screens (C05 contract, ADR-019); no screen code in the module.
const formBindings = {
  title: 'title',
  dueDate: 'due_date',
  contactId: 'contact_id',
  assigneeMemberId: 'assignee_member_id',
  note: 'note',
};
const view = {
  entity: 'tasks.task',
  permission: tasksPermissions.view,
  query: listTasks.name,
} as const;
const editable = {
  entity: 'tasks.task',
  permission: tasksPermissions.edit,
} as const;
const cardColumns = ['title', 'due_date', 'assignee_member_id', 'contact_id'];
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
  version: '4.8.0',
  labelKey: 'tasks.module.label',
  dependsOn: { contacts: '^1.0.0' },
  permissions: [
    { key: tasksPermissions.view, labelKey: 'permissions.tasks.view' },
    { key: tasksPermissions.edit, labelKey: 'permissions.tasks.edit' },
  ],
  tables: {
    task: {
      labelKey: 'tasks.module.label',
      titleField: 'title',
      aggregateRoot: true,
      // ADR-021 §3: workspaces may add their own fields (C16).
      custom: true,
      // ADR-025 §3.1: Relation fields may link to a task (C16-S04).
      relationTarget: { resolve: tasksQueryNames.resolve },
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        ...values,
        queue_rank: { kind: 'int', readOnly: true },
        revision: { kind: 'int', readOnly: true },
        created_at: { kind: 'datetime', readOnly: true },
        updated_at: {
          kind: 'datetime',
          labelKey: 'admin.updated_at',
          readOnly: true,
        },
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
  stateMachines: { [taskStatusMachineName]: taskStatusMachine },
  commands: [...tasksCommands],
  queries: [listTasks, listContactTasks, resolveTasks],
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
  admin: {
    icon: 'list-checks',
    views: [
      {
        ...view,
        kind: 'list',
        columns: [
          'title',
          'status',
          'due_date',
          'assignee_member_id',
          'contact_id',
        ],
        filters: ['status', 'assignee_member_id', 'contact_id'],
        namedFilters: ['mine', 'overdue'],
        // ADR-024 §2: the status cell moves with the board's machine.
        moveWith: `stateMachine:${taskStatusMachineName}`,
      },
      {
        ...view,
        kind: 'detail',
        columns: [
          'title',
          'status',
          'due_date',
          'assignee_member_id',
          'contact_id',
          'note',
        ],
      },
      {
        ...editable,
        kind: 'form',
        command: tasksCommandNames.create,
        fields: Object.keys(formBindings),
        form: { mode: 'create', bindings: formBindings, idOutput: 'taskId' },
      },
      {
        ...editable,
        query: listTasks.name,
        kind: 'form',
        command: tasksCommandNames.update,
        fields: Object.keys(formBindings),
        form: {
          mode: 'edit',
          bindings: formBindings,
          idInput: 'taskId',
          idOutput: 'taskId',
        },
      },
      {
        ...view,
        kind: 'kanban',
        columns: cardColumns,
        filters: ['assignee_member_id', 'contact_id'],
        namedFilters: ['mine', 'overdue'],
        groupBy: 'status',
        moveWith: `stateMachine:${taskStatusMachineName}`,
      },
    ],
    referenceQueries: { 'tasks.task': listTasks.name },
  },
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
