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
  ],
});
