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
    'updated_at',
  ],
  filters: ['status', 'assignee_member_id', 'contact_id', 'due_date'],
  // Text sorts use the Vietnamese ICU collation (ADR-024 §3, C05-S16).
  sorts: ['queue_rank', 'due_date', 'title', 'updated_at'],
  defaultSort: { field: 'queue_rank', dir: 'asc' },
  countsBy: ['status'],
  namedFilters: {
    mine: {
      labelKey: 'admin.mine',
      filter: { assignee_member_id: { me: true } },
    },
    // Not finished and due before today (Vietnam date), marked on every row.
    overdue: {
      labelKey: 'tasks.due.overdue',
      filter: { status: { in: ['todo', 'doing'] }, due_date: { lt: 'today' } },
      markRows: true,
    },
  },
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
