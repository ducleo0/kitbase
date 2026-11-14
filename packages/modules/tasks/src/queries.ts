import { defineCollectionQuery } from '@kitbase/sdk';
import { tasksPermissions } from './contract.js';

export const listTasks = defineCollectionQuery({
  name: 'tasks.list_tasks',
  entity: 'tasks.task',
  permission: tasksPermissions.view,
  fields: [
    'title',
    'note',
    'due_date',
    'status',
    'assignee_member_id',
    'contact_id',
    'queue_rank',
  ],
  filters: ['status', 'assignee_member_id', 'contact_id', 'due_date'],
  sorts: ['queue_rank', 'due_date'],
  defaultSort: { field: 'queue_rank', dir: 'asc' },
  countsBy: ['status'],
});

/** Related records use the shared collection contract; legacy ID/ref lookup stays intact. */
export const listContactTasks = defineCollectionQuery({
  name: 'tasks.list_contact_tasks',
  entity: 'tasks.task',
  permission: tasksPermissions.view,
  fields: [
    'title',
    'note',
    'due_date',
    'status',
    'assignee_member_id',
    'contact_id',
  ],
  filters: ['contact_id', 'status'],
});
