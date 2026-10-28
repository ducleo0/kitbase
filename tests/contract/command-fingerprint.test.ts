import { expect, it } from 'vitest';
import { previewFingerprint } from '../../packages/platform/command/preview.js';

it('sorts changed rows and fields, ignores audit timestamps, and includes events and external effects', () => {
  const first = {
    table: 'probe.item',
    rowId: 'a',
    op: 'update' as const,
    before: { value: 1, updated_at: 'old' },
    after: { updated_at: 'now', value: 2 },
  };
  const second = { ...first, rowId: 'b' };
  const preview = {
    changes: [first, second],
    events: [{ type: 'probe.updated', aggregate: { type: 'item', id: 'a' } }],
    followUps: [
      {
        kind: 'external' as const,
        connector: 'probe',
        action: 'notify',
        costly: true,
        reversible: false as const,
      },
    ],
  };
  expect(previewFingerprint(preview)).toBe(
    previewFingerprint({
      ...preview,
      changes: [second, { ...first, after: { value: 2, updated_at: 'later' } }],
    }),
  );
  expect(previewFingerprint(preview)).not.toBe(
    previewFingerprint({ ...preview, events: [] }),
  );
  expect(previewFingerprint(preview)).not.toBe(
    previewFingerprint({ ...preview, followUps: [] }),
  );
  expect(previewFingerprint(preview)).not.toBe(
    previewFingerprint({
      ...preview,
      changes: [{ ...first, after: { value: 3 } }, second],
    }),
  );
});
