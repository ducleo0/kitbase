// C16-S07: pure helpers for the refs the server returns for a Relation field
// (`include.refs`, ADR-025 §3.5). No React, no I/O.
import { z } from 'zod';
import { vi } from './i18n/vi.js';

export interface RelationRef {
  id: string;
  title: string | null;
  hidden: boolean;
  missing?: boolean;
}

const relationRefEntry = z.object({
  id: z.string(),
  title: z.string().nullable(),
  hidden: z.boolean(),
  missing: z.boolean().optional(),
});

const toRef = (value: unknown): RelationRef | undefined => {
  const parsed = relationRefEntry.safeParse(value);
  if (!parsed.success) return undefined;
  const { id, title, hidden, missing } = parsed.data;
  return missing === undefined
    ? { id, title, hidden }
    : { id, title, hidden, missing };
};

/**
 * One Relation field of a row: `row.refs['custom.<key>']` is an object for a
 * single-record field or an array for a multiple one; wrong shapes give [].
 */
export function relationRefs(
  row: Record<string, unknown>,
  field: string,
): RelationRef[] {
  const refs = z.record(z.string(), z.unknown()).safeParse(row.refs);
  if (!refs.success) return [];
  const entry = refs.data[field];
  if (entry === undefined || entry === null) return [];
  const items = Array.isArray(entry) ? entry : [entry];
  return items.flatMap((item) => {
    const ref = toRef(item);
    return ref ? [ref] : [];
  });
}

/** The text of a Relation column: hidden once as no_access, missing/blank `—`. */
export function relationText(refs: readonly RelationRef[]): string {
  const parts: string[] = [];
  let denied = false;
  for (const ref of refs) {
    if (ref.hidden) {
      if (!denied) {
        denied = true;
        parts.push(vi['admin.no_access']);
      }
      continue;
    }
    parts.push(ref.missing || ref.title === null ? '—' : ref.title);
  }
  return parts.length ? parts.join(', ') : '—';
}
