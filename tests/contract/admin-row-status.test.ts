// C05-S19: a list declares `moveWith` so its status cell changes the state
// (ADR-024 §2, §7). Validator, metadata per permission/configuration and the
// contract classification on the neutral board fixture and on Công việc.
// The command a status cell sends is the board's: its refusals (edge not
// declared, stale source) and undo run on Postgres in
// admin-board-commands.test.ts and tasks.test.ts.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineCommand,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { compareVersions } from '../../packages/platform/registry/semver.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { boardModule, stageMachine } from './fixtures/board-module.js';
import { ticketModule } from './fixtures/ticket-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
const [listView, boardView] = boardModule.admin.views as unknown as [
  View,
  View,
];
const moving: View = { ...listView, moveWith: 'stateMachine:stage' };
/** The fixture with `views` instead of its list and board. */
const withViews = (...views: View[]): ModuleManifest => ({
  ...boardModule,
  admin: { views },
});
const listed = withViews(moving, boardView);
const actor = (...permissions: string[]) => ({
  kind: 'user' as const,
  accountId: crypto.randomUUID(),
  role: 'owner' as const,
  permissions: new Set(permissions),
});
const updateCard = defineCommand({
  name: 'stage_sample.update_card',
  permission: 'stage_sample.edit',
  input: z.object({
    cardId: z.uuid(),
    title: z.string().min(1).max(200).optional(),
    stage: z.string().optional(),
  }),
  output: z.object({ cardId: z.uuid() }),
  sources: ['admin'],
  visibility: 'public',
  agent: 'forbidden',
  risk: 'write',
  emits: [],
  inverse: { kind: 'command', build: () => [] },
  handler: () => Promise.resolve({ cardId: crypto.randomUUID() }),
});
const editForm = (bindings: Record<string, string>): View => ({
  entity: 'stage_sample.card',
  kind: 'form',
  permission: 'stage_sample.edit',
  query: 'stage_sample.cards',
  command: updateCard.name,
  fields: Object.keys(bindings),
  form: { mode: 'edit', bindings, idInput: 'cardId', idOutput: 'cardId' },
});
const withEdit = (bindings: Record<string, string>, ...views: View[]) => ({
  ...withViews(...views, editForm(bindings)),
  commands: [...boardModule.commands, updateCard],
});

describe('list moveWith validator (ADR-024 §2, AC2)', () => {
  it('accepts a list moving with the board machine, and alone', () => {
    expect(() => createModuleRegistry([listed])).not.toThrow();
    expect(() => validateModuleManifest(withViews(moving))).not.toThrow();
    expect(() =>
      validateModuleManifest(
        withViews({ ...moving, filters: [], columns: ['stage', 'title'] }),
      ),
    ).not.toThrow();
  });

  it('rejects a list whose columns miss the machine field', () => {
    expect(() =>
      validateModuleManifest(withViews({ ...moving, columns: ['title'] })),
    ).toThrow(/stateMachines\.stage\.field: must be a column of the list/);
  });

  it('rejects a machine of another entity, or none', () => {
    expect(() =>
      validateModuleManifest({
        ...withViews(moving),
        stateMachines: {
          stage: { ...stageMachine, entity: 'stage_sample.other' },
        },
      }),
    ).toThrow(/stateMachines\.stage\.entity: must match the list entity/);
    expect(() =>
      validateModuleManifest({
        ...withViews(moving),
        stateMachines: { stage: { description: 'inert' } },
      }),
    ).toThrow(/stateMachines\.stage: invalid state machine definition/);
  });

  it('applies the board edge rules to a list machine', () => {
    expect(() =>
      validateModuleManifest({
        ...withViews(moving),
        stateMachines: {
          stage: {
            ...stageMachine,
            transitions: [{ ...stageMachine.transitions[0], to: 'gone' }],
          },
        },
      }),
    ).toThrow(/transitions\.0\.to: unknown enum value/);
  });

  it('rejects an edit form bound to the column a list or board moves with', () => {
    // Control: the same form without the state column is valid.
    expect(() =>
      validateModuleManifest(withEdit({ title: 'title' }, moving)),
    ).not.toThrow();
    for (const views of [[moving], [listView, boardView]])
      expect(() =>
        validateModuleManifest(
          withEdit({ title: 'title', stage: 'stage' }, ...views),
        ),
      ).toThrow(
        /bindings\.stage: state machine field changes only through its transitions/,
      );
    // No view moves with the machine: the column is a plain enum.
    expect(() =>
      validateModuleManifest(
        withEdit({ title: 'title', stage: 'stage' }, listView),
      ),
    ).not.toThrow();
  });

  it('accepts Công việc with its list moving with the status machine', () => {
    const list = tasksManifest.admin.views.find((view) => view.kind === 'list');
    expect(list?.moveWith).toBe('stateMachine:status');
    expect(() =>
      createModuleRegistry([contactsManifest, tasksManifest]),
    ).not.toThrow();
  });
});

describe('list status metadata (ADR-024 §2, AC1, AC6)', () => {
  const project = (
    module: ModuleManifest,
    permissions: string[],
    config?: Record<string, unknown>,
  ) =>
    workspaceSchemaOutput.parse(
      workspaceSchema(
        [module],
        actor(...permissions),
        new Map(config ? [[module.id, config]] : []),
      ),
    );
  const listOf = (schema: ReturnType<typeof project>) =>
    schema.modules[0]?.views.find((view) => view.kind === 'list');
  const owner = ['stage_sample.view', 'stage_sample.edit'];

  it('gives the list the edges the actor may run, keyed by the machine field', () => {
    const board = listOf(project(listed, owner))?.board;
    expect(board?.field).toBe('stage');
    expect(board?.transitions.map((t) => `${t.from}>${t.to}`)).toEqual([
      'todo>doing',
      'doing>todo',
      'doing>review',
      'review>doing',
      'review>done',
    ]);
    expect(board?.transitions[0]).toEqual({
      from: 'todo',
      to: 'doing',
      command: 'stage_sample.move_card',
      idInput: 'cardId',
      toInput: 'stage',
      expectedFromInput: 'expectedStage',
    });
  });

  it('adds an optional edge only when the effective config turns it on', () => {
    const on = listOf(
      project(listed, owner, {
        stateMachines: { stage: { optional: { reopen: true } } },
      }),
    )?.board;
    expect(on?.transitions.some((t) => t.from === 'done')).toBe(true);
  });

  it('gives a reader no edge, so the cell stays read-only', () => {
    expect(
      listOf(project(listed, ['stage_sample.view']))?.board?.transitions,
    ).toEqual([]);
  });

  it('gives a list without moveWith no status metadata (AC6)', () => {
    expect(listOf(project(boardModule, owner))?.board).toBeUndefined();
  });

  it('keeps an edge that opens an action form, with its key (ADR-026 §6.3)', () => {
    const views = ticketModule.admin.views as unknown as View[];
    const tickets: ModuleManifest = {
      ...ticketModule,
      admin: {
        views: views.map((view) =>
          view.kind === 'list'
            ? { ...view, moveWith: 'stateMachine:ticket_flow' }
            : view,
        ),
      },
    };
    expect(() => validateModuleManifest(tickets)).not.toThrow();
    const board = listOf(
      project(tickets, [
        'ticket_sample.view',
        'ticket_sample.edit',
        'ticket_sample.void',
      ]),
    )?.board;
    expect(board?.field).toBe('state');
    expect(
      board?.transitions.map((t) => [t.from, t.to, t.form ?? null]),
    ).toEqual([
      ['open', 'sent', 'send'],
      ['sent', 'done', null],
    ]);
  });
});

describe('list moveWith contract (ADR-024 §2, AC5; #198)', () => {
  const change = (before: ModuleManifest, after: ModuleManifest) =>
    contractChange(snapshotModule(before), snapshotModule(after));

  it('keeps the hash of a module whose lists do not move', () => {
    expect(snapshotModule(boardModule).contractHash).toBe(
      snapshotModule(withViews(listView, boardView)).contractHash,
    );
    expect(snapshotModule(listed).contractHash).not.toBe(
      snapshotModule(boardModule).contractHash,
    );
  });

  it('classifies adding a list moveWith as minor', () => {
    expect(change(boardModule, listed)).toBe('minor');
    // The machine enters the contract with the list when no board has it.
    expect(change(withViews(listView), withViews(moving))).toBe('minor');
  });

  it.each<[string, ModuleManifest]>([
    ['list moveWith removed', boardModule],
    [
      'list query changed',
      withViews({ ...moving, query: 'stage_sample.other' }, boardView),
    ],
    [
      'list moveWith changed',
      {
        ...withViews({ ...moving, moveWith: 'stateMachine:lane' }, boardView),
        stateMachines: { stage: stageMachine, lane: stageMachine },
      },
    ],
    [
      'list entity changed',
      withViews({ ...moving, entity: 'stage_sample.other' }, boardView),
    ],
  ])('classifies %s as major', (_name, after) => {
    expect(change(listed, after)).toBe('major');
  });

  it('classifies dropping the only list that moves as major', () => {
    // Its machine leaves the contract with it.
    expect(change(withViews(moving), withViews(listView))).toBe('major');
  });

  it('classifies Công việc 4.6.0 as a minor change of 4.5.0', () => {
    const before: ModuleManifest = {
      ...tasksManifest,
      version: '4.5.0',
      admin: {
        ...tasksManifest.admin,
        views: tasksManifest.admin.views.map((view) =>
          view.kind === 'list' ? { ...view, moveWith: undefined } : view,
        ),
      },
    };
    // 4.6.0 introduced the list `moveWith`; later minors (4.7.0, C16-S04)
    // keep it, so pin the floor rather than the exact release.
    expect(
      compareVersions(tasksManifest.version, '4.6.0'),
    ).toBeGreaterThanOrEqual(0);
    expect(change(before, tasksManifest)).toBe('minor');
  });
});
