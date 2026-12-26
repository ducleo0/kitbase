import {
  defineCollectionQuery,
  defineQuery,
  type CommandContext,
} from '@kitbase/sdk';
import type { DB } from './database.js';
import {
  resolveTasksInput,
  resolveTasksOutput,
  tasksPermissions,
  tasksQueryNames,
} from './contract.js';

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

/** ADR-025 §3.1: reference check of `tasks.task` as a Relation target (ADR-018 §2). */
export const resolveTasks = defineQuery({
  name: tasksQueryNames.resolve,
  permission: tasksPermissions.view,
  input: resolveTasksInput,
  output: resolveTasksOutput,
  async handler(
    ctx: Pick<CommandContext<DB>, 'actor' | 'db' | 'workspaceId'>,
    input,
  ) {
    return {
      items: await ctx.db
        .selectFrom('tasks.task')
        .select('id')
        .where('workspace_id', '=', ctx.workspaceId)
        .where('id', 'in', input.ids)
        .orderBy('id')
        .execute(),
    };
  },
});
