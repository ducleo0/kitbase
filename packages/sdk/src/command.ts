import type { Transaction } from 'kysely';
import { z } from 'zod';
import { permissionSchema } from './permission.js';

export const sourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('admin') }).strict(),
  z.object({ kind: z.literal('agent') }).strict(),
  z.object({ kind: z.literal('storefront') }).strict(),
  z.object({ kind: z.literal('rule'), ruleId: z.uuid() }).strict(),
  z
    .object({ kind: z.literal('connector'), connector: z.string().min(1) })
    .strict(),
  z.object({ kind: z.literal('system'), job: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('undo'), runId: z.uuid() }).strict(),
]);
export type Source = z.infer<typeof sourceSchema>;
export const commandActorSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('user'),
      accountId: z.uuid(),
      role: z.enum(['owner', 'staff']),
      permissions: z.set(z.string()),
      via: z
        .object({
          kind: z.literal('agent'),
          agentRunId: z.uuid(),
          conversationId: z.uuid(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('account'),
      accountId: z.uuid(),
      email: z.email(),
    })
    .strict(),
  z.object({ kind: z.literal('customer') }).strict(),
  z.object({ kind: z.literal('system'), name: z.string().min(1) }).strict(),
]);
export type CommandActor = z.infer<typeof commandActorSchema>;
export type UserActor = Extract<CommandActor, { kind: 'user' }>;
export type AggregateRef = { type: string; id: string };
export interface CommandCall {
  ref?: string | undefined;
  name: string;
  input: unknown;
}
export interface CommandBatch {
  workspaceId: string;
  actor: CommandActor;
  source: Source;
  commands: CommandCall[];
  idempotencyKey: string;
}
/**
 * Rejection details (ADR-002 §11, ADR-018 §4, ADR-019 §4). `field` is a
 * top-level input name; `reference` only accompanies `field` and carries no value.
 * `fieldCodes` maps a top-level input of a schema rejection to the copy key
 * its owning module put on the failing schema check (one per input, no value).
 */
export interface RejectionDetails {
  paths?: string[];
  referencedBy?: string[];
  field?: string;
  reference?: { entity: string; id: string };
  fieldCodes?: Record<string, string>;
}
export type ApplyResult =
  | { status: 'applied'; runId: string; outputs: unknown[]; replayed?: boolean }
  | {
      status: 'rejected';
      code: string;
      details?: RejectionDetails;
    }
  | { status: 'failed'; code: 'command.failed'; traceId: string };
export interface RowChange {
  table: string;
  rowId: string;
  op: 'insert' | 'update' | 'delete';
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}
export interface ChangeSetPreview {
  preconditions?: unknown[];
  undoWarnings?: Array<{ connector: string; action: string }>;
  results: Array<
    { ref?: string; name: string } & (
      | { ok: true; output: unknown }
      | {
          ok: false;
          code: string;
          details?: RejectionDetails;
        }
    )
  >;
  changes: RowChange[];
  events: Array<{ type: string; aggregate: AggregateRef }>;
  followUps: Array<{
    kind: 'external';
    connector: string;
    action: string;
    costly: boolean;
    reversible: false;
  }>;
  irreversible: Array<{ name: string; reason: string }>;
}
/**
 * A command run nested under the command being inverted (ADR-026 §3.2), in
 * execution order. `input`/`output` are the journaled history fields (scalar
 * `audit` fields only); `changes` are the rows that command wrote.
 */
export interface NestedRun {
  name: string;
  depth: number;
  input: unknown;
  output: unknown;
  changes: RowChange[];
}
/** ADR-026 §5: a link to a document of another module (`<module>.<table>`). */
export const docRefSchema = z
  .object({
    entity: z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/),
    id: z.uuid(),
  })
  .strict();
export type DocRef = z.infer<typeof docRefSchema>;
export interface ExecuteOptions {
  /** ADR-026 §3.4: check the nested command's permission against the actor. */
  checkPermission?: boolean;
}
export interface ChangeSet {
  id: string;
  workspaceId: string;
  status: 'draft' | 'applied' | 'discarded' | 'superseded' | 'expired';
  batch: CommandBatch;
  idAllocations: string[];
  preview: ChangeSetPreview;
  fingerprint: string;
  createdBy: CommandActor;
  createdAt: Date;
  expiresAt: Date;
}
export type DryRunResult =
  ChangeSet | Exclude<ApplyResult, { status: 'applied' }>;
export type ChangeSetApplyResult =
  ApplyResult | { status: 'needs_reapproval'; changeSet: ChangeSet };
/**
 * ADR-021 §4, ADR-025 §2: the static `custom` input of a create/update command
 * on a table declaring `custom`. Keys are field keys; `null`, `''`, `[]` and
 * Boolean `false` remove the value; keys not sent stay as they are.
 *
 * Values are not length-limited here: `validateCustomPatch` checks each kind
 * (`TEXT_MAX`, `LONGTEXT_MAX`, `MULTI_SELECT_MAX`, enum membership) and rejects
 * with `platform.custom_field.invalid_<kind>` at `custom.<key>` (#307).
 * `CUSTOM_BYTES_MAX` and the HTTP body limit still cap the payload size.
 */
export const customValuesInput = z
  .record(
    z.string().max(64),
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.array(z.string()),
      z.null(),
    ]),
  )
  .refine((values) => Object.keys(values).length <= 100);
export type CustomValuesInput = z.output<typeof customValuesInput>;
/** A value as stored in the `custom` column (ADR-025 §2). */
export type CustomStoredValue = string | number | boolean | string[];
/** Checked and normalized patch: `null` removes the key. */
export type CustomPatch = Readonly<Record<string, CustomStoredValue | null>>;
export interface CustomFieldsHelper {
  /** Keys of the active fields of the entity, in display order. */
  readonly keys: readonly string[];
  /**
   * Checks `patch` against the active fields. `current` is the record's stored
   * `custom` value (an option hidden since it was chosen may stay; anything but
   * an object counts as empty). Never repeats a value. Relation ids newly
   * attached are locked and checked with the target's `resolve` query under
   * the actor's permissions (ADR-025 §3.3).
   */
  validatePatch(
    patch: unknown,
    current?: unknown,
  ): Promise<
    | { ok: true; patch: CustomPatch }
    | { ok: false; details: Pick<RejectionDetails, 'paths' | 'fieldCodes'> }
  >;
  /** Keys not in the patch, including values of archived fields, stay. */
  apply(
    current: Readonly<Record<string, unknown>>,
    patch: CustomPatch,
  ): Record<string, unknown>;
  /**
   * `validatePatch` then `apply`; a refused patch rejects the command with
   * `command.invalid_input`, paths `custom.<key>` and `fieldCodes`
   * `platform.custom_field.invalid_<kind>` or `relation_unavailable` (ADR-021
   * §4, ADR-025 §3.3).
   */
  write(current: unknown, patch: unknown): Promise<Record<string, unknown>>;
  /**
   * ADR-025 §3.6: before an undo writes `snapshot` (the restored `custom`) over
   * `current`, Relation ids in the snapshot but not in `current` are locked
   * and checked again; any that can no longer be used rejects the command with
   * `platform.custom_field.relation_unavailable`. Unlinking needs no check.
   */
  validateRestore(current: unknown, snapshot: unknown): Promise<void>;
}
export interface CommandContext<Database> {
  readonly workspaceId: string;
  readonly actor: CommandActor;
  readonly source: Source;
  readonly mode: 'apply' | 'dry_run';
  readonly db: Transaction<Database>;
  /**
   * Module of the command that called this one; `null` at the top level
   * (ADR-026 §5). A command writing a `docref` accepts only the caller's entities.
   */
  readonly callerModule: string | null;
  // Await nested commands sequentially; they share this transaction.
  execute(call: CommandCall, options?: ExecuteOptions): Promise<unknown>;
  /**
   * ADR-026 §4: next number of `<module>.<name>` (this command's module), as
   * `prefix` (A–Z, 1–5 letters) + at least 6 digits. Rolled back with the batch.
   */
  nextNumber(series: string, options: { prefix: string }): Promise<string>;
  // Public query contracts, same workspace and transaction; actor permissions apply.
  query(name: string, input: unknown): Promise<unknown>;
  references(target: { table: string; id: string }): Promise<string[]>;
  // Effective configuration (defaults, kit, workspace overlay) of the module
  // owning this command, read in the same transaction (ADR-005/016, ADR-019 §2).
  config(): Promise<Readonly<Record<string, unknown>>>;
  /**
   * ADR-021 §4: active custom field definitions of `<module>.<table>` (a table
   * of this command's module declaring `custom`), read once in this
   * transaction under RLS. Call it once per command, only when `custom` is
   * sent or restored. Relation fields whose target module is off are hidden
   * like archived ones (ADR-025 §3.2).
   */
  customFields(entity: string): Promise<CustomFieldsHelper>;
  newId(): string;
  now(): Date;
  lock(ref: AggregateRef): Promise<void>;
  emit(type: string, payload: unknown, aggregate: AggregateRef): void;
  recordAuditInput(values: Record<string, unknown>): void;
  recordPrecondition?(value: unknown): void;
  reject(
    code: string,
    paths?: string[],
    details?: Omit<RejectionDetails, 'paths' | 'fieldCodes'>,
  ): never;
}
/**
 * ADR-026 §5: a command writing a `docref` accepts only a document of the
 * module that called it, so no module can forge a link to another module's
 * document. Top-level calls (`callerModule` null) are rejected.
 */
export function checkDocRefSource(
  ctx: Pick<CommandContext<unknown>, 'callerModule' | 'reject'>,
  source: DocRef | null | undefined,
): void {
  if (
    source &&
    (!ctx.callerModule || !source.entity.startsWith(`${ctx.callerModule}.`))
  )
    ctx.reject('command.invalid_source', ['source']);
}
export interface CommandDef<Input, Output, Database> {
  name: string;
  input: z.ZodType<Input>;
  output: z.ZodType<Output>;
  permission: string;
  sources: Source['kind'][];
  visibility: 'public' | 'internal';
  risk: 'write' | 'external';
  agent: 'propose' | 'forbidden';
  audit?: {
    input?: readonly string[];
    output?: readonly string[];
    piiInput?: readonly 'email'[];
  };
  destructive?: boolean;
  emits: string[];
  external?: { connector: string; action: string; costly: boolean }[];
  inverse:
    | { kind: 'none'; reason: string }
    | {
        kind: 'command';
        build(args: {
          input: Input;
          output: Output;
          changes: {
            table: string;
            rowId: string;
            op: 'insert' | 'update' | 'delete';
            before?: Record<string, unknown>;
            after?: Record<string, unknown>;
          }[];
          /**
           * Nested runs whose inverse this command owns (ADR-026 §3.2). The
           * command bus always passes it; direct callers may omit it.
           */
          nested?: NestedRun[];
        }): CommandCall[];
      }
    // ADR-026 §3.2: the calling command builds this one's inverse; internal only.
    | { kind: 'caller' };
  handler: (ctx: CommandContext<Database>, input: Input) => Promise<Output>;
}
export interface RegisteredCommand<Database> {
  readonly name: string;
  readonly permission: string;
  readonly sources: readonly Source['kind'][];
  readonly visibility: 'public' | 'internal';
  readonly agent: 'propose' | 'forbidden';
  readonly emits: readonly string[];
  readonly external?: readonly {
    connector: string;
    action: string;
    costly: boolean;
  }[];
  readonly inverse:
    { kind: 'none'; reason: string } | { kind: 'command' } | { kind: 'caller' };
  buildInverse(args: {
    input: unknown;
    output: unknown;
    changes: RowChange[];
    nested?: NestedRun[];
  }): CommandCall[];
  readonly audit?: {
    readonly input?: readonly string[];
    readonly output?: readonly string[];
    readonly piiInput?: readonly 'email'[];
  };
  parse(input: unknown): unknown;
  run(ctx: CommandContext<Database>, input: unknown): Promise<unknown>;
}
const name = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
const definitionSchema = z.object({
  name,
  permission: permissionSchema,
  sources: z
    .array(
      z.enum([
        'admin',
        'agent',
        'storefront',
        'rule',
        'connector',
        'system',
        'undo',
      ]),
    )
    .min(1),
  visibility: z.enum(['public', 'internal']),
  risk: z.enum(['write', 'external']),
  agent: z.enum(['propose', 'forbidden']),
  emits: z.array(name),
  audit: z
    .object({
      input: z.array(z.string()).optional(),
      output: z.array(z.string()).optional(),
      piiInput: z.array(z.literal('email')).optional(),
    })
    .optional(),
  destructive: z.boolean().optional(),
  external: z
    .array(
      z.object({
        connector: z.string().min(1),
        action: z.string().min(1),
        costly: z.boolean(),
      }),
    )
    .optional(),
  inverse: z.union([
    z.object({ kind: z.literal('none'), reason: z.string().min(1) }),
    z.object({
      kind: z.literal('command'),
      build: z.custom<(args: never) => CommandCall[]>(
        (value) => typeof value === 'function',
      ),
    }),
    z.object({ kind: z.literal('caller') }).strict(),
  ]),
});
const registrations = new WeakSet<object>();
export function isRegisteredCommand(command: object): boolean {
  return registrations.has(command);
}
export function defineCommand<Input, Output, Database = Record<string, never>>(
  def: CommandDef<Input, Output, Database>,
): CommandDef<Input, Output, Database> & RegisteredCommand<Database> {
  definitionSchema.parse(def);
  if (
    !(def.input instanceof z.ZodType) ||
    !(def.output instanceof z.ZodType) ||
    typeof def.handler !== 'function'
  )
    throw new Error('Command requires input/output schemas and handler');
  if (def.name.startsWith('identity.') && def.agent !== 'forbidden')
    throw new Error('Identity commands forbid agents');
  if (
    def.permission === 'account' &&
    (!['identity.create_workspace', 'identity.accept_invitation'].includes(
      def.name,
    ) ||
      def.agent !== 'forbidden' ||
      def.sources.length !== 1 ||
      def.sources[0] !== 'admin')
  )
    throw new Error('Invalid account command');
  if (def.inverse.kind === 'caller' && def.visibility !== 'internal')
    throw new Error('Caller inverse requires an internal command');
  if (def.risk === 'external' && !def.external?.length)
    throw new Error('External command requires effects');
  if (
    def.audit?.piiInput?.length &&
    ![
      'identity.invite_member',
      'identity.resend_invitation',
      'identity.revoke_invitation',
    ].includes(def.name)
  )
    throw new Error(
      'PII history is restricted to approved invitation commands',
    );
  const { input: inputSchema, output: outputSchema, handler } = def;
  const command = Object.freeze({
    ...def,
    inverse: Object.freeze({ ...def.inverse }),
    buildInverse: (args: {
      input: unknown;
      output: unknown;
      changes: RowChange[];
      nested?: NestedRun[];
    }) => {
      if (def.inverse.kind !== 'command') throw new Error('Missing inverse');
      return def.inverse.build({
        changes: args.changes,
        nested: args.nested ?? [],
        input: args.input as Input,
        output: args.output as Output,
      });
    },
    ...(def.external
      ? {
          external: Object.freeze(
            def.external.map((effect) => Object.freeze({ ...effect })),
          ) as { connector: string; action: string; costly: boolean }[],
        }
      : {}),
    ...(def.audit
      ? {
          audit: Object.freeze({
            ...(def.audit.input
              ? { input: Object.freeze([...def.audit.input]) }
              : {}),
            ...(def.audit.output
              ? { output: Object.freeze([...def.audit.output]) }
              : {}),
            ...(def.audit.piiInput
              ? { piiInput: Object.freeze([...def.audit.piiInput]) }
              : {}),
          }),
        }
      : {}),
    sources: Object.freeze([...def.sources]) as Source['kind'][],
    emits: Object.freeze([...def.emits]) as string[],
    parse: (input: unknown) => inputSchema.parse(input),
    run: async (ctx: CommandContext<Database>, input: unknown) =>
      outputSchema.parse(await handler(ctx, input as Input)),
  });
  registrations.add(command);
  return command;
}
export type AgentCommandBus = Readonly<{
  dryRun(batch: CommandBatch): Promise<DryRunResult>;
  undo(
    workspaceId: string,
    actor: UserActor,
    runId: string,
  ): Promise<DryRunResult | ApplyResult>;
}>;
