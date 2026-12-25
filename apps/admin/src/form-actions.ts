// K01-P4: action forms and forms opened from a parent record (ADR-026 §6.3).
// Pure helpers: which forms a detail page offers and the inputs the admin
// fills for them. No I/O.
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';

export type FormView = WorkspaceSchema['modules'][number]['views'][number];
type Board = NonNullable<FormView['board']>;
type Edge = Pick<
  Board['transitions'][number],
  'idInput' | 'toInput' | 'expectedFromInput'
>;

export interface DetailAction {
  view: FormView;
  /** Inputs sent as they are, never shown: id, target, source, parent id. */
  fixed: Record<string, string>;
}

/** Id, target and source of a move along a board edge (ADR-019 §2). */
export const edgeInput = (
  edge: Edge,
  id: string,
  from: string,
  to: string,
): Record<string, string> => ({
  [edge.idInput]: id,
  [edge.toInput]: to,
  [edge.expectedFromInput]: from,
});

/** The fixed inputs of one action form on this record, or undefined when hidden. */
function action(
  view: FormView,
  record: Readonly<Record<string, unknown>>,
  id: string,
): Record<string, string> | undefined {
  const form = view.form;
  if (!form?.idInput) return undefined;
  const state = (field: string) =>
    typeof record[field] === 'string' ? record[field] : undefined;
  const when = form.availableWhen;
  if (when && !when.in.includes(state(when.field) ?? '')) return undefined;
  if (!form.transitions) return { [form.idInput]: id };
  // An edge form: the record's state picks the edge; none leaves it, no button.
  const edge = form.transitions.find(
    (candidate) => candidate.from === state(candidate.field),
  );
  return edge
    ? edgeInput({ ...edge, idInput: form.idInput }, id, edge.from, edge.to)
    : undefined;
}

/**
 * Forms a detail page offers, in manifest order: action forms of the entity
 * that apply to the record's state, then create forms of child records with
 * `parent` on this entity. `availableWhen` only tidies the page; the command
 * still checks the state.
 */
export function detailActions(
  record: Readonly<Record<string, unknown>>,
  actions: readonly FormView[],
  parents: readonly FormView[],
): DetailAction[] {
  const id = typeof record.id === 'string' ? record.id : undefined;
  if (!id) return [];
  return [
    ...actions.flatMap((view) => {
      const fixed = action(view, record, id);
      return fixed ? [{ view, fixed }] : [];
    }),
    ...parents.flatMap((view) => {
      const input = view.form?.parent?.input;
      return input ? [{ view, fixed: { [input]: id } }] : [];
    }),
  ];
}

/**
 * ADR-026 §6.3: an action form sends every field, not a patch. A blank
 * nullable field goes as null; a blank optional one is left out. Fixed
 * inputs come last so a field can never replace them.
 */
export function actionInput<
  F extends { input: string; nullable: boolean; kind?: string },
>(
  fields: readonly F[],
  values: Readonly<Record<string, string>>,
  toWire: (field: F, value: string) => unknown,
  fixed: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const value = (values[field.input] ?? '').trim();
    // An unticked box is a value (false), never a missing one.
    if (value !== '' || field.kind === 'bool')
      input[field.input] = toWire(field, value);
    else if (field.nullable) input[field.input] = null;
  }
  return { ...input, ...fixed };
}
