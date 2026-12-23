// C05-S11: neutral fixture module with a board and a declared state machine
// (ADR-019 §2). Its move command re-checks the edge from the same definition
// the manifest declares, the expected source and the effective configuration.
import { sql } from 'kysely';
import { z } from 'zod';
import {
  defineCollectionQuery,
  defineCommand,
  defineModule,
  defineStateMachine,
  findTransition,
  type CommandContext,
} from '../../../packages/sdk/src/index.js';

export const stages = ['todo', 'doing', 'review', 'done'] as const;
const stage = z.enum(stages);
const edge = (from: string, to: string, optional?: string) => ({
  from,
  to,
  command: 'stage_sample.move_card',
  idInput: 'cardId',
  toInput: 'stage',
  expectedFromInput: 'expectedStage',
  ...(optional ? { optional } : {}),
});
export const stageMachine = defineStateMachine({
  entity: 'stage_sample.card',
  field: 'stage',
  transitions: [
    edge('todo', 'doing'),
    edge('doing', 'todo'),
    edge('doing', 'review'),
    edge('review', 'doing'),
    edge('review', 'done'),
    // Off by default; a workspace overlay turns it on.
    edge('done', 'doing', 'reopen'),
  ],
});

type Context = CommandContext<unknown>;
const createCard = defineCommand({
  name: 'stage_sample.create_card',
  permission: 'stage_sample.edit',
  input: z.object({ title: z.string().min(1).max(200), stage: stage }),
  output: z.object({ cardId: z.uuid() }),
  sources: ['admin'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: [],
  audit: { output: ['cardId'] },
  inverse: { kind: 'none', reason: 'fixture seed' },
  async handler(ctx: Context, input) {
    const cardId = ctx.newId();
    await sql`insert into stage_sample.card(workspace_id,id,title,stage,created_at) values (${ctx.workspaceId},${cardId},${input.title},${input.stage},${ctx.now()})`.execute(
      ctx.db,
    );
    return { cardId };
  },
});
async function lockCard(ctx: Context, cardId: string) {
  return (
    await sql<{
      stage: string;
    }>`select stage from stage_sample.card where workspace_id=${ctx.workspaceId} and id=${cardId} for update`.execute(
      ctx.db,
    )
  ).rows[0];
}
const moveCard = defineCommand({
  name: 'stage_sample.move_card',
  permission: 'stage_sample.edit',
  input: z.object({
    cardId: z.uuid(),
    stage,
    // Optional for older callers; the admin always sends it (ADR-019 §2).
    expectedStage: stage.optional(),
  }),
  output: z.object({ cardId: z.uuid(), from: stage }),
  sources: ['admin', 'agent'],
  visibility: 'public',
  risk: 'write',
  agent: 'propose',
  emits: ['stage_sample.card_moved'],
  audit: {
    input: ['cardId', 'stage', 'expectedStage'],
    output: ['cardId', 'from'],
  },
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: 'stage_sample.restore_stage',
        input: { cardId: output.cardId, stage: output.from },
      },
    ],
  },
  async handler(ctx: Context, input) {
    const current = await lockCard(ctx, input.cardId);
    if (!current) return ctx.reject('stage_sample.card_not_found', ['cardId']);
    if (
      input.expectedStage !== undefined &&
      current.stage !== input.expectedStage
    )
      return ctx.reject('stage_sample.stale_stage', ['expectedStage']);
    if (
      !findTransition(
        stageMachine,
        'stage',
        current.stage,
        input.stage,
        await ctx.config(),
      )
    )
      return ctx.reject('stage_sample.transition_not_allowed', ['stage']);
    await sql`update stage_sample.card set stage=${input.stage} where workspace_id=${ctx.workspaceId} and id=${input.cardId}`.execute(
      ctx.db,
    );
    ctx.emit(
      'stage_sample.card_moved',
      { cardId: input.cardId, from: current.stage, to: input.stage },
      { type: 'card', id: input.cardId },
    );
    return { cardId: input.cardId, from: stage.parse(current.stage) };
  },
});
const restoreStage = defineCommand({
  name: 'stage_sample.restore_stage',
  permission: 'stage_sample.edit',
  input: z.object({ cardId: z.uuid(), stage }),
  output: z.object({ cardId: z.uuid(), from: stage }),
  sources: ['undo'],
  visibility: 'internal',
  risk: 'write',
  agent: 'forbidden',
  emits: ['stage_sample.card_moved'],
  inverse: {
    kind: 'command',
    build: ({ output }) => [
      {
        name: 'stage_sample.restore_stage',
        input: { cardId: output.cardId, stage: output.from },
      },
    ],
  },
  async handler(ctx: Context, input) {
    const current = await lockCard(ctx, input.cardId);
    if (!current) return ctx.reject('stage_sample.card_not_found', ['cardId']);
    await sql`update stage_sample.card set stage=${input.stage} where workspace_id=${ctx.workspaceId} and id=${input.cardId}`.execute(
      ctx.db,
    );
    ctx.emit(
      'stage_sample.card_moved',
      { cardId: input.cardId, from: current.stage, to: input.stage },
      { type: 'card', id: input.cardId },
    );
    return { cardId: input.cardId, from: stage.parse(current.stage) };
  },
});
export const listCards = defineCollectionQuery({
  name: 'stage_sample.cards',
  entity: 'stage_sample.card',
  permission: 'stage_sample.view',
  fields: ['title', 'stage', 'created_at'],
  filters: ['stage'],
  sorts: ['title'],
  defaultSort: { field: 'title', dir: 'asc' },
  countsBy: ['stage'],
});
export const boardCommands = [createCard, moveCard, restoreStage] as const;
export const boardModule = defineModule({
  id: 'stage_sample',
  version: '1.0.0',
  labelKey: 'admin.demo.items',
  dependsOn: {},
  permissions: [
    { key: 'stage_sample.view', labelKey: 'admin.demo.reader' },
    { key: 'stage_sample.edit', labelKey: 'admin.demo.owner' },
  ],
  configDefaults: { stateMachines: { stage: { optional: { reopen: false } } } },
  tables: {
    card: {
      labelKey: 'admin.demo.items',
      titleField: 'title',
      aggregateRoot: true,
      columns: {
        workspace_id: { kind: 'id' },
        id: { kind: 'id' },
        title: { kind: 'text', labelKey: 'admin.demo.name', pii: true },
        stage: {
          kind: 'enum',
          labelKey: 'admin.demo.status',
          enumValues: [...stages],
        },
        created_at: { kind: 'datetime', readOnly: true },
      },
    },
  },
  stateMachines: { stage: stageMachine },
  commands: [...boardCommands],
  queries: [listCards],
  events: [
    {
      type: 'stage_sample.card_moved',
      version: 1,
      aggregateType: 'card',
      payload: z.object({ cardId: z.uuid(), from: z.string(), to: z.string() }),
    },
  ],
  migrations: './migrations',
  admin: {
    views: [
      {
        entity: 'stage_sample.card',
        kind: 'list',
        permission: 'stage_sample.view',
        query: 'stage_sample.cards',
        columns: ['title', 'stage'],
        filters: ['stage'],
      },
      {
        entity: 'stage_sample.card',
        kind: 'kanban',
        permission: 'stage_sample.view',
        query: 'stage_sample.cards',
        columns: ['title', 'created_at'],
        filters: ['stage'],
        groupBy: 'stage',
        moveWith: 'stateMachine:stage',
      },
    ],
  },
});
export const boardMigrations = new URL('./module-board/', import.meta.url);
