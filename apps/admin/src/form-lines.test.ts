// K01-P3: pure line state of the generated form (ADR-026 §6.1, §6.2, §6.5).
import { describe, expect, it } from 'vitest';
import {
  applyDefaults,
  editLine,
  emptyLine,
  lineElement,
  linesChanged,
  linesFromRows,
  parseLinePath,
  type LinesMeta,
} from './form-lines.js';

const field = (input: string, extra: Partial<LinesMeta['fields'][number]>) => ({
  input,
  field: input,
  kind: 'text' as const,
  required: false,
  nullable: false,
  ...extra,
});
const meta: LinesMeta = {
  input: 'lines',
  entity: 'sample.line',
  labelKey: 'sample.lines',
  query: 'sample.lines',
  parentColumn: 'doc_id',
  lineIdInput: 'lineId',
  min: 1,
  max: 3,
  fields: [
    field('itemId', { field: 'item_id', kind: 'ref', required: true }),
    field('quantity', { required: true }),
    field('note', { nullable: true }),
  ],
};
const same = (_field: unknown, value: unknown) =>
  typeof value === 'string' ? value : '';
const wire = (_field: unknown, value: string) => value;
const id = '00000000-0000-4000-8000-0000000000a1';

describe('document lines state', () => {
  it('loads saved rows with ids and ref titles', () => {
    let next = 0;
    const lines = linesFromRows(
      [
        {
          id,
          item_id: 'i1',
          quantity: '2',
          note: null,
          refs: { item_id: { id: 'i1', title: 'Áo', hidden: false } },
        },
        { quantity: '9' },
      ],
      meta,
      same,
      () => `u${String(++next)}`,
    );
    expect(lines).toEqual([
      {
        uid: 'u1',
        id,
        values: { itemId: 'i1', quantity: '2', note: '' },
        choices: { itemId: { id: 'i1', label: 'Áo' } },
        edited: [],
        auto: [],
      },
    ]);
  });

  it('sends saved lines with their id and blanks as null, new lines without id', () => {
    const saved = {
      ...emptyLine('a'),
      id,
      values: { itemId: 'i1', quantity: '2', note: ' ' },
    };
    expect(lineElement(saved, meta, wire)).toEqual({
      lineId: id,
      itemId: 'i1',
      quantity: '2',
      note: null,
    });
    const added = {
      ...emptyLine('b'),
      values: { itemId: 'i2', quantity: '', note: '' },
    };
    expect(lineElement(added, meta, wire)).toEqual({ itemId: 'i2' });
  });

  it('detects added, removed, reordered and edited lines', () => {
    const one = { ...emptyLine('a'), id, values: { quantity: '1' } };
    const two = { ...emptyLine('b'), values: { quantity: '2' } };
    expect(linesChanged([one], [one], meta)).toBe(false);
    expect(linesChanged([one], [one, two], meta)).toBe(true);
    expect(linesChanged([one, two], [two, one], meta)).toBe(true);
    expect(linesChanged([one], [], meta)).toBe(true);
    expect(linesChanged([one], [editLine(one, 'quantity', '3')], meta)).toBe(
      true,
    );
  });

  it('maps line paths to the line that was on screen when sent', () => {
    const uids = ['a', 'b', 'c'];
    expect(parseLinePath('lines.2.quantity', meta, uids)).toEqual({
      uid: 'c',
      input: 'quantity',
    });
    expect(parseLinePath('lines.1', meta, uids)).toEqual({ uid: 'b' });
    // Unknown input of a line still marks the line.
    expect(parseLinePath('lines.0.price', meta, uids)).toEqual({ uid: 'a' });
    for (const path of [
      'lines.3',
      'lines.01',
      'other.0',
      'lines',
      'lines.0.a.b',
    ])
      expect(parseLinePath(path, meta, uids)).toBeUndefined();
  });

  it('fills only empty or earlier-default inputs, never a user edit', () => {
    let line = editLine(emptyLine('a'), 'itemId', 'i1');
    line = applyDefaults(line, { quantity: '1', note: 'x' }, meta);
    expect(line.values).toMatchObject({ quantity: '1', note: 'x' });
    expect(line.auto).toEqual(['quantity', 'note']);
    // A newer default replaces an untouched default.
    line = applyDefaults(line, { quantity: '2' }, meta);
    expect(line.values.quantity).toBe('2');
    // Once the user types, defaults never overwrite.
    line = editLine(line, 'quantity', '5');
    expect(applyDefaults(line, { quantity: '1' }, meta).values.quantity).toBe(
      '5',
    );
    // Cleared by the user: still theirs.
    line = editLine(line, 'quantity', '');
    expect(applyDefaults(line, { quantity: '1' }, meta).values.quantity).toBe(
      '',
    );
    // A value loaded from the record is not a default either.
    const saved = { ...emptyLine('b'), id, values: { quantity: '7' } };
    expect(applyDefaults(saved, { quantity: '1' }, meta)).toBe(saved);
    // The line field set bounds what defaults may touch.
    expect(applyDefaults(saved, { cost: '1' }, meta)).toBe(saved);
  });
});
