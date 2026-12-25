// State machines moved from the generated board (ADR-019 §2). Pure helpers
// shared by the manifest validator, the workspace schema projector and module
// command handlers, so the edge list has a single source of truth. No I/O.
import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/);
const inputName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const qualified = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
const text = z.string().min(1);

export const stateTransitionSchema = z.strictObject({
  from: text,
  to: text,
  command: qualified,
  idInput: inputName,
  toInput: inputName,
  expectedFromInput: inputName,
  // Configuration switch, not a permission (ADR-019 §2).
  optional: id.optional(),
  // ADR-026 §6.3: moving opens the action form with this key first.
  form: id.optional(),
});
export const stateMachineSchema = z.strictObject({
  entity: qualified,
  field: id,
  transitions: z.array(stateTransitionSchema),
});
export type StateTransitionDef = z.infer<typeof stateTransitionSchema>;
export type StateMachineDef = z.infer<typeof stateMachineSchema>;
/** Most columns a board may show: one count and one page query per column fit a 20-query batch. */
export const boardColumnLimit = 19;

/**
 * Name of the machine a view moves with, or undefined. A kanban board
 * (ADR-019 §2) and a list with a status cell (ADR-024 §2) make the machine
 * active; on any other view `moveWith` stays inert metadata.
 */
export function movingMachineName(view: {
  readonly kind?: unknown;
  readonly moveWith?: unknown;
}): string | undefined {
  const prefix = 'stateMachine:';
  return (view.kind === 'kanban' || view.kind === 'list') &&
    typeof view.moveWith === 'string' &&
    view.moveWith.startsWith(prefix)
    ? view.moveWith.slice(prefix.length)
    : undefined;
}

type Config = Readonly<Record<string, unknown>>;
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** Value of `stateMachines.<machine>.optional.<key>` in a configuration object. */
export function optionalTransitionSetting(
  config: Config | undefined,
  machine: string,
  key: string,
): unknown {
  return record(
    record(record(record(config)?.stateMachines)?.[machine])?.optional,
  )?.[key];
}

/** Optional transitions are on only when the effective configuration says `true`. */
export function transitionEnabled(
  transition: StateTransitionDef,
  machine: string,
  config: Config | undefined,
): boolean {
  return (
    transition.optional === undefined ||
    optionalTransitionSetting(config, machine, transition.optional) === true
  );
}

/** The enabled edge `from → to`, or undefined. Command handlers re-check with this. */
export function findTransition(
  definition: StateMachineDef,
  machine: string,
  from: string,
  to: string,
  config: Config | undefined,
): StateTransitionDef | undefined {
  return definition.transitions.find(
    (transition) =>
      transition.from === from &&
      transition.to === to &&
      transitionEnabled(transition, machine, config),
  );
}

/** Typed declaration helper; validation happens when the module registers. */
export function defineStateMachine<const T extends StateMachineDef>(
  definition: T,
): T {
  return definition;
}

interface CommandShape {
  readonly name: string;
  readonly input: z.ZodType;
  readonly sources: readonly string[];
  readonly visibility: string;
  readonly risk: string;
  readonly inverse: { readonly kind: string };
}

/** Problems of a machine referenced by a board's or list's `moveWith`, as `[path, detail]`. */
export function stateMachineProblems(
  machine: string,
  value: unknown,
  context: {
    moduleId: string;
    view: {
      entity: string;
      kind?: string | undefined;
      groupBy?: string | undefined;
      columns?: readonly string[] | undefined;
    };
    columns: Readonly<
      Record<
        string,
        { kind: string; enumValues?: readonly string[] | undefined }
      >
    >;
    commands: ReadonlyMap<string, CommandShape>;
    configDefaults?: Config | undefined;
    /** Action forms of the module by `key` (ADR-026 §6.3). */
    actionForms?: ReadonlyMap<
      string,
      {
        entity: string;
        command: string;
        idInput: string;
        fields: readonly string[];
      }
    >;
  },
): [string, string][] {
  const path = `stateMachines.${machine}`;
  const parsed = stateMachineSchema.safeParse(value);
  if (!parsed.success) return [[path, 'invalid state machine definition']];
  const definition = parsed.data;
  const problems: [string, string][] = [];
  if (context.view.kind === 'list') {
    // ADR-024 §2: the list shows the state in a column; no groupBy, no cap.
    if (definition.entity !== context.view.entity)
      problems.push([`${path}.entity`, 'must match the list entity']);
    if (!context.view.columns?.includes(definition.field))
      problems.push([`${path}.field`, 'must be a column of the list']);
  } else {
    if (definition.entity !== context.view.entity)
      problems.push([`${path}.entity`, 'must match the board entity']);
    if (definition.field !== context.view.groupBy)
      problems.push([`${path}.field`, 'must match the board groupBy']);
  }
  const column = context.columns[definition.field];
  const values = column?.kind === 'enum' ? (column.enumValues ?? []) : [];
  if (!values.length) problems.push([`${path}.field`, 'requires enum column']);
  const pairs = new Set<string>();
  const formSources = new Set<string>();
  definition.transitions.forEach((transition, index) => {
    const at = `${path}.transitions.${String(index)}`;
    const pair = `${transition.from}\u0000${transition.to}`;
    if (pairs.has(pair)) problems.push([at, 'duplicate transition']);
    pairs.add(pair);
    if (transition.from === transition.to)
      problems.push([at, 'from and to must differ']);
    for (const side of ['from', 'to'] as const)
      if (!values.includes(transition[side]))
        problems.push([`${at}.${side}`, 'unknown enum value']);
    if (transition.optional !== undefined) {
      const setting = optionalTransitionSetting(
        context.configDefaults,
        machine,
        transition.optional,
      );
      if (setting !== undefined && typeof setting !== 'boolean')
        problems.push([
          `configDefaults.stateMachines.${machine}.optional.${transition.optional}`,
          'must be boolean',
        ]);
    }
    const command = context.commands.get(transition.command);
    if (
      !command ||
      !transition.command.startsWith(`${context.moduleId}.`) ||
      command.visibility !== 'public' ||
      !command.sources.includes('admin') ||
      command.risk !== 'write'
    ) {
      problems.push([
        `${at}.command`,
        'requires public admin write command of this module',
      ]);
      return;
    }
    if (command.inverse.kind !== 'command')
      problems.push([`${at}.command`, 'requires command inverse for undo']);
    const names = [
      transition.idInput,
      transition.toInput,
      transition.expectedFromInput,
    ];
    if (new Set(names).size !== names.length)
      problems.push([at, 'inputs must be distinct']);
    const schema = z.toJSONSchema(command.input, {
      io: 'input',
      unrepresentable: 'any',
    });
    const properties = record(schema.properties) ?? {};
    for (const name of names)
      if (!Object.hasOwn(properties, name))
        problems.push([`${at}.${name}`, 'not a top-level command input']);
    if (transition.form !== undefined) {
      // ADR-026 §6.3: the form collects the other inputs; the admin fills
      // id, target and source. The form validator checks the input shapes.
      const form = context.actionForms?.get(transition.form);
      if (
        !form ||
        form.entity !== definition.entity ||
        form.command !== transition.command ||
        form.idInput !== transition.idInput
      )
        problems.push([
          `${at}.form`,
          'requires action form of the same entity, command and idInput',
        ]);
      else if (
        form.fields.includes(transition.toInput) ||
        form.fields.includes(transition.expectedFromInput)
      )
        problems.push([`${at}.form`, 'target and source are not form fields']);
      // The detail page picks the edge by the record's state.
      const source = `${transition.from}\u0000${transition.form}`;
      if (formSources.has(source))
        problems.push([`${at}.form`, 'one edge per form and source state']);
      formSources.add(source);
      return;
    }
    // Exactly what the admin sends must be accepted, and only that.
    const sample = {
      [transition.idInput]: '00000000-0000-4000-8000-000000000000',
      [transition.toInput]: transition.to,
      [transition.expectedFromInput]: transition.from,
    };
    if (!command.input.safeParse(sample).success)
      problems.push([
        `${at}.command`,
        'input must accept id, target and source only',
      ]);
    if (
      command.input.safeParse({ ...sample, [transition.idInput]: 'not-a-uuid' })
        .success
    )
      problems.push([`${at}.idInput`, 'must be a UUID input']);
  });
  return problems;
}
