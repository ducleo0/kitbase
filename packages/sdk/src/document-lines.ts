// ADR-026 §6.1: a document command receives the whole current line array on
// edit (existing lines carry their id, new lines none, absent lines are
// removed) and diffs it itself. Pure helper shared by document modules.

export interface PlannedLine<Line> {
  /** Index in the submitted array; the line's position in the document. */
  index: number;
  line: Line;
}
export interface LineChangePlan<Line> {
  insert: PlannedLine<Line>[];
  keep: (PlannedLine<Line> & { id: string })[];
  remove: string[];
}
export type LinePlanResult<Line> =
  | { ok: true; plan: LineChangePlan<Line> }
  | {
      ok: false;
      reason: 'unknown_line' | 'duplicate_line';
      /** Rejection path `<input>.<index>.<lineIdInput>` (ADR-026 §6.5). */
      path: string;
    };

/**
 * Splits submitted lines into inserts, kept lines (to compare and update) and
 * removed ids. An id that is not a line of this document, or appears twice,
 * is rejected with the path of the offending element.
 */
export function planLineChanges<Line extends Readonly<Record<string, unknown>>>(
  existingIds: Iterable<string>,
  lines: readonly Line[],
  options: { input: string; lineIdInput: string },
): LinePlanResult<Line> {
  const existing = new Set(existingIds);
  const seen = new Set<string>();
  const plan: LineChangePlan<Line> = { insert: [], keep: [], remove: [] };
  for (const [index, line] of lines.entries()) {
    const id = line[options.lineIdInput];
    const path = `${options.input}.${String(index)}.${options.lineIdInput}`;
    if (id === undefined || id === null) {
      plan.insert.push({ index, line });
      continue;
    }
    if (typeof id !== 'string' || !existing.has(id))
      return { ok: false, reason: 'unknown_line', path };
    if (seen.has(id)) return { ok: false, reason: 'duplicate_line', path };
    seen.add(id);
    plan.keep.push({ index, line, id });
  }
  plan.remove = [...existing].filter((id) => !seen.has(id));
  return { ok: true, plan };
}

/** Rejection path of a line or of one of its inputs (ADR-026 §6.5). */
export const linePath = (input: string, index: number, field?: string) =>
  `${input}.${String(index)}${field === undefined ? '' : `.${field}`}`;
