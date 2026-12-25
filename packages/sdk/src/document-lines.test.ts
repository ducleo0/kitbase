// K01-P3 (ADR-026 §6.1): the whole-array edit contract of document lines.
import { describe, expect, it } from 'vitest';
import { linePath, planLineChanges } from './document-lines.js';

const options = { input: 'lines', lineIdInput: 'lineId' };
const a = '00000000-0000-4000-8000-00000000000a';
const b = '00000000-0000-4000-8000-00000000000b';
const c = '00000000-0000-4000-8000-00000000000c';

describe('planLineChanges', () => {
  it('keeps lines with an id, inserts lines without one, removes absent ones', () => {
    const result = planLineChanges(
      [a, b, c],
      [
        { lineId: c, quantity: '2' },
        { quantity: '1' },
        { lineId: a, quantity: '5' },
      ],
      options,
    );
    expect(result).toEqual({
      ok: true,
      plan: {
        keep: [
          { index: 0, id: c, line: { lineId: c, quantity: '2' } },
          { index: 2, id: a, line: { lineId: a, quantity: '5' } },
        ],
        insert: [{ index: 1, line: { quantity: '1' } }],
        remove: [b],
      },
    });
  });

  it('treats a null id as a new line and an empty array as removing all', () => {
    expect(planLineChanges([a], [{ lineId: null }], options)).toMatchObject({
      ok: true,
      plan: { insert: [{ index: 0 }], keep: [], remove: [a] },
    });
    expect(planLineChanges([a, b], [], options)).toEqual({
      ok: true,
      plan: { insert: [], keep: [], remove: [a, b] },
    });
  });

  it('rejects an id of another document or a repeated id at its element path', () => {
    expect(
      planLineChanges([a], [{ lineId: a }, { lineId: b }], options),
    ).toEqual({ ok: false, reason: 'unknown_line', path: 'lines.1.lineId' });
    expect(
      planLineChanges([a], [{ lineId: a }, { lineId: a }], options),
    ).toEqual({ ok: false, reason: 'duplicate_line', path: 'lines.1.lineId' });
    expect(planLineChanges([a], [{ lineId: 7 }], options)).toMatchObject({
      ok: false,
      reason: 'unknown_line',
    });
  });

  it('builds line and element paths (ADR-026 §6.5)', () => {
    expect(linePath('lines', 2)).toBe('lines.2');
    expect(linePath('lines', 2, 'quantity')).toBe('lines.2.quantity');
  });
});
