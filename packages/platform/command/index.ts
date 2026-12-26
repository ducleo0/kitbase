import { journalFields } from './journal.js';
import { collectionLookup } from '../query/collection.js';
import type { CollectionContext, NestedQuery } from '../../sdk/src/query.js';
import { nestedQuery } from '../query/nested.js';
import {
  type ActorNameResolver,
  parseHistoryInput,
  readHistory,
  readHistoryDetail,
} from './history.js';
import { previewFingerprint } from './preview.js';
import { Rejection } from './rejection.js';
import { checkUndo, loadUndo, UndoRejection, type UndoItem } from './undo.js';
import { runCommandHandler } from '../effects/index.js';
import { readModuleConfigs } from '../registry/configuration.js';
import {
  readActiveCustomFields,
  readRelationCustomFields,
} from '../fields/commands.js';
import {
  applyCustomPatch,
  customValueCodes,
  restoredRelationAttachments,
  validateCustomPatch,
  type RelationAttachment,
} from '../fields/values.js';
import { relationTargetOf } from '../fields/relation.js';
import { createHash, randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { sql, type Transaction } from 'kysely';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import {
  commandActorSchema,
  isRegisteredCommand,
  type AgentCommandBus,
  sourceSchema,
  type AggregateRef,
  type ApplyResult,
  type CommandBatch,
  type CommandContext,
  type ChangeSet,
  type ChangeSetPreview,
  type DryRunResult,
  type ChangeSetApplyResult,
  type UserActor,
  type RegisteredCommand,
  type RejectionDetails,
  type NestedRun,
  type RowChange,
  type Source,
} from '../../sdk/src/index.js';
import type { Tenancy } from '../tenancy/index.js';
import type { ModuleManifest, ModuleQuery } from '../../sdk/src/module.js';
export { defineCommand } from '../../sdk/src/index.js';
export type {
  AgentCommandBus,
  ApplyResult,
  CommandActor,
  CommandBatch,
  CommandContext,
  RegisteredCommand,
  UserActor,
  ChangeSet,
  ChangeSetPreview,
  DryRunResult,
  ChangeSetApplyResult,
} from '../../sdk/src/index.js';

interface DryRunState {
  undoAuthorized?: boolean;
  allocations: string[];
  replay: boolean;
  preview: ChangeSetPreview;
  current: number;
  apply?: ChangeSet;
  replacement?: ChangeSet;
}
class PreviewRollback extends Error {}
const emptyPreview = (): ChangeSetPreview => ({
  results: [],
  changes: [],
  events: [],
  followUps: [],
  irreversible: [],
});
const encode = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item instanceof Set ? [...item] : item,
  );

const callSchema = z
  .object({
    ref: z
      .string()
      .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/)
      .optional(),
    name: z.string().min(1),
    input: z.json(),
  })
  .strict();
const batchSchema = z
  .object({
    workspaceId: z.uuid(),
    actor: commandActorSchema,
    source: sourceSchema,
    commands: z.array(callSchema).min(1).max(500),
    idempotencyKey: z.string().min(1).max(200),
  })
  .strict();
const eventSchema = z.object({
  type: z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/),
  version: z.number().int().positive(),
  payload: z.instanceof(z.ZodType),
  aggregateType: z.string().min(1),
});
export interface EventDefinition {
  type: string;
  version: number;
  payload: z.ZodType;
  aggregateType: string;
}
export interface AggregateDefinition {
  type: string;
  table: string;
  idColumn?: string;
}
export interface CommandBusOptions<Database> {
  registry?: { list(): readonly ModuleManifest[] };
  tenancy: Pick<Tenancy<Database>, 'withWorkspace'>;
  // C02 supplies only the installed module contracts for this workspace.
  commands: (workspaceId: string) => readonly RegisteredCommand<Database>[];
  events?: readonly EventDefinition[];
  aggregates?: readonly AggregateDefinition[];
  connectorCommands?: Readonly<Record<string, readonly string[]>>;
  // Display names of this workspace's members for the history view.
  actorNames?: ActorNameResolver<Database>;
  // Composition supplies the workspace lifecycle gate; called inside the business transaction.
  moduleAccess?: (
    db: Transaction<Database>,
    workspaceId: string,
    name: string,
  ) => Promise<boolean>;
  queryAccess?: (
    db: Transaction<Database>,
    workspaceId: string,
    query: ModuleQuery,
  ) => Promise<boolean>;
}
const inputField = /^[A-Za-z][A-Za-z0-9_]*$/;
// ADR-026 §6.5: `<lines>.<index>` or `<lines>.<index>.<input>`, never deeper.
const linePath =
  /^[A-Za-z][A-Za-z0-9_]*\.(?:0|[1-9][0-9]*)(?:\.[A-Za-z][A-Za-z0-9_]*)?$/;
const fieldPath = (field: string) =>
  inputField.test(field) || linePath.test(field);
const rejectionCode = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
/**
 * ADR-002 §11, ADR-019 §4: a schema rejection keeps `command.invalid_input`
 * and its paths; a top-level input whose failing checks carry a copy
 * key of the command's own module (e.g. a refine message) is mapped to the
 * first such key so admin and agent say the same sentence. Other messages (zod
 * defaults, other namespaces, anything not shaped like a key) are dropped, so
 * no input value can leak through.
 */
export function schemaFieldCodes(
  commandName: string,
  issues: z.ZodError['issues'],
): Record<string, string> | undefined {
  const prefix = `${commandName.split('.')[0] ?? ''}.`;
  const codes: Record<string, string> = {};
  for (const issue of issues) {
    if (!rejectionCode.test(issue.message) || !issue.message.startsWith(prefix))
      continue;
    const [field, index, element] = issue.path;
    if (typeof field !== 'string' || !inputField.test(field)) continue;
    if (!Object.hasOwn(codes, field)) codes[field] = issue.message;
    // ADR-026 §6.5: line-level keys too, at most `<lines>.<i>.<input>`.
    if (typeof index !== 'number' || !Number.isInteger(index)) continue;
    const line =
      typeof element === 'string' && inputField.test(element)
        ? `${field}.${String(index)}.${element}`
        : `${field}.${String(index)}`;
    if (!Object.hasOwn(codes, line)) codes[line] = issue.message;
  }
  return Object.keys(codes).length ? codes : undefined;
}
const legacyReference =
  /^([a-z][a-z0-9_]*\.[a-z][a-z0-9_]*)\/([0-9a-fA-F-]{36})$/;
/**
 * ADR-019 §4: typed field/reference details, plus the legacy
 * `[field, '<entity>/<uuid>']` paths form. A reference must point to a table of
 * the rejecting module or of one of its declared dependencies; otherwise only
 * the original paths are kept.
 */
export function rejectionFieldDetails(
  commandName: string,
  modules: readonly ModuleManifest[],
  paths: string[] | undefined,
  details?: Omit<RejectionDetails, 'paths'>,
): Pick<RejectionDetails, 'field' | 'reference'> {
  const owner = modules.find(
    (module) => module.id === commandName.split('.')[0],
  );
  const allowed = (entity: string) =>
    !!owner &&
    [owner.id, ...Object.keys(owner.dependsOn)].some((id) => {
      const module = modules.find((candidate) => candidate.id === id);
      return (
        !!module &&
        entity.startsWith(`${id}.`) &&
        Object.hasOwn(module.tables, entity.slice(id.length + 1))
      );
    });
  const checked = (
    field: string | undefined,
    reference: { entity: string; id: string } | undefined,
    // Line paths come only as a typed field (ADR-026 §6.5), not legacy paths.
    accept: (field: string) => boolean = inputField.test.bind(inputField),
  ) =>
    field && accept(field)
      ? {
          field,
          ...(reference &&
          allowed(reference.entity) &&
          z.uuid().safeParse(reference.id).success
            ? { reference: { entity: reference.entity, id: reference.id } }
            : {}),
        }
      : {};
  if (details?.field)
    return checked(details.field, details.reference, fieldPath);
  const legacy =
    paths?.length === 2 ? legacyReference.exec(paths[1] ?? '') : null;
  if (legacy?.[1] && legacy[2])
    return checked(paths?.[0], { entity: legacy[1], id: legacy[2] });
  return {};
}
const rejectionDetails = (
  error: Rejection | UndoRejection,
): { details?: RejectionDetails } => {
  const details: RejectionDetails = {
    ...(error.paths ? { paths: error.paths } : {}),
    ...(error instanceof Rejection && error.referencedBy
      ? { referencedBy: error.referencedBy }
      : {}),
    ...(error instanceof Rejection && error.field
      ? { field: error.field }
      : {}),
    ...(error instanceof Rejection && error.reference
      ? { reference: error.reference }
      : {}),
    ...(error instanceof Rejection && error.fieldCodes
      ? { fieldCodes: error.fieldCodes }
      : {}),
  };
  return Object.keys(details).length ? { details } : {};
};
const canonical = (value: unknown): string => {
  if (value instanceof Set) return canonical([...value].sort());
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
};
function resolveRefs(value: unknown, outputs: Map<string, unknown>): unknown {
  if (Array.isArray(value))
    return value.map((item) => resolveRefs(item, outputs));
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  if ('$ref' in value) {
    if (entries.length !== 1 || typeof value.$ref !== 'string')
      throw new Rejection('command.invalid_reference');
    const [ref, ...path] = value.$ref.split('.');
    if (!ref || !outputs.has(ref))
      throw new Rejection('command.invalid_reference');
    let current: unknown = outputs.get(ref);
    for (const key of path) {
      if (
        ['__proto__', 'prototype', 'constructor'].includes(key) ||
        current === null ||
        typeof current !== 'object' ||
        !Object.hasOwn(current, key)
      )
        throw new Rejection('command.invalid_reference');
      current = Reflect.get(current, key);
    }
    if (current === undefined) throw new Rejection('command.invalid_reference');
    return current;
  }
  return Object.fromEntries(
    entries.map(([key, item]) => [key, resolveRefs(item, outputs)]),
  );
}
function databaseCode(error: unknown): string | undefined {
  if (error === null || typeof error !== 'object') return undefined;
  if ('code' in error && typeof error.code === 'string') return error.code;
  return 'cause' in error ? databaseCode(error.cause) : undefined;
}
const documentSeries = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const documentPrefix = /^[A-Z]{1,5}$/;
/** ADR-026 §4: `prefix` + the number padded to at least 6 digits. */
export function documentNumber(
  prefix: string,
  value: number | bigint | string,
) {
  return `${prefix}${String(value).padStart(6, '0')}`;
}
/**
 * ADR-002 §3 authorization of one command for the batch actor and source.
 * Also applied to a nested call made with `checkPermission` (ADR-026 §3.4).
 */
function permitted<Database>(
  command: RegisteredCommand<Database>,
  actor: CommandBatch['actor'],
  source: Source,
  previewOnly: boolean,
): boolean {
  if (command.permission === 'account')
    return actor.kind === 'account' && source.kind === 'admin';
  if (command.permission === 'public')
    return actor.kind === 'customer' && source.kind === 'storefront';
  if (actor.kind === 'user')
    return (
      ['admin', 'undo', ...(previewOnly ? ['agent'] : [])].includes(
        source.kind,
      ) && actor.permissions.has(command.permission)
    );
  return (
    actor.kind === 'system' &&
    ['rule', 'connector', 'system'].includes(source.kind)
  );
}
/**
 * ADR-026 §3.2: the inverse batch of a run. A `caller` command's inverse is
 * built by the command that called it, which receives its nested runs in
 * execution order; other commands keep building their own (ADR-002 §8).
 */
export function inverseCalls<Database>(
  items: readonly UndoItem[],
  changes: readonly (RowChange & { itemId: string })[],
  registry: ReadonlyMap<string, RegisteredCommand<Database>>,
): CommandBatch['commands'] {
  const own = (id: string): RowChange[] =>
    changes
      .filter((change) => change.itemId === id)
      .map((change) => ({
        table: change.table,
        rowId: change.rowId,
        op: change.op,
        ...(change.before ? { before: change.before } : {}),
        ...(change.after ? { after: change.after } : {}),
      }));
  const parents = new Map(items.map((item) => [item.id, item.parent_item_id]));
  const within = (item: UndoItem, ancestor: string) => {
    for (
      let parent = item.parent_item_id;
      parent;
      parent = parents.get(parent) ?? null
    )
      if (parent === ancestor) return true;
    return false;
  };
  // History items arrive newest first; nested runs are listed oldest first.
  const chronological = [...items].reverse();
  const commands: CommandBatch['commands'] = [];
  for (const item of items) {
    const command = registry.get(item.name);
    if (item.inverse_reason) throw new UndoRejection(item.inverse_reason);
    if (!command) throw new UndoRejection('command.not_available');
    if (command.inverse.kind === 'none')
      throw new UndoRejection(command.inverse.reason);
    if (command.inverse.kind === 'caller') {
      if (item.depth === 0)
        throw new UndoRejection('command.caller_at_top_level');
      continue;
    }
    const nested: NestedRun[] = chronological
      .filter((candidate) => within(candidate, item.id))
      .map((candidate) => ({
        name: candidate.name,
        depth: candidate.depth - item.depth,
        input: candidate.input,
        output: candidate.output,
        changes: own(candidate.id),
      }));
    commands.push(
      ...command.buildInverse({
        input: item.input,
        output: item.output,
        changes: own(item.id),
        nested,
      }),
    );
  }
  return commands;
}
export class CommandBus<Database> {
  private readonly events = new Map<string, EventDefinition>();
  private readonly aggregates = new Map<string, AggregateDefinition>();
  constructor(private readonly options: CommandBusOptions<Database>) {
    for (const event of options.events ?? []) {
      eventSchema.parse(event);
      if (this.events.has(event.type)) throw new Error('Duplicate event');
      this.events.set(event.type, Object.freeze({ ...event }));
    }
    for (const aggregate of options.aggregates ?? []) {
      if (
        !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(aggregate.table) ||
        !/^[a-z][a-z0-9_]*$/.test(aggregate.idColumn ?? 'id') ||
        this.aggregates.has(aggregate.type)
      )
        throw new Error('Invalid aggregate');
      this.aggregates.set(aggregate.type, Object.freeze({ ...aggregate }));
    }
  }
  /** Manifest columns of `<module>.<table>` carrying one of the flags. */
  private machineColumns(
    table: string,
    flags: readonly ('derived' | 'autoNumber')[],
  ): ReadonlySet<string> {
    const [owner, name] = table.split('.');
    const columns =
      this.options.registry?.list().find((module) => module.id === owner)
        ?.tables[name ?? '']?.columns ?? {};
    return new Set(
      Object.entries(columns)
        .filter(([, column]) => flags.some((flag) => column[flag]))
        .map(([field]) => field),
    );
  }
  // ADR-026 §3.1: undo conflicts skip derived totals.
  private readonly undoIgnored = (table: string) =>
    this.machineColumns(table, ['derived']);
  // ADR-026 Q2 (a), §4: approval ignores derived totals and issued numbers.
  private fingerprint(preview: ChangeSetPreview): string {
    return previewFingerprint(preview, (table) =>
      this.machineColumns(table, ['derived', 'autoNumber']),
    );
  }
  forAgent(): AgentCommandBus {
    return Object.freeze({
      undo: (workspaceId: string, actor: UserActor, runId: string) =>
        this.undo(workspaceId, actor, runId),
      dryRun: (batch: CommandBatch) =>
        this.dryRun({ ...batch, source: { kind: 'agent' } }),
    });
  }
  async applyDirect(
    input: CommandBatch,
    // Platform consumer only; not part of the SDK command bus capability.
    subscriberTransaction?: {
      db: Transaction<Database>;
      workspaceId: string;
      subscriberId: string;
    },
  ): Promise<ApplyResult> {
    if (
      subscriberTransaction &&
      (input.workspaceId !== subscriberTransaction.workspaceId ||
        input.source.kind !== 'system' ||
        input.source.job !== `subscriber:${subscriberTransaction.subscriberId}`)
    )
      return { status: 'rejected', code: 'command.source_forbidden' };
    return this.runBatch(input, undefined, subscriberTransaction?.db);
  }
  async dryRun(input: CommandBatch): Promise<DryRunResult> {
    return this.createDraft(input);
  }
  async undo(
    workspaceId: string,
    actor: UserActor,
    runId: string,
  ): Promise<DryRunResult | ApplyResult> {
    if (
      !z.uuid().safeParse(workspaceId).success ||
      !z.uuid().safeParse(runId).success ||
      !commandActorSchema.safeParse(actor).success
    )
      return { status: 'rejected', code: 'command.invalid_input' };
    try {
      const history = await this.options.tenancy.withWorkspace(
        workspaceId,
        actor,
        (tx) => checkUndo(tx, workspaceId, actor, runId, this.undoIgnored),
      );
      if (history.run.undone_by_run_id)
        return {
          status: 'applied',
          runId: history.run.undone_by_run_id,
          outputs: [],
          replayed: true,
        };
      const registry = new Map(
        this.options
          .commands(workspaceId)
          .map((command) => [command.name, command]),
      );
      const commands = inverseCalls(
        history.items,
        history.changes.map((change) => ({
          itemId: change.command_run_item_id,
          table: change.table_name,
          rowId: change.row_id,
          op: change.op,
          ...(change.before ? { before: change.before } : {}),
          ...(change.after ? { after: change.after } : {}),
        })),
        registry,
      );
      return await this.createDraft(
        {
          workspaceId,
          actor,
          source: { kind: 'undo', runId },
          commands,
          idempotencyKey: `undo:${runId}`,
        },
        true,
      );
    } catch (error) {
      if (error instanceof UndoRejection)
        return {
          status: 'rejected',
          code: error.code,
          ...(error.paths ? { details: { paths: error.paths } } : {}),
        };
      return { status: 'failed', code: 'command.failed', traceId: runId };
    }
  }
  async getRun(workspaceId: string, actor: UserActor, runId: string) {
    if (
      !z.uuid().safeParse(workspaceId).success ||
      !z.uuid().safeParse(runId).success
    )
      return null;
    try {
      return await this.options.tenancy.withWorkspace(
        workspaceId,
        actor,
        async (tx) => {
          await loadUndo(tx, workspaceId, actor, runId);
          const {
            rows: [run],
          } = await sql<{
            id: string;
            undo_of_run_id: string | null;
            undone_by_run_id: string | null;
          }>`select id,undo_of_run_id,undone_by_run_id from platform.command_run where workspace_id=${workspaceId} and id=${runId}`.execute(
            tx,
          );
          return run ?? null;
        },
      );
    } catch {
      return null;
    }
  }
  async listHistory(
    workspaceId: string,
    actor: UserActor,
    input: unknown = {},
  ) {
    if (!actor.permissions.has('commands.view_history'))
      throw new Error('workspace.forbidden');
    const parsed = parseHistoryInput(input);
    return this.options.tenancy.withWorkspace(workspaceId, actor, (tx) =>
      readHistory(tx, workspaceId, parsed, this.options.actorNames),
    );
  }
  async getHistoryRun(workspaceId: string, actor: UserActor, runId: string) {
    if (!actor.permissions.has('commands.view_history'))
      throw new Error('workspace.forbidden');
    const run = await this.options.tenancy.withWorkspace(
      workspaceId,
      actor,
      (tx) =>
        readHistoryDetail(tx, workspaceId, runId, this.options.actorNames),
    );
    if (!run) return null;
    // Follow-up resources have their own access checks, independent of history.
    if (
      run.changeset_id &&
      !(await this.getChangeSet(workspaceId, actor, run.changeset_id))
    )
      run.changeset_id = null;
    return run;
  }
  private async createDraft(
    input: CommandBatch,
    undoAuthorized = false,
  ): Promise<DryRunResult> {
    const parsed = batchSchema.safeParse(input);
    if (!parsed.success)
      return { status: 'rejected', code: 'command.invalid_input' };
    const batch = parsed.data;
    const state: DryRunState = {
      undoAuthorized,
      allocations: [],
      replay: false,
      preview: emptyPreview(),
      current: 0,
    };
    const result = await this.runBatch(batch, state);
    if (
      result.status === 'failed' ||
      (batch.source.kind === 'undo' && result.status === 'rejected')
    )
      return result;
    const createdAt = new Date();
    const draft: ChangeSet = {
      id: uuidv7(),
      workspaceId: batch.workspaceId,
      status: 'draft',
      batch,
      idAllocations: state.allocations,
      preview: state.preview,
      fingerprint: this.fingerprint(state.preview),
      createdBy: batch.actor,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + 7 * 86400000),
    };
    try {
      await this.options.tenancy.withWorkspace(
        batch.workspaceId,
        batch.actor,
        async (tx) => {
          await sql`insert into platform.changeset(workspace_id,id,status,batch,id_allocations,preview,fingerprint,created_by,created_at,expires_at) values (${draft.workspaceId},${draft.id},${draft.status},${encode(batch)}::jsonb,${encode(draft.idAllocations)}::jsonb,${encode(draft.preview)}::jsonb,${draft.fingerprint},${encode(draft.createdBy)}::jsonb,${draft.createdAt},${draft.expiresAt})`.execute(
            tx,
          );
        },
      );
      return draft;
    } catch {
      return { status: 'failed', code: 'command.failed', traceId: draft.id };
    }
  }
  async getChangeSet(
    workspaceId: string,
    actor: UserActor,
    id: string,
  ): Promise<ChangeSet | null> {
    if (
      !z.uuid().safeParse(id).success ||
      !z.uuid().safeParse(workspaceId).success
    )
      return null;
    return this.options.tenancy.withWorkspace(
      workspaceId,
      actor,
      async (tx) => {
        const result = await sql<{
          id: string;
          workspace_id: string;
          status: ChangeSet['status'];
          batch: CommandBatch;
          id_allocations: string[];
          preview: ChangeSetPreview;
          fingerprint: string;
          created_by: CommandBatch['actor'];
          created_at: Date;
          expires_at: Date;
        }>`select * from platform.changeset where workspace_id=${workspaceId} and id=${id}`.execute(
          tx,
        );
        const row = result.rows[0];
        if (!row) return null;
        const restoreActor = (saved: CommandBatch['actor']) =>
          commandActorSchema.parse(
            saved.kind === 'user'
              ? { ...saved, permissions: new Set(saved.permissions) }
              : saved,
          );
        return {
          id: row.id,
          workspaceId: row.workspace_id,
          status:
            row.status === 'draft' && row.expires_at <= new Date()
              ? 'expired'
              : row.status,
          batch: { ...row.batch, actor: restoreActor(row.batch.actor) },
          idAllocations: row.id_allocations,
          preview: row.preview,
          fingerprint: row.fingerprint,
          createdBy: restoreActor(row.created_by),
          createdAt: row.created_at,
          expiresAt: row.expires_at,
        };
      },
    );
  }
  async replayChangeSet(
    workspaceId: string,
    actor: UserActor,
    id: string,
  ): Promise<DryRunResult | null> {
    const draft = await this.getChangeSet(workspaceId, actor, id);
    if (!draft) return null;
    if (draft.status !== 'draft')
      return { status: 'rejected', code: 'command.draft_expired' };
    const state: DryRunState = {
      undoAuthorized: draft.batch.source.kind === 'undo',
      allocations: [...draft.idAllocations],
      replay: true,
      preview: emptyPreview(),
      current: 0,
    };
    const result = await this.runBatch({ ...draft.batch, actor }, state);
    if (result.status === 'failed') return result;
    return {
      ...draft,
      preview: state.preview,
      fingerprint: this.fingerprint(state.preview),
    };
  }
  async applyChangeSet(
    workspaceId: string,
    actor: UserActor,
    id: string,
  ): Promise<ChangeSetApplyResult> {
    const parsedActor = commandActorSchema.safeParse(actor);
    if (!parsedActor.success || parsedActor.data.kind !== 'user' || actor.via)
      return { status: 'rejected', code: 'command.agent_cannot_apply' };
    const draft = await this.getChangeSet(workspaceId, actor, id);
    if (!draft) return { status: 'rejected', code: 'command.draft_not_found' };
    if (
      actor.role !== 'owner' &&
      !(
        draft.createdBy.kind === 'user' &&
        draft.createdBy.accountId === actor.accountId
      )
    )
      return { status: 'rejected', code: 'workspace.forbidden' };
    if (draft.status !== 'draft' && draft.status !== 'applied')
      return { status: 'rejected', code: `command.draft_${draft.status}` };
    const state: DryRunState = {
      undoAuthorized: draft.batch.source.kind === 'undo',
      allocations: [...draft.idAllocations],
      replay: true,
      preview: emptyPreview(),
      current: 0,
      apply: draft,
    };
    const result = await this.runBatch(
      {
        ...draft.batch,
        actor,
        source:
          draft.batch.source.kind === 'undo'
            ? draft.batch.source
            : { kind: 'admin' },
        idempotencyKey:
          draft.batch.source.kind === 'undo'
            ? `undo:${draft.batch.source.runId}`
            : `changeset:${id}`,
      },
      state,
    );
    return state.replacement
      ? { status: 'needs_reapproval', changeSet: state.replacement }
      : result;
  }
  async discardChangeSet(
    workspaceId: string,
    actor: UserActor,
    id: string,
  ): Promise<ApplyResult | { status: 'discarded' }> {
    const parsedActor = commandActorSchema.safeParse(actor);
    if (!parsedActor.success || parsedActor.data.kind !== 'user' || actor.via)
      return { status: 'rejected', code: 'command.agent_cannot_apply' };
    if (
      !z.uuid().safeParse(id).success ||
      !z.uuid().safeParse(workspaceId).success
    )
      return { status: 'rejected', code: 'command.draft_not_found' };
    return this.options.tenancy.withWorkspace(
      workspaceId,
      actor,
      async (tx) => {
        const {
          rows: [row],
        } = await sql<{
          status: string;
          created_by: CommandBatch['actor'];
          expires_at: Date;
        }>`select status,created_by,expires_at from platform.changeset where workspace_id=${workspaceId} and id=${id} for update`.execute(
          tx,
        );
        if (!row)
          return { status: 'rejected', code: 'command.draft_not_found' };
        if (
          actor.role !== 'owner' &&
          !(
            row.created_by.kind === 'user' &&
            row.created_by.accountId === actor.accountId
          )
        )
          return { status: 'rejected', code: 'workspace.forbidden' };
        if (row.status !== 'draft' || row.expires_at <= new Date())
          return {
            status: 'rejected',
            code: `command.draft_${row.status === 'draft' ? 'expired' : row.status}`,
          };
        await sql`update platform.changeset set status='discarded' where workspace_id=${workspaceId} and id=${id}`.execute(
          tx,
        );
        return { status: 'discarded' };
      },
    );
  }
  private async runBatch(
    input: CommandBatch,
    dry?: DryRunState,
    subscriberTx?: Transaction<Database>,
  ): Promise<ApplyResult> {
    const parsed = batchSchema.safeParse(input);
    if (!parsed.success)
      return {
        status: 'rejected',
        code: 'command.invalid_input',
        details: {
          paths: parsed.error.issues.map((issue) => issue.path.join('.')),
        },
      };
    const batch = parsed.data;
    const runId = uuidv7();
    const allocations: string[] = dry?.allocations ?? [];
    const previewOnly = dry !== undefined && !dry.apply;
    const knownCommands = new Set<string>();
    const now = new Date();
    const recordRun = async (
      tx: Transaction<Database>,
      status: 'applied' | 'rejected' | 'failed',
      code: string | null = null,
    ) => {
      const actor = batch.actor;
      const source = batch.source;
      const safeActor = {
        kind: actor.kind,
        ...('accountId' in actor ? { accountId: actor.accountId } : {}),
        ...(actor.kind === 'user' ? { role: actor.role } : {}),
      };
      const safeSource = {
        kind: source.kind,
        ...(source.kind === 'system' ? { job: source.job } : {}),
        ...(source.kind === 'rule' ? { ruleId: source.ruleId } : {}),
        ...(source.kind === 'undo' ? { runId: source.runId } : {}),
      };
      const keyHash = createHash('sha256')
        .update(batch.idempotencyKey)
        .digest('hex');
      await sql`insert into platform.command_run(workspace_id,id,source,actor,via_agent_run_id,approved_by,idempotency_key_hash,status,error_code,started_at,finished_at) values (${batch.workspaceId},${runId},${JSON.stringify(safeSource)}::jsonb,${JSON.stringify(safeActor)}::jsonb,${actor.kind === 'user' ? (actor.via?.agentRunId ?? null) : null},${'accountId' in actor ? actor.accountId : null},${keyHash},${status},${code},${now},${new Date()})`.execute(
        tx,
      );
    };
    try {
      if (batch.source.kind === 'undo' && !dry?.undoAuthorized)
        throw new Rejection('command.source_forbidden');
      if (
        !previewOnly &&
        (batch.source.kind === 'agent' ||
          (batch.actor.kind === 'user' && batch.actor.via))
      )
        throw new Rejection('command.agent_cannot_apply');
      Object.freeze(batch.actor);
      Object.freeze(batch.source);
      const registry = new Map<string, RegisteredCommand<Database>>();
      for (const command of this.options.commands(batch.workspaceId)) {
        if (!isRegisteredCommand(command))
          throw new Error('Command must be registered by defineCommand');
        if (registry.has(command.name)) throw new Error('Duplicate command');
        registry.set(command.name, command);
        knownCommands.add(command.name);
      }
      const refs = new Set<string>();
      const commands = batch.commands.map((call, index) => {
        if (dry) dry.current = index;
        const command = registry.get(call.name);
        if (
          !command ||
          (command.visibility !== 'public' && batch.source.kind !== 'undo')
        )
          throw new Rejection('command.not_available');
        if (call.ref && refs.has(call.ref))
          throw new Rejection('command.invalid_reference');
        if (call.ref) refs.add(call.ref);
        if (!command.sources.includes(batch.source.kind))
          throw new Rejection('command.source_forbidden');
        if (
          batch.source.kind === 'system' &&
          batch.source.job.startsWith('subscriber:')
        ) {
          const subscriberId = batch.source.job.slice('subscriber:'.length);
          const modules = this.options.registry?.list() ?? [];
          const owner = modules.find((module) =>
            module.subscriptions?.some(
              (subscriber) => subscriber.id === subscriberId,
            ),
          );
          if (
            !owner ||
            !modules.some(
              (module) =>
                (module.core ||
                  module.id === owner.id ||
                  Object.hasOwn(owner.dependsOn, module.id)) &&
                module.commands.some(
                  (candidate) => candidate.name === command.name,
                ),
            )
          )
            throw new Rejection('command.source_forbidden');
        }
        if (
          dry &&
          (batch.source.kind === 'agent' ||
            (batch.actor.kind === 'user' && batch.actor.via)) &&
          command.agent === 'forbidden'
        )
          throw new Rejection('command.agent_forbidden');
        if (!permitted(command, batch.actor, batch.source, previewOnly))
          throw new Rejection('workspace.forbidden');
        // ADR-026 §3.2: only a calling command can invert a `caller` command.
        if (command.inverse.kind === 'caller')
          throw new Rejection('command.caller_at_top_level');
        if (
          batch.source.kind === 'connector' &&
          !this.options.connectorCommands?.[batch.source.connector]?.includes(
            command.name,
          )
        )
          throw new Rejection('command.source_forbidden');
        return command;
      });
      const requestHash = createHash('sha256')
        .update(
          canonical({
            commands: batch.commands,
            source: batch.source,
            actor:
              batch.actor.kind === 'user'
                ? {
                    kind: batch.actor.kind,
                    accountId: batch.actor.accountId,
                    via: batch.actor.via,
                  }
                : batch.actor,
          }),
        )
        .digest('hex');
      for (let attempt = 0; ; attempt++) {
        try {
          const inWorkspace: Tenancy<Database>['withWorkspace'] = subscriberTx
            ? async (_workspace, _actor, fn) => {
                await sql`savepoint subscriber_command`.execute(subscriberTx);
                try {
                  const result = await fn(subscriberTx);
                  await sql`release savepoint subscriber_command`.execute(
                    subscriberTx,
                  );
                  return result;
                } catch (error) {
                  // Release failed run IDs before writing the independent rejection journal.
                  await sql`rollback to savepoint subscriber_command`.execute(
                    subscriberTx,
                  );
                  throw error;
                } finally {
                  await sql`select set_config('app.command_run_id', '', true), set_config('app.command_run_item_id', '', true)`.execute(
                    subscriberTx,
                  );
                }
              }
            : this.options.tenancy.withWorkspace.bind(this.options.tenancy);
          return await inWorkspace(
            batch.workspaceId,
            batch.actor,
            async (tx) => {
              if (dry) delete dry.replacement;
              if (dry?.apply) {
                const {
                  rows: [row],
                } = await sql<{
                  status: string;
                  expires_at: Date;
                }>`select status,expires_at from platform.changeset where workspace_id=${batch.workspaceId} and id=${dry.apply.id} for update`.execute(
                  tx,
                );
                if (!row) throw new Rejection('command.draft_not_found');
                if (row.status !== 'draft' && row.status !== 'applied')
                  throw new Rejection(`command.draft_${row.status}`);
                if (row.status === 'draft' && row.expires_at <= new Date())
                  throw new Rejection('command.draft_expired');
                if (row.status === 'applied') {
                  const {
                    rows: [previous],
                  } = await sql<{
                    response: ApplyResult;
                  }>`select response from platform.idempotency_key where workspace_id=${batch.workspaceId} and key=${batch.idempotencyKey}`.execute(
                    tx,
                  );
                  if (!previous || previous.response.status !== 'applied')
                    throw new Error('Missing ChangeSet result');
                  return { ...previous.response, replayed: true };
                }
                // Hold the ChangeSet lock while rolling back speculative business writes.
                await sql`savepoint changeset_execution`.execute(tx);
              }
              if (dry) {
                dry.preview = emptyPreview();
                dry.current = 0;
              }
              if (batch.source.kind === 'undo') {
                if (batch.actor.kind !== 'user')
                  throw new Rejection('workspace.forbidden');
                const history = await checkUndo(
                  tx,
                  batch.workspaceId,
                  batch.actor,
                  batch.source.runId,
                  this.undoIgnored,
                );
                if (history.run.undone_by_run_id) {
                  if (dry?.apply)
                    await sql`update platform.changeset set status='applied' where workspace_id=${batch.workspaceId} and id=${dry.apply.id}`.execute(
                      tx,
                    );
                  return {
                    status: 'applied',
                    runId: history.run.undone_by_run_id,
                    outputs: [],
                    replayed: true,
                  };
                }
                if (dry)
                  dry.preview.undoWarnings = history.items.flatMap(
                    (item) => item.external_effects,
                  );
              }
              await sql`select set_config('app.command_run_id', ${runId}, true), set_config('statement_timeout', '5s', true), set_config('lock_timeout', '3s', true)`.execute(
                tx,
              );
              // The unique index serializes same-key requests. A rollback releases the
              // reservation; a commit makes its response visible to waiting requests.
              const claimed = previewOnly
                ? { rows: [{ key: batch.idempotencyKey }] }
                : await sql<{
                    key: string;
                  }>`insert into platform.idempotency_key(workspace_id,key,request_hash,command_run_id) values (${batch.workspaceId},${batch.idempotencyKey},${requestHash},${runId}) on conflict do nothing returning key`.execute(
                    tx,
                  );
              if (!claimed.rows.length) {
                const previous = await sql<{
                  request_hash: string;
                  response: ApplyResult;
                }>`select request_hash,response from platform.idempotency_key where workspace_id=${batch.workspaceId} and key=${batch.idempotencyKey}`.execute(
                  tx,
                );
                if (previous.rows[0]?.request_hash !== requestHash)
                  throw new Rejection('command.idempotency_conflict');
                const response = previous.rows[0].response;
                if (response.status !== 'applied')
                  throw new Error('Incomplete idempotency reservation');
                // An applied ChangeSet was handled above under its row lock.
                // A client-supplied direct key cannot impersonate an approval.
                if (dry?.apply)
                  throw new Rejection('command.idempotency_conflict');
                return { ...response, replayed: true };
              }
              await recordRun(tx, 'applied');
              let allocation = 0;
              const newId = () => {
                const index = allocation++;
                if (dry?.replay && !dry.apply && !allocations[index])
                  throw new Rejection('command.id_allocation_mismatch');
                return allocations[index] ?? (allocations[index] = uuidv7());
              };
              const outputs: unknown[] = [];
              const references = new Map<string, unknown>();
              const pendingEvents: {
                type: string;
                payload: unknown;
                aggregate: AggregateRef;
              }[] = [];
              // A nested failure permanently aborts this transaction attempt. A
              // handler may catch exceptions, but cannot opt into partial application.
              let attemptFailure: { error: unknown } | undefined;
              const assertHealthy = () => {
                if (attemptFailure) throw attemptFailure.error;
              };
              const originalFailure = (error: unknown): unknown =>
                attemptFailure ? attemptFailure.error : error;
              let ordinal = 0;
              const execute = async (
                command: RegisteredCommand<Database>,
                call: { input: unknown },
                parentId: string | null,
                depth: number,
                callerModule: string | null,
              ): Promise<unknown> => {
                assertHealthy();
                if (
                  this.options.moduleAccess &&
                  !(await this.options.moduleAccess(
                    tx,
                    batch.workspaceId,
                    command.name,
                  ))
                )
                  throw new Rejection('platform.module_unavailable');
                if (depth > 3 || ordinal >= 500)
                  throw new Rejection('command.nesting_limit');
                const itemId = newId();
                const itemOrdinal = ordinal++;
                const auditInput: Record<string, unknown> = {};
                await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,parent_item_id,depth,name,status) values (${batch.workspaceId},${itemId},${runId},${itemOrdinal},${parentId},${depth},${command.name},'applied')`.execute(
                  tx,
                );
                await sql`select set_config('app.command_run_item_id', ${itemId}, true)`.execute(
                  tx,
                );
                const moduleId = command.name.split('.')[0] ?? '';
                // Rejections raised by the core on behalf of the handler abort
                // the attempt even if the handler catches them.
                const abort = (error: unknown): never => {
                  attemptFailure ??= { error };
                  throw attemptFailure.error;
                };
                const ctx: CommandContext<Database> = {
                  workspaceId: batch.workspaceId,
                  actor: batch.actor,
                  source: batch.source,
                  mode: previewOnly ? 'dry_run' : 'apply',
                  db: tx,
                  callerModule,
                  nextNumber: async (series, options) => {
                    assertHealthy();
                    if (
                      typeof series !== 'string' ||
                      !documentSeries.test(series) ||
                      !series.startsWith(`${moduleId}.`)
                    )
                      abort(new Rejection('command.invalid_series'));
                    if (
                      typeof options.prefix !== 'string' ||
                      !documentPrefix.test(options.prefix)
                    )
                      abort(new Rejection('command.invalid_prefix'));
                    try {
                      // The row lock serializes concurrent numbers until commit;
                      // a rolled back draft or batch returns its number.
                      const {
                        rows: [row],
                      } = await sql<{
                        value: string;
                      }>`insert into platform.document_sequence(workspace_id,series,last_value) values (${batch.workspaceId},${series},1) on conflict (workspace_id,series) do update set last_value=platform.document_sequence.last_value+1 returning last_value::text as value`.execute(
                        tx,
                      );
                      if (!row) throw new Error('Missing document number');
                      return documentNumber(options.prefix, row.value);
                    } catch (error) {
                      return abort(error);
                    }
                  },
                  references: async ({ table, id }) => {
                    const entity = table.split('.')[1] ?? '';
                    const owner = this.options.registry
                      ?.list()
                      .find((item) => item.id === moduleId);
                    if (
                      table !== `${moduleId}.${entity}` ||
                      !entity ||
                      !owner?.tables[entity] ||
                      !z.uuid().safeParse(id).success
                    )
                      throw new Rejection('command.invalid_reference_target');
                    const result = await sql<{
                      entities: string[];
                    }>`select platform.referencing_entities(${table}::regclass, ${id}::uuid) as entities`.execute(
                      tx,
                    );
                    return result.rows[0]?.entities ?? [];
                  },
                  query: async (name, input) => {
                    try {
                      assertHealthy();
                      const query = this.options.registry
                        ?.list()
                        .flatMap((module) => module.queries)
                        .find((item) => item.name === name) as
                        | (ModuleQuery & {
                            execute(
                              context: Pick<
                                CommandContext<Database>,
                                'actor' | 'db' | 'workspaceId'
                              > &
                                CollectionContext & { query: NestedQuery },
                              input: unknown,
                            ): Promise<unknown>;
                          })
                        | undefined;
                      if (
                        !query ||
                        !this.options.queryAccess ||
                        !(await this.options.queryAccess(
                          tx,
                          batch.workspaceId,
                          query,
                        ))
                      )
                        throw new Rejection('query.not_available');
                      const active = [];
                      for (const module of this.options.registry?.list() ??
                        []) {
                        const queries = [];
                        for (const candidate of module.queries)
                          if (
                            await this.options.queryAccess(
                              tx,
                              batch.workspaceId,
                              candidate,
                            )
                          )
                            queries.push(candidate);
                        if (queries.length) active.push({ ...module, queries });
                      }
                      const collection = collectionLookup(
                        tx,
                        batch.workspaceId,
                        batch.actor,
                        active,
                      );
                      return await query.execute(
                        {
                          actor: batch.actor,
                          db: tx,
                          workspaceId: batch.workspaceId,
                          collection,
                          // ADR-026 §6.8 A: the read may read further queries,
                          // same transaction and permissions.
                          query: nestedQuery({
                            actor: batch.actor,
                            db: tx,
                            workspaceId: batch.workspaceId,
                            modules: active,
                            collection,
                            depth: 1,
                          }),
                        },
                        input,
                      );
                    } catch (error) {
                      const failure =
                        error instanceof Error &&
                        error.message === 'workspace.forbidden'
                          ? new Rejection('workspace.forbidden')
                          : error;
                      attemptFailure ??= { error: failure };
                      throw attemptFailure.error;
                    }
                  },
                  newId,
                  config: async () => {
                    assertHealthy();
                    // ADR-019 §2: the owning module re-checks optional
                    // transitions against the configuration in force now.
                    const owner = command.name.split('.')[0] ?? '';
                    const manifest = this.options.registry
                      ?.list()
                      .find((module) => module.id === owner);
                    const configs = await readModuleConfigs(
                      tx,
                      batch.workspaceId,
                      manifest?.core ? [manifest] : [],
                    );
                    return configs.get(owner) ?? {};
                  },
                  customFields: async (entity) => {
                    assertHealthy();
                    // ADR-021 §4: only a table of this command's module that
                    // declares `custom`; definitions read once under RLS.
                    const table = entity.startsWith(`${moduleId}.`)
                      ? this.options.registry
                          ?.list()
                          .find((module) => module.id === moduleId)?.tables[
                          entity.slice(moduleId.length + 1)
                        ]
                      : undefined;
                    if (!table?.custom)
                      abort(new Rejection('command.invalid_custom_entity'));
                    const modules = this.options.registry?.list() ?? [];
                    // ADR-025 §3.2: a Relation target is usable while the
                    // module declaring it is on for the workspace, which is
                    // when its reference check may run.
                    const targets = new Map<
                      string,
                      ReturnType<typeof relationTargetOf> | null
                    >();
                    const targetOf = async (target: string | undefined) => {
                      if (!target) return undefined;
                      if (!targets.has(target)) {
                        const found = relationTargetOf(modules, target);
                        targets.set(
                          target,
                          found &&
                            this.options.queryAccess &&
                            (await this.options.queryAccess(
                              tx,
                              batch.workspaceId,
                              found.resolve,
                            ))
                            ? found
                            : null,
                        );
                      }
                      return targets.get(target) ?? undefined;
                    };
                    let fields: Awaited<
                      ReturnType<typeof readActiveCustomFields>
                    >;
                    try {
                      fields = [];
                      for (const field of await readActiveCustomFields(
                        tx,
                        batch.workspaceId,
                        entity,
                      ))
                        if (
                          field.kind !== 'relation' ||
                          (await targetOf(field.target))
                        )
                          fields.push(field);
                    } catch (error) {
                      return abort(error);
                    }
                    const stored = (value: unknown) =>
                      value !== null &&
                      typeof value === 'object' &&
                      !Array.isArray(value)
                        ? (value as Record<string, unknown>)
                        : {};
                    /**
                     * ADR-025 §3.3: lock the target rows (FOR KEY SHARE), then
                     * ask the target's reference check as the actor. Keys
                     * with an id missing from either are refused, with one
                     * code whatever the reason; no id is ever repeated.
                     */
                    const unavailableKeys = async (
                      attachments: readonly RelationAttachment[],
                    ): Promise<string[]> => {
                      const byTarget = new Map<string, Set<string>>();
                      for (const { target, ids } of attachments) {
                        const set = byTarget.get(target) ?? new Set<string>();
                        for (const id of ids) set.add(id);
                        byTarget.set(target, set);
                      }
                      const usable = new Set<string>();
                      for (const [target, idSet] of byTarget) {
                        const found = await targetOf(target);
                        if (!found) continue;
                        const ids = [...idSet];
                        const locked = (
                          await sql<{
                            ids: string[];
                          }>`select platform.lock_relation_targets(${target}::regclass, ${ids}::uuid[])::text[] as ids`.execute(
                            tx,
                          )
                        ).rows[0]?.ids;
                        const lockedIds = new Set(locked ?? []);
                        const permitted =
                          batch.actor.kind === 'system' ||
                          (batch.actor.kind === 'user' &&
                            batch.actor.permissions.has(
                              found.resolve.permission,
                            ));
                        if (!permitted) continue;
                        const resolve = found.resolve as ModuleQuery & {
                          execute(
                            context: Pick<
                              CommandContext<Database>,
                              'actor' | 'db' | 'workspaceId'
                            > &
                              CollectionContext,
                            input: unknown,
                          ): Promise<unknown>;
                        };
                        for (let start = 0; start < ids.length; start += 100) {
                          const output = z
                            .object({
                              items: z.array(z.object({ id: z.string() })),
                            })
                            .parse(
                              await resolve.execute(
                                {
                                  actor: batch.actor,
                                  db: tx,
                                  workspaceId: batch.workspaceId,
                                  // A reference check reads its own table only.
                                  collection: collectionLookup(
                                    tx,
                                    batch.workspaceId,
                                    batch.actor,
                                    [],
                                  ),
                                },
                                { ids: ids.slice(start, start + 100) },
                              ),
                            );
                          for (const { id } of output.items)
                            if (lockedIds.has(id.toLowerCase()))
                              usable.add(`${target}/${id.toLowerCase()}`);
                        }
                      }
                      return attachments
                        .filter(({ target, ids }) =>
                          ids.some((id) => !usable.has(`${target}/${id}`)),
                        )
                        .map(({ key }) => key);
                    };
                    const validatePatch = async (
                      patch: unknown,
                      current?: unknown,
                    ) => {
                      assertHealthy();
                      const result = validateCustomPatch(
                        fields,
                        patch,
                        stored(current),
                      );
                      if (!result.ok || !result.attachments.length)
                        return result;
                      let refused: string[];
                      try {
                        refused = await unavailableKeys(result.attachments);
                      } catch (error) {
                        return abort(error);
                      }
                      if (!refused.length) return result;
                      return {
                        ok: false as const,
                        details: {
                          paths: refused.map((key) => `custom.${key}`),
                          fieldCodes: Object.fromEntries(
                            refused.map((key) => [
                              `custom.${key}`,
                              customValueCodes.relationUnavailable,
                            ]),
                          ),
                        },
                      };
                    };
                    return {
                      keys: fields.map((field) => field.key),
                      validatePatch,
                      apply: applyCustomPatch,
                      write: async (current, patch) => {
                        const result = await validatePatch(patch, current);
                        if (!result.ok)
                          return abort(
                            new Rejection(
                              'command.invalid_input',
                              result.details.paths,
                              undefined,
                              undefined,
                              undefined,
                              Object.keys(result.details.fieldCodes).length
                                ? result.details.fieldCodes
                                : undefined,
                            ),
                          );
                        return applyCustomPatch(stored(current), result.patch);
                      },
                      validateRestore: async (current, snapshot) => {
                        assertHealthy();
                        let refused: string[];
                        try {
                          const restored = stored(snapshot);
                          const relations = Object.keys(restored).length
                            ? await readRelationCustomFields(
                                tx,
                                batch.workspaceId,
                                entity,
                              )
                            : [];
                          refused = await unavailableKeys(
                            restoredRelationAttachments(
                              relations,
                              stored(current),
                              restored,
                            ),
                          );
                        } catch (error) {
                          return abort(error);
                        }
                        if (refused.length)
                          abort(
                            new Rejection(
                              customValueCodes.relationUnavailable,
                              refused.map((key) => `custom.${key}`),
                            ),
                          );
                      },
                    };
                  },
                  recordAuditInput: (values) => {
                    Object.assign(auditInput, values);
                  },
                  recordPrecondition: (value) => {
                    if (dry)
                      (dry.preview.preconditions ??= []).push(
                        z.json().parse(value),
                      );
                  },
                  execute: async (nestedCall, options) => {
                    // ADR-002 §3: the top-level command owns authorization for its
                    // nested calls, unless the caller asks for the nested
                    // command's own permission (ADR-026 §3.4).
                    try {
                      const nested = registry.get(nestedCall.name);
                      if (!nested) throw new Rejection('command.not_available');
                      if (
                        options?.checkPermission &&
                        !permitted(
                          nested,
                          batch.actor,
                          batch.source,
                          previewOnly,
                        )
                      )
                        throw new Rejection('workspace.forbidden');
                      const result = await execute(
                        nested,
                        nestedCall,
                        itemId,
                        depth + 1,
                        moduleId,
                      );
                      await sql`select set_config('app.command_run_item_id', ${itemId}, true)`.execute(
                        tx,
                      );
                      return result;
                    } catch (error) {
                      attemptFailure ??= { error };
                      // Preserve SQL retry codes even when restoration fails because
                      // PostgreSQL has already aborted the transaction.
                      try {
                        await sql`select set_config('app.command_run_item_id', ${itemId}, true)`.execute(
                          tx,
                        );
                      } catch {
                        /* The batch will roll back. */
                      }
                      throw attemptFailure.error;
                    }
                  },
                  now: () => new Date(now),
                  lock: async (ref) => {
                    const aggregate = this.aggregates.get(ref.type);
                    if (!aggregate || !z.uuid().safeParse(ref.id).success)
                      throw new Rejection('command.invalid_aggregate');
                    await sql`select ${sql.id(aggregate.idColumn ?? 'id')} from ${sql.table(aggregate.table)} where ${sql.id(aggregate.idColumn ?? 'id')}=${ref.id} for update`.execute(
                      tx,
                    );
                  },
                  emit: (type, payload, aggregate) => {
                    const event = this.events.get(type);
                    if (
                      !event ||
                      !command.emits.includes(type) ||
                      event.aggregateType !== aggregate.type ||
                      !z.uuid().safeParse(aggregate.id).success
                    )
                      throw new Rejection('command.invalid_event');
                    pendingEvents.push({
                      type,
                      payload: z.json().parse(event.payload.parse(payload)),
                      aggregate: { ...aggregate },
                    });
                  },
                  reject: (code, paths, details) => {
                    const typed = rejectionFieldDetails(
                      command.name,
                      this.options.registry?.list() ?? [],
                      paths,
                      details,
                    );
                    const error = rejectionCode.test(code)
                      ? new Rejection(
                          code,
                          paths,
                          details?.referencedBy,
                          typed.field,
                          typed.reference,
                        )
                      : new Error('Invalid rejection code');
                    attemptFailure ??= { error };
                    throw attemptFailure.error;
                  },
                };
                let commandInput: unknown;
                try {
                  commandInput = await runCommandHandler(() =>
                    Promise.resolve(
                      command.parse(resolveRefs(call.input, references)),
                    ),
                  );
                } catch (error) {
                  if (error instanceof z.ZodError)
                    throw new Rejection(
                      'command.invalid_input',
                      error.issues.map((issue) => issue.path.join('.')),
                      undefined,
                      undefined,
                      undefined,
                      schemaFieldCodes(command.name, error.issues),
                    );
                  throw error;
                }
                let output: unknown;
                try {
                  output = z
                    .json()
                    .parse(
                      await runCommandHandler(() =>
                        command.run(ctx, commandInput),
                      ),
                    );
                } catch (error) {
                  // Preserve the original nested permission/retry code even if
                  // a parent catches it and subsequently fails output validation.
                  throw originalFailure(error);
                }
                assertHealthy();
                if (dry) {
                  for (const effect of command.external ?? [])
                    dry.preview.followUps.push({
                      ...effect,
                      kind: 'external',
                      reversible: false,
                    });
                  if (command.inverse.kind === 'none')
                    dry.preview.irreversible.push({
                      name: command.name,
                      reason: command.inverse.reason,
                    });
                }
                const historyInput =
                  typeof commandInput === 'object' && commandInput !== null
                    ? { ...commandInput, ...auditInput }
                    : auditInput;
                await sql`update platform.command_run_item set input=${JSON.stringify(journalFields(historyInput, command.audit?.input, command.audit?.piiInput))}::jsonb, output=${JSON.stringify(journalFields(output, command.audit?.output))}::jsonb where workspace_id=${batch.workspaceId} and id=${itemId}`.execute(
                  tx,
                );
                await sql`update platform.command_run_item set external_effects=${JSON.stringify(command.external ?? [])}::jsonb,inverse_reason=${command.inverse.kind === 'none' ? command.inverse.reason : null} where workspace_id=${batch.workspaceId} and id=${itemId}`.execute(
                  tx,
                );
                return output;
              };
              for (const [index, command] of commands.entries()) {
                if (dry) dry.current = index;
                const call = batch.commands[index];
                if (!call) throw new Error('Missing command call');
                const output = await execute(command, call, null, 0, null);
                outputs.push(output);
                if (dry)
                  dry.preview.results.push({
                    name: command.name,
                    ...(call.ref ? { ref: call.ref } : {}),
                    ok: true,
                    output,
                  });
                if (call.ref) references.set(call.ref, output);
              }
              assertHealthy();
              await sql`select set_config('app.command_run_item_id', '', true)`.execute(
                tx,
              );
              for (const emitted of pendingEvents) {
                const event = this.events.get(emitted.type);
                if (!event) throw new Error('Missing event');
                const sequence = await sql<{
                  seq: string;
                }>`insert into platform.aggregate_seq(workspace_id,aggregate_type,aggregate_id,seq) values (${batch.workspaceId},${emitted.aggregate.type},${emitted.aggregate.id},1) on conflict(workspace_id,aggregate_type,aggregate_id) do update set seq=platform.aggregate_seq.seq+1 returning seq`.execute(
                  tx,
                );
                const seq = sequence.rows[0]?.seq;
                if (!seq) throw new Error('Missing aggregate sequence');
                await sql`insert into platform.outbox_event(event_id,workspace_id,type,version,aggregate_type,aggregate_id,aggregate_seq,payload,source,actor_account_id,command_run_id,occurred_at) values (${newId()},${batch.workspaceId},${event.type},${event.version},${emitted.aggregate.type},${emitted.aggregate.id},${seq},${JSON.stringify(emitted.payload)}::jsonb,${JSON.stringify(batch.source)}::jsonb,${'accountId' in batch.actor ? batch.actor.accountId : null},${runId},${now})`.execute(
                  tx,
                );
              }
              if (dry) {
                if (
                  dry.replay &&
                  !dry.apply &&
                  allocation !== allocations.length
                )
                  throw new Rejection('command.id_allocation_mismatch');
                const changes = await sql<{
                  table_name: string;
                  row_id: string;
                  op: 'insert' | 'update' | 'delete';
                  before: Record<string, unknown> | null;
                  after: Record<string, unknown> | null;
                }>`select table_name,row_id,op,before,after from platform.audit_change where workspace_id=${batch.workspaceId} and command_run_id=${runId} order by id`.execute(
                  tx,
                );
                dry.preview.changes = changes.rows.map((row) => ({
                  table: row.table_name,
                  rowId: row.row_id,
                  op: row.op,
                  ...(row.before ? { before: row.before } : {}),
                  ...(row.after ? { after: row.after } : {}),
                }));
                dry.preview.events = pendingEvents.map(
                  ({ type, aggregate }) => ({ type, aggregate }),
                );
                if (!dry.apply) throw new PreviewRollback();
                if (
                  allocation !== dry.apply.idAllocations.length ||
                  this.fingerprint(dry.preview) !== dry.apply.fingerprint
                ) {
                  await sql`rollback to savepoint changeset_execution`.execute(
                    tx,
                  );
                  const createdAt = new Date();
                  const replacement: ChangeSet = {
                    ...dry.apply,
                    id: uuidv7(),
                    status: 'draft',
                    batch,
                    idAllocations: allocations.slice(0, allocation),
                    createdBy: batch.actor,
                    preview: dry.preview,
                    fingerprint: this.fingerprint(dry.preview),
                    createdAt,
                    expiresAt: new Date(createdAt.getTime() + 7 * 86400000),
                  };
                  await sql`insert into platform.changeset(workspace_id,id,status,batch,id_allocations,preview,fingerprint,created_by,created_at,expires_at) values (${batch.workspaceId},${replacement.id},'draft',${encode(batch)}::jsonb,${encode(replacement.idAllocations)}::jsonb,${encode(replacement.preview)}::jsonb,${replacement.fingerprint},${encode(batch.actor)}::jsonb,${createdAt},${replacement.expiresAt})`.execute(
                    tx,
                  );
                  await sql`update platform.changeset set status='superseded' where workspace_id=${batch.workspaceId} and id=${dry.apply.id}`.execute(
                    tx,
                  );
                  dry.replacement = replacement;
                  return {
                    status: 'rejected',
                    code: 'command.needs_reapproval',
                  };
                }
                await sql`update platform.changeset set status='applied' where workspace_id=${batch.workspaceId} and id=${dry.apply.id}`.execute(
                  tx,
                );
                await sql`update platform.command_run set changeset_id=${dry.apply.id} where workspace_id=${batch.workspaceId} and id=${runId}`.execute(
                  tx,
                );
              }
              const response: ApplyResult = {
                status: 'applied',
                runId,
                outputs,
              };
              if (batch.source.kind === 'undo') {
                await sql`update platform.command_run set undo_of_run_id=${batch.source.runId} where workspace_id=${batch.workspaceId} and id=${runId}`.execute(
                  tx,
                );
                await sql`update platform.command_run set undone_by_run_id=${runId} where workspace_id=${batch.workspaceId} and id=${batch.source.runId}`.execute(
                  tx,
                );
              }
              await sql`update platform.idempotency_key set response=${JSON.stringify(response)}::jsonb where workspace_id=${batch.workspaceId} and key=${batch.idempotencyKey}`.execute(
                tx,
              );
              await sql`update platform.command_run set finished_at=${new Date()} where workspace_id=${batch.workspaceId} and id=${runId}`.execute(
                tx,
              );
              return response;
            },
            // ADR-002 §3, §8: every batch, undo included, runs at READ
            // COMMITTED. `checkUndo` and `loadUndo` lock rows FOR UPDATE and
            // read the latest committed state, so a Relation link committed
            // meanwhile is seen by `ctx.references` and the delete guard
            // (ADR-025 §3.4).
          );
        } catch (error) {
          if (
            subscriberTx ||
            !['40P01', '40001', '55P03'].includes(databaseCode(error) ?? '') ||
            attempt >= 3
          )
            throw databaseCode(error) === '23503'
              ? new Rejection('command.reference_conflict')
              : error;
          await delay(randomInt(10, 50) * (attempt + 1));
        }
      }
    } catch (error) {
      if (error instanceof PreviewRollback)
        return { status: 'applied', runId, outputs: [] };
      if (dry && error instanceof Rejection) {
        const successful = dry.preview.results;
        dry.preview = emptyPreview();
        dry.preview.results = batch.commands.map((call, index) => ({
          name: call.name,
          ...(call.ref ? { ref: call.ref } : {}),
          ...(index === dry.current
            ? {
                ok: false as const,
                code: error.code,
                ...rejectionDetails(error),
              }
            : (successful[index] ?? {
                ok: false as const,
                code: 'command.batch_aborted',
              })),
        }));
      }
      if (
        !previewOnly &&
        error instanceof Rejection &&
        ['workspace.forbidden', 'command.source_forbidden'].includes(error.code)
      ) {
        // This transaction begins only after the business transaction has rolled back,
        // or after pre-handler authorization denied the batch. Never use the sys role.
        try {
          await this.options.tenancy.withWorkspace(
            batch.workspaceId,
            batch.actor,
            async (tx) => {
              await recordRun(tx, 'rejected', error.code);
              for (const [ordinal, call] of batch.commands.entries()) {
                if (!knownCommands.has(call.name)) continue;
                await sql`insert into platform.command_run_item(workspace_id,id,command_run_id,ordinal,depth,name,status) values (${batch.workspaceId},${uuidv7()},${runId},${ordinal},0,${call.name},'rejected')`.execute(
                  tx,
                );
              }
            },
            { independent: !!subscriberTx },
          );
        } catch {
          return { status: 'failed', code: 'command.failed', traceId: runId };
        }
      }
      if (error instanceof Rejection || error instanceof UndoRejection)
        return {
          status: 'rejected',
          code: error.code,
          ...rejectionDetails(error),
        };
      return { status: 'failed', code: 'command.failed', traceId: runId };
    }
  }
}
