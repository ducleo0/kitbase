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
export function previewFingerprint(
  preview: Pick<
    ChangeSetPreview,
    'changes' | 'events' | 'followUps' | 'undoWarnings' | 'preconditions'
  >,
): string {
  const fields = (value: Record<string, unknown> | undefined) =>
    value &&
    Object.fromEntries(
      Object.entries(value).filter(
        ([key]) => !['created_at', 'updated_at'].includes(key),
      ),
    );
  const changes = preview.changes
    .map((change) => ({
      ...change,
      before: fields(change.before),
      after: fields(change.after),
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
