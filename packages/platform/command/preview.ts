import { createHash } from 'node:crypto';
import type { ChangeSetPreview } from '../../sdk/src/index.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
const machineColumns: ReadonlySet<string> = new Set();
/**
 * ADR-002 §4, ADR-026 Q2 (a): what the reviewer approved. Timestamps and the
 * columns `ignored` returns for a table (`derived` totals, `autoNumber` codes)
 * are issued by the machine, so a change in them alone needs no new approval.
 */
export function previewFingerprint(
  preview: Pick<
    ChangeSetPreview,
    'changes' | 'events' | 'followUps' | 'undoWarnings' | 'preconditions'
  >,
  ignored: (table: string) => ReadonlySet<string> = () => machineColumns,
): string {
  const fields = (
    table: string,
    value: Record<string, unknown> | undefined,
  ) => {
    if (!value) return value;
    const skipped = ignored(table);
    return Object.fromEntries(
      Object.entries(value).filter(
        ([key]) =>
          !['created_at', 'updated_at'].includes(key) && !skipped.has(key),
      ),
    );
  };
  const changes = preview.changes
    .map((change) => ({
      ...change,
      before: fields(change.table, change.before),
      after: fields(change.table, change.after),
    }))
    .sort((a, b) => canonical(a).localeCompare(canonical(b)));
  return createHash('sha256')
    .update(
      canonical({
        changes,
        events: preview.events,
        followUps: preview.followUps,
        ...(preview.undoWarnings ? { undoWarnings: preview.undoWarnings } : {}),
        ...(preview.preconditions
          ? { preconditions: preview.preconditions }
          : {}),
      }),
    )
    .digest('hex');
}
