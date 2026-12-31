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

/**
 * ADR-026 §6.8 C (K01-P6): an admin-only field on a board/list edge, kept
 * when its form runs at once. `withRunNowEdges` drops `form` and remembers
 * that form's `doneKey` here so the caller can still say the right sentence.
 * Not part of the platform metadata: the zod schema keeps `form` as declared.
 */
export type RunNowEdge = Board['transitions'][number] & {
  doneKey?: string | undefined;
};

/** A board whose transitions may carry the admin-only `doneKey`. */
type RunNowBoard = Omit<Board, 'transitions'> & {
  transitions: RunNowEdge[];
};
type RunNowView = Omit<
  WorkspaceSchema['modules'][number]['views'][number],
  'board'
> & {
  board?: RunNowBoard | undefined;
};

/** Workspace schema whose edges may carry the admin-only `doneKey`. */
export type RunNowSchema = Omit<WorkspaceSchema, 'modules'> & {
  modules: (Omit<WorkspaceSchema['modules'][number], 'views'> & {
    views: RunNowView[];
  })[];
};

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
  if (!availableFor(form, record)) return undefined;
  // ADR-026 §6.8 D: an edit form in "…" opens its route; nothing is fixed.
  if (view.formMode === 'edit') return {};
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
 * `parent` on this entity whose `availableWhen` (on the parent's state) holds.
 * `availableWhen` only tidies the page; the command still checks the state.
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
      if (!input || !availableFor(view.form, record)) return [];
      return [{ view, fixed: { [input]: id } }];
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

/**
 * ADR-026 §6.8 E (K01-P6): an action form with no field, no lines, no
 * consequence sentence and no tone runs at once: no dialog. Read from the
 * form itself; the metadata has no flag.
 */
export function runsNow(view: FormView | undefined): boolean {
  const form = view?.form;
  return (
    view?.formMode === 'action' &&
    !!form &&
    form.fields.length === 0 &&
    form.lines === undefined &&
    form.valueLines === undefined &&
    form.bodyKey === undefined &&
    form.tone === undefined
  );
}

/**
 * ADR-026 §6.8 E: an edge whose form runs at once moves like an edge
 * without form (same command, idInput, target and source, ADR-026 §6.3), on
 * the board and in the status cell. The metadata keeps `form` as declared;
 * the admin drops it once, where it reads the metadata, and keeps the form's
 * `doneKey` on the edge for the toast (ADR-026 §6.8 C).
 */
export function withRunNowEdges(schema: WorkspaceSchema): RunNowSchema {
  const views = schema.modules.flatMap((module) => module.views);
  const runNowForm = (entity: string, key: string): FormView | undefined =>
    views.find(
      (view) =>
        view.kind === 'form' &&
        view.entity === entity &&
        view.formMode === 'action' &&
        view.form?.key === key &&
        runsNow(view),
    );
  return {
    ...schema,
    modules: schema.modules.map((module) => ({
      ...module,
      views: module.views.map((view) =>
        view.board?.transitions.some(
          (edge) =>
            edge.form !== undefined && runNowForm(view.entity, edge.form),
        )
          ? {
              ...view,
              board: {
                ...view.board,
                transitions: view.board.transitions.map((edge): RunNowEdge => {
                  if (edge.form === undefined) return edge;
                  const form = runNowForm(view.entity, edge.form);
                  if (!form) return edge;
                  const moved: RunNowEdge = {
                    ...edge,
                    doneKey: form.form?.doneKey,
                  };
                  delete moved.form;
                  return moved;
                }),
              },
            }
          : view,
      ),
    })),
  };
}

/**
 * ADR-026 §6.8 C (K01-P6): the toast after a form's command ran. `{code}` and
 * `{name}` are both the title of the source record (action form, form with
 * `parent`) or of the saved record (create without parent, edit). Without a
 * `doneKey`, its copy or a title: undefined, the caller keeps its generic
 * toast. A raw placeholder is never shown.
 */
export function doneMessage(
  doneKey: string | undefined,
  title: string | undefined,
  copy: Readonly<Partial<Record<string, string>>>,
): string | undefined {
  const text = doneKey === undefined ? undefined : copy[doneKey];
  // '—' is how the admin shows an empty value: no title yet.
  if (text === undefined || !title?.trim() || title.trim() === '—')
    return undefined;
  // The copy check allows only {code} and {name}; any other stays generic.
  if (/\{(?!(?:code|name)\})[^{}]*\}/.test(text)) return undefined;
  // A function replacer: a code holding `$&` stays as typed.
  return text.replace(/\{(code|name)\}/g, () => title);
}

/**
 * ADR-026 §6.3, §6.8 D: whether the record's state lets the form be offered.
 * `availableWhen` only tidies the page; the command still decides.
 */
export function availableFor(
  form: Pick<NonNullable<FormView['form']>, 'availableWhen'> | undefined,
  record: Readonly<Record<string, unknown>>,
): boolean {
  const when = form?.availableWhen;
  if (!when) return true;
  const value = record[when.field];
  return typeof value === 'string' && when.in.includes(value);
}

/**
 * ADR-026 §6.8 D: an edit form with `placement: 'menu'` joins the "…" menu
 * with the action forms, in the order of `admin.views`, when the record's
 * state allows it; the caller opens the edit route for it.
 */
export function withMenuEdit(
  actions: readonly FormView[],
  edit: FormView | undefined,
  order: readonly FormView[],
): FormView[] {
  if (edit?.form?.placement !== 'menu') return [...actions];
  const at = (view: FormView) => order.indexOf(view);
  return [...actions, edit].sort((a, b) => at(a) - at(b));
}
