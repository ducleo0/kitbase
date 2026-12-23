// C05-S11: board and state machine contract (ADR-019 §2, §6; ADR-009 §4) on a
// neutral fixture: validator, metadata per permission/configuration, hash.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  findTransition,
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/index.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import { boardModule, stageMachine } from './fixtures/board-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
const board = boardModule.admin.views[1] as View;
const actor = (...permissions: string[]) => ({
  kind: 'user' as const,
  accountId: crypto.randomUUID(),
  role: 'owner' as const,
  permissions: new Set(permissions),
});
const edge = stageMachine.transitions[0];
const withBoard = (patch: Partial<View>, manifest: object = {}) => ({
  ...boardModule,
  ...manifest,
  admin: { views: [boardModule.admin.views[0], { ...board, ...patch }] },
});
const withMachine = (patch: object, transitions?: object[]) =>
  withBoard(
    {},
    {
      stateMachines: {
        stage: {
          ...stageMachine,
          ...patch,
          ...(transitions ? { transitions } : {}),
        },
      },
    },
  );
const command = (
  name: string,
  input: z.ZodType,
  options: Partial<{
    sources: ('admin' | 'agent' | 'undo')[];
    visibility: 'public' | 'internal';
    inverse: boolean;
  }> = {},
) =>
  defineCommand({
    name,
    permission: 'stage_sample.edit',
    input,
    output: z.object({}),
    sources: options.sources ?? ['admin'],
    visibility: options.visibility ?? 'public',
    agent: 'forbidden',
    risk: 'write',
    emits: [],
    inverse:
      options.inverse === false
        ? { kind: 'none', reason: 'fixture' }
        : { kind: 'command', build: () => [] },
    handler: () => Promise.resolve({}),
  });
const moveInput = {
  cardId: z.uuid(),
  stage: z.string(),
  expectedStage: z.string().optional(),
};
const withCommand = (variant: ModuleManifest['commands'][number]) => [
  ...boardModule.commands,
  variant,
];
describe('board validator (ADR-019 §2, gate 3)', () => {
  it('registers the fixture board and its machine', () => {
    expect(() => createModuleRegistry([boardModule])).not.toThrow();
  });

  it.each([
    ['missing groupBy', withBoard({ groupBy: undefined })],
    ['non-enum groupBy', withBoard({ groupBy: 'title' })],
  ])('rejects a board with %s', (_name, manifest) => {
    expect(() => validateModuleManifest(manifest)).toThrow(/groupBy/);
  });

  it('requires the grouped column to be a filter of the board query', () => {
    const unfiltered = defineCollectionQuery({
      name: 'stage_sample.unfiltered',
      entity: 'stage_sample.card',
      permission: 'stage_sample.view',
      fields: ['title', 'stage'],
      countsBy: ['stage'],
    });
    expect(() =>
      validateModuleManifest({
        ...withBoard({ query: unfiltered.name, filters: [], columns: [] }),
        queries: [...boardModule.queries, unfiltered],
      }),
    ).toThrow(/groupBy.*filter/);
  });

  it('caps a board at 19 columns so one request carries 20 queries', () => {
    const values = Array.from({ length: 20 }, (_, i) => `s${String(i)}`);
    const tables = {
      card: {
        ...boardModule.tables.card,
        columns: {
          ...boardModule.tables.card.columns,
          stage: { kind: 'enum' as const, enumValues: values },
        },
      },
    };
    expect(() =>
      validateModuleManifest({ ...withBoard({ moveWith: undefined }), tables }),
    ).toThrow(/at most 19 columns/);
    expect(() =>
      validateModuleManifest({
        ...withBoard({ moveWith: undefined }),
        tables: {
          card: {
            ...tables.card,
            columns: {
              ...tables.card.columns,
              stage: { kind: 'enum' as const, enumValues: values.slice(1) },
            },
          },
        },
      }),
    ).not.toThrow();
  });

  it.each([
    ['not a machine', { transitions: 'nope' }, undefined, /stateMachines/],
    ['other entity', { entity: 'stage_sample.other' }, undefined, /entity/],
    ['other field', { field: 'title' }, undefined, /field/],
    ['same source and target', {}, [{ ...edge, to: edge.from }], /differ/],
    ['duplicate edge', {}, [edge, edge], /duplicate/],
    ['unknown state', {}, [{ ...edge, to: 'archived' }], /unknown enum/],
    [
      'command of another module',
      {},
      [{ ...edge, command: 'other.move' }],
      /command/,
    ],
    ['same input twice', {}, [{ ...edge, toInput: 'cardId' }], /distinct/],
    [
      'input that is not top-level',
      {},
      [{ ...edge, expectedFromInput: 'previous' }],
      /top-level/,
    ],
  ])('rejects a machine with %s', (_name, patch, transitions, pattern) => {
    expect(() =>
      validateModuleManifest(withMachine(patch, transitions)),
    ).toThrow(pattern);
  });

  it.each([
    [
      'internal',
      command('stage_sample.m1', z.object(moveInput), {
        visibility: 'internal',
      }),
      /public admin write/,
    ],
    [
      'without admin source',
      command('stage_sample.m2', z.object(moveInput), { sources: ['agent'] }),
      /public admin write/,
    ],
    [
      'without command inverse',
      command('stage_sample.m3', z.object(moveInput), { inverse: false }),
      /inverse/,
    ],
    [
      'with another required input',
      command('stage_sample.m4', z.object({ ...moveInput, note: z.string() })),
      /accept id, target and source only/,
    ],
    [
      'rejecting the target value',
      command(
        'stage_sample.m5',
        z.object({ ...moveInput, stage: z.enum(['todo']) }),
      ),
      /accept id, target and source only/,
    ],
    [
      'with a non-UUID id',
      command(
        'stage_sample.m6',
        z.object({ ...moveInput, cardId: z.string() }),
      ),
      /UUID/,
    ],
  ])('rejects a transition command %s', (_name, variant, pattern) => {
    expect(() =>
      validateModuleManifest({
        ...withMachine({}, [{ ...edge, command: variant.name }]),
        commands: withCommand(variant),
      }),
    ).toThrow(pattern);
  });

  it('requires the optional switch default to be boolean', () => {
    expect(() =>
      validateModuleManifest({
        ...withBoard({}),
        configDefaults: {
          stateMachines: { stage: { optional: { reopen: 'yes' } } },
        },
      }),
    ).toThrow(/optional\.reopen.*boolean/);
  });

  it('keeps an unreferenced legacy record inert', () => {
    expect(() =>
      validateModuleManifest({
        ...boardModule,
        stateMachines: {
          ...boardModule.stateMachines,
          legacy: { description: 'declaration only' },
        },
      }),
    ).not.toThrow();
  });

  it('decides allowed edges from the declared machine and config', () => {
    expect(
      findTransition(stageMachine, 'stage', 'todo', 'doing', {}),
    ).toBeTruthy();
    expect(
      findTransition(stageMachine, 'stage', 'todo', 'done', {}),
    ).toBeUndefined();
    expect(
      findTransition(stageMachine, 'stage', 'done', 'doing', {}),
    ).toBeUndefined();
    expect(
      findTransition(stageMachine, 'stage', 'done', 'doing', {
        stateMachines: { stage: { optional: { reopen: 'true' } } },
      }),
    ).toBeUndefined();
    expect(
      findTransition(stageMachine, 'stage', 'done', 'doing', {
        stateMachines: { stage: { optional: { reopen: true } } },
      }),
    ).toBeTruthy();
  });
});

describe('board metadata (ADR-019 §2)', () => {
  const project = (permissions: string[], config?: Record<string, unknown>) =>
    workspaceSchemaOutput.parse(
      workspaceSchema(
        [boardModule],
        actor(...permissions),
        new Map(config ? [['stage_sample', config]] : []),
      ),
    );
  const boardOf = (schema: ReturnType<typeof project>) =>
    schema.modules[0]?.views.find((view) => view.kind === 'kanban');

  it('gives columns in enum order and allowed transitions without the optional switch', () => {
    const view = boardOf(project(['stage_sample.view', 'stage_sample.edit']));
    expect(view).toMatchObject({
      query: 'stage_sample.cards',
      titleField: 'title',
      board: {
        field: 'stage',
        columns: [
          { value: 'todo', labelKey: 'stage_sample.card.stage.todo' },
          { value: 'doing', labelKey: 'stage_sample.card.stage.doing' },
          { value: 'review', labelKey: 'stage_sample.card.stage.review' },
          { value: 'done', labelKey: 'stage_sample.card.stage.done' },
        ],
      },
    });
    const transitions = view?.board?.transitions ?? [];
    expect(transitions.map((t) => `${t.from}>${t.to}`)).toEqual([
      'todo>doing',
      'doing>todo',
      'doing>review',
      'review>doing',
      'review>done',
    ]);
    expect(transitions[0]).toEqual({
      from: 'todo',
      to: 'doing',
      command: 'stage_sample.move_card',
      idInput: 'cardId',
      toInput: 'stage',
      expectedFromInput: 'expectedStage',
    });
  });

  it('adds an optional transition only when the effective config is true', () => {
    const on = boardOf(
      project(['stage_sample.view', 'stage_sample.edit'], {
        stateMachines: { stage: { optional: { reopen: true } } },
      }),
    );
    expect(
      on?.board?.transitions.some((t) => t.from === 'done' && t.to === 'doing'),
    ).toBe(true);
    const off = project(['stage_sample.view', 'stage_sample.edit'], {
      stateMachines: { stage: { optional: { reopen: false } } },
    });
    expect(
      boardOf(off)?.board?.transitions.some((t) => t.from === 'done'),
    ).toBe(false);
    expect(off.schemaHash).not.toBe(
      project(['stage_sample.view', 'stage_sample.edit'], {
        stateMachines: { stage: { optional: { reopen: true } } },
      }).schemaHash,
    );
  });

  it('keeps the columns for a reader but no transition (AC5)', () => {
    const view = boardOf(project(['stage_sample.view']));
    expect(view?.board?.columns).toHaveLength(4);
    expect(view?.board?.transitions).toEqual([]);
  });

  it('hides the board without its view permission', () => {
    expect(boardOf(project([]))).toBeUndefined();
  });
});

describe('contract hash (ADR-019 §6)', () => {
  it('includes the machine a board moves with', () => {
    const base = snapshotModule(boardModule).contractHash;
    const changed = snapshotModule({
      ...boardModule,
      stateMachines: {
        stage: {
          ...stageMachine,
          transitions: stageMachine.transitions.slice(1),
        },
      },
    }).contractHash;
    expect(changed).not.toBe(base);
  });

  it('leaves modules without a moving board unchanged', () => {
    const readOnly = {
      ...boardModule,
      admin: { views: [boardModule.admin.views[0]] },
    } as ModuleManifest;
    expect(
      snapshotModule({
        ...readOnly,
        stateMachines: { legacy: { description: 'inert' } },
      }).contractHash,
    ).toBe(snapshotModule(readOnly).contractHash);
  });
});
