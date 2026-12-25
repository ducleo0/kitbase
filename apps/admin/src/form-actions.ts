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

/**
 * K01-P5 (#310, components/K01.md §7.1): the commands a detail page shows.
 * A `tone: 'danger'` form is never the primary action, even when it is the
 * only one: it sits last in the "…" menu, after a separator when other
 * commands come before it (the approved demo drops a leading separator).
 * Forms without a tone keep the K01-P4 order.
 */
export function arrangeActions<A extends { view: FormView }>(
  offered: readonly A[],
): { primary: A | undefined; more: A[]; danger: A[] } {
  const danger = offered.filter(
    (action) => action.view.form?.tone === 'danger',
  );
  const calm = offered.filter((action) => action.view.form?.tone !== 'danger');
  // ADR-026 §6.7: `placement: 'menu'` is never primary; it follows the other
  // commands in "…", before the danger group.
  const placed = calm.filter(
    (action) => action.view.form?.placement !== 'menu',
  );
  const menu = calm.filter((action) => action.view.form?.placement === 'menu');
  const [primary, ...more] = placed;
  return { primary, more: [...more, ...menu], danger };
}

/**
 * K01-P5: title of a command dialog (or of the page a parent form with lines
 * opens as). With `titleKey` the copy is filled with the source record's
 * `titleField` value for both `{code}` and `{name}`, and there is no subtitle;
 * without it the K01-P4 title and subtitle stay.
 */
export function dialogHeading(
  form:
    Pick<NonNullable<FormView['form']>, 'labelKey' | 'titleKey'> | undefined,
  copy: (key: string | undefined) => string,
  source: string | undefined,
): { title: string; subtitle: string | undefined } {
  if (form?.titleKey !== undefined && source !== undefined)
    return {
      // A function replacer: a code holding `$&` stays as typed.
      title: copy(form.titleKey).replace(/\{(code|name)\}/g, () => source),
      subtitle: undefined,
    };
  return { title: copy(form?.labelKey), subtitle: source };
}

/**
 * K01-P5: first values of the inputs in `prefill`, from the source row the
 * admin already read (detail page, board card). A missing or empty column
 * leaves the input blank; nothing is requested.
 */
export function prefillValues<F extends { input: string }>(
  fields: readonly F[],
  prefill: Readonly<Record<string, string>> | undefined,
  row: Readonly<Record<string, unknown>> | undefined,
  toInput: (field: F, value: unknown) => string,
): Record<string, string> {
  if (!prefill || !row) return {};
  const values: Record<string, string> = {};
  for (const field of fields) {
    const column = prefill[field.input];
    if (column === undefined || !Object.hasOwn(row, column)) continue;
    const value = row[column];
    if (value === null || value === undefined) continue;
    const text = toInput(field, value);
    if (text !== '') values[field.input] = text;
  }
  return values;
}
