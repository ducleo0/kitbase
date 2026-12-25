// C05-S11 AC8: a second neutral module with list, detail, create/edit forms
// and a board, added only through this test composition point. The admin
// receives metadata projected by the real platform from this manifest; the
// e2e fakes only the HTTP data plane. Handlers never run here: the command
// contract on Postgres is covered by tests/contract/admin-board-commands.test.ts.
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
  defineStateMachine,
} from '../../../packages/sdk/src/index.js';
import { createModuleRegistry } from '../../../packages/platform/registry/index.js';
import { platformModules } from '../../../packages/platform/registry/core.js';

export const ticketStages = ['open', 'waiting', 'closed'] as const;
const stage = z.enum(ticketStages);
const edge = (from: string, to: string) => ({
  from,
  to,
  command: 'ticket_sample.move_ticket',
  idInput: 'ticketId',
  toInput: 'stage',
  expectedFromInput: 'expectedStage',
});
export const ticketMachine = defineStateMachine({
  entity: 'ticket_sample.ticket',
  field: 'stage',
  transitions: [
    edge('open', 'waiting'),
    edge('waiting', 'open'),
    edge('waiting', 'closed'),
  ],
});
const values = {
  subject: z.string().trim().min(1).max(200),
  phone: z.string().max(20).nullable().optional(),
  email: z.email().nullable().optional(),
  stage,
  dueDate: z.iso.date().nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
};
const unused = () => Promise.reject(new Error('Served by the e2e HTTP fake'));
const write = {
  permission: 'ticket_sample.edit',
  sources: ['admin', 'agent'] as ('admin' | 'agent')[],
  visibility: 'public' as const,
  risk: 'write' as const,
  agent: 'propose' as const,
  emits: [],
};
const createTicket = defineCommand({
  ...write,
  name: 'ticket_sample.create_ticket',
  input: z.strictObject(values),
  output: z.object({ ticketId: z.uuid() }),
  inverse: { kind: 'command', build: () => [] },
  handler: unused,
});
const updateTicket = defineCommand({
  ...write,
  name: 'ticket_sample.update_ticket',
  input: z.strictObject({
    ticketId: z.uuid(),
    ...values,
    subject: values.subject.optional(),
    stage: stage.optional(),
  }),
  output: z.object({ ticketId: z.uuid() }),
  inverse: { kind: 'command', build: () => [] },
  handler: unused,
});
const moveTicket = defineCommand({
  ...write,
  name: 'ticket_sample.move_ticket',
  input: z.object({
    ticketId: z.uuid(),
    stage,
    expectedStage: stage.optional(),
  }),
  output: z.object({ ticketId: z.uuid() }),
  inverse: { kind: 'command', build: () => [] },
  handler: unused,
});
const listTickets = defineCollectionQuery({
  name: 'ticket_sample.tickets',
  entity: 'ticket_sample.ticket',
  permission: 'ticket_sample.view',
  fields: [
    'subject',
    'phone',
    'email',
    'stage',
    'due_date',
    'note',
    'owner_member_id',
    'parent_id',
  ],
  filters: ['stage', 'owner_member_id'],
  sorts: ['subject'],
  defaultSort: { field: 'subject', dir: 'asc' },
  countsBy: ['stage'],
});
const bindings = {
  subject: 'subject',
  phone: 'phone',
  email: 'email',
  stage: 'stage',
  dueDate: 'due_date',
  note: 'note',
};
// ADR-024 §2 (C05-S19): the edit form never binds the column the board moves
// with; the stage changes only through the machine. Creating sets it.
const editBindings = Object.fromEntries(
  Object.entries(bindings).filter(([input]) => input !== 'stage'),
);
const base = {
  entity: 'ticket_sample.ticket',
  permission: 'ticket_sample.view',
} as const;
const view = { ...base, query: 'ticket_sample.tickets' } as const;
export const ticketModule = defineModule({
  id: 'ticket_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.items',
  dependsOn: {},
  permissions: [
    { key: 'ticket_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'ticket_sample.edit', labelKey: 'admin.demo.owner' },
  ],
  tables: {
    ticket: {
      labelKey: 'admin.demo.items',
      titleField: 'subject',
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        subject: { kind: 'text', labelKey: 'admin.demo.name', pii: true },
        phone: { kind: 'phone', labelKey: 'admin.demo.phone', pii: true },
        email: { kind: 'email', labelKey: 'admin.demo.email', pii: true },
        stage: {
          kind: 'enum',
          labelKey: 'admin.demo.status',
          enumValues: [...ticketStages],
        },
        due_date: { kind: 'date', labelKey: 'admin.demo.date' },
        note: { kind: 'longtext', labelKey: 'admin.demo.note' },
        owner_member_id: { kind: 'member', labelKey: 'admin.demo.person' },
        parent_id: {
          kind: 'ref',
          labelKey: 'admin.demo.link',
          ref: 'ticket_sample.ticket',
        },
      },
    },
  },
  stateMachines: { stage: ticketMachine },
  commands: [createTicket, updateTicket, moveTicket],
  queries: [listTickets],
  events: [],
  migrations: './migrations',
  admin: {
    views: [
      {
        ...view,
        kind: 'list',
        columns: ['subject', 'phone', 'stage', 'due_date', 'owner_member_id'],
        filters: ['stage', 'owner_member_id'],
      },
      {
        ...view,
        kind: 'detail',
        columns: [
          'subject',
          'phone',
          'email',
          'stage',
          'due_date',
          'note',
          'owner_member_id',
          'parent_id',
        ],
      },
      {
        ...base,
        kind: 'form',
        command: 'ticket_sample.create_ticket',
        fields: Object.keys(bindings),
        form: { mode: 'create', bindings, idOutput: 'ticketId' },
      },
      {
        ...view,
        kind: 'form',
        command: 'ticket_sample.update_ticket',
        fields: Object.keys(editBindings),
        form: {
          mode: 'edit',
          bindings: editBindings,
          idInput: 'ticketId',
          idOutput: 'ticketId',
        },
      },
      {
        ...view,
        kind: 'kanban',
        columns: ['subject', 'due_date', 'owner_member_id'],
        filters: ['stage', 'owner_member_id'],
        groupBy: 'stage',
        moveWith: 'stateMachine:stage',
      },
    ],
  },
});
/** The test composition point: platform modules plus the second fixture. */
export const secondRegistry = createModuleRegistry([
  ...platformModules,
  ticketModule,
]);
