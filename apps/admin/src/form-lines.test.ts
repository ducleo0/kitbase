// K01-P3: pure line state of the generated form (ADR-026 §6.1, §6.2, §6.5).
import { describe, expect, it } from 'vitest';
import { parseWholeNumber } from '../../../packages/ui/src/index.js';
import {
  addPicked,
  applyDefaults,
  editLine,
  emptyLine,
  focusAfterRemove,
  headerDefaults,
  lineAddKey,
  lineElement,
  lineRemoveKey,
  tapPicked,
  linesChanged,
  linesFromInitial,
  linesFromRows,
  parseLinePath,
  type LinesMeta,
} from './form-lines.js';
import { quoteText } from './record-lines.js';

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

describe('prefilled lines (K01-P7, ADR-026 §6.9 B)', () => {
  const initial = {
    query: 'sample.initial_lines',
    input: 'itemId',
    quantityInput: 'quantity',
  };
  const initialMeta: LinesMeta = { ...meta, initial };
  const show = (_field: unknown, value: unknown) =>
    typeof value === 'number'
      ? `#${String(value)}`
      : typeof value === 'string'
        ? value
        : '';
  it('builds lines in query order with the title as the shown label', () => {
    let next = 0;
    const lines = linesFromInitial(
      [
        { title: 'Áo', values: { itemId: 'i1', quantity: 2, note: 'x' } },
        { title: 'Mũ', values: { itemId: 'i2', quantity: 0 } },
      ],
      initialMeta,
      initial,
      show,
      () => `q${String(++next)}`,
    );
    expect(lines).toEqual([
      {
        uid: 'q1',
        values: { itemId: 'i1', quantity: '#2', note: 'x' },
        choices: { itemId: { id: 'i1', label: 'Áo' } },
        edited: [],
        auto: [],
      },
      {
        uid: 'q2',
        values: { itemId: 'i2', quantity: '#0', note: '' },
        choices: { itemId: { id: 'i2', label: 'Mũ' } },
        edited: [],
        auto: [],
      },
    ]);
  });
  it('keeps a zero quantity row in the payload', () => {
    const zero = {
      ...emptyLine('z'),
      values: { itemId: 'i2', quantity: '0', note: '' },
    };
    expect(
      lineElement(zero, initialMeta, (field, value) =>
        field.input === initial.quantityInput ? Number(value) : value,
      ),
    ).toEqual({ itemId: 'i2', quantity: 0 });
  });
  it('leaves out a row whose item id is missing', () => {
    const lines = linesFromInitial(
      [{ title: 'Không mã', values: { quantity: 2 } }],
      initialMeta,
      initial,
      show,
      () => 'q1',
    );
    expect(lines).toEqual([]);
  });
});

describe('pick helpers (K01-P6, ADR-026 §6.8 A)', () => {
  const picker = {
    input: 'itemId',
    quantityInput: 'quantity',
    query: 'sample.pick_items',
    columns: [],
    keys: {
      title: 'sample.pick',
      hint: 'sample.hint',
      picked: 'sample.picked',
      submit: 'sample.submit',
    },
  };
  const quantity = {
    parse: (text: string) => (/^\d+$/.test(text) ? Number(text) : undefined),
    format: String,
  };
  let n = 0;
  const uid = () => `p${String((n += 1))}`;
  const a = { id: 'a', title: 'Áo' };
  const b = { id: 'b', title: 'Mũ' };
  it('counts taps and keeps the order of the first tap', () => {
    const picked = tapPicked(tapPicked(tapPicked([], a), b), a);
    expect(picked).toEqual([
      { id: 'a', title: 'Áo', count: 2 },
      { id: 'b', title: 'Mũ', count: 1 },
    ]);
  });
  it('adds one line per new item, only item and count, with its title', () => {
    const picked = tapPicked(tapPicked(tapPicked([], a), a), b);
    const result = addPicked([], picked, meta, picker, uid, quantity);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines.map((line) => line.values)).toEqual([
      { itemId: 'a', quantity: '2' },
      { itemId: 'b', quantity: '1' },
    ]);
    expect(result.lines[0]?.choices.itemId).toEqual({ id: 'a', label: 'Áo' });
    // The other inputs are left for the quote defaults (unit price).
    expect(result.lines[0]?.edited).toEqual([]);
  });
  it('adds the count to the first line of an item already on the form', () => {
    const saved = {
      ...emptyLine('s1'),
      id: 'line-1',
      values: { itemId: 'a', quantity: '3', note: 'x' },
    };
    const result = addPicked(
      [saved],
      tapPicked([], a),
      meta,
      picker,
      uid,
      quantity,
    );
    expect(result.ok && result.lines.map((line) => line.values)).toEqual([
      { itemId: 'a', quantity: '4', note: 'x' },
    ]);
  });
  it('adds nothing when the lines would pass max', () => {
    const lines = [emptyLine('x1'), emptyLine('x2')];
    const picked = tapPicked(tapPicked([], a), b);
    expect(addPicked(lines, picked, meta, picker, uid, quantity)).toEqual({
      ok: false,
    });
  });
});

describe('headerDefaults (K01-P6, ADR-026 §6.8 B)', () => {
  const fields = [{ input: 'channel' }, { input: 'buyer' }, { input: 'phone' }];
  const text = (_field: unknown, value: unknown) =>
    typeof value === 'string' ? value : '';
  const start = { values: {}, auto: [], edited: [] };
  it('fills empty inputs and refills the ones defaults filled', () => {
    const first = headerDefaults(
      start,
      { channel: 'shop', buyer: 'An' },
      fields,
      text,
    );
    expect(first.values).toEqual({ channel: 'shop', buyer: 'An' });
    expect(first.auto).toEqual(['channel', 'buyer']);
    const next = headerDefaults(
      first,
      { channel: 'web', buyer: 'Bình' },
      fields,
      text,
    );
    expect(next.values).toEqual({ channel: 'web', buyer: 'Bình' });
  });
  it('empties an input whose key left defaults; a missing defaults is empty', () => {
    const first = headerDefaults(
      start,
      { channel: 'shop', buyer: 'An' },
      fields,
      text,
    );
    const next = headerDefaults(first, { channel: 'shop' }, fields, text);
    expect(next.values).toEqual({ channel: 'shop', buyer: '' });
    expect(next.auto).toEqual(['channel']);
    expect(headerDefaults(next, undefined, fields, text).values).toEqual({
      channel: '',
      buyer: '',
    });
  });
  it('never changes an input the user typed in, even cleared, or prefill filled', () => {
    const state = {
      values: { channel: '', buyer: 'Chị Lan' },
      auto: [],
      edited: ['channel', 'buyer'],
    };
    expect(
      headerDefaults(state, { channel: 'shop', buyer: 'An' }, fields, text),
    ).toBe(state);
  });
  it('keeps a value nobody filled from defaults', () => {
    const state = { values: { phone: '0901' }, auto: [], edited: [] };
    expect(headerDefaults(state, { phone: '0902' }, fields, text)).toBe(state);
  });
  it('shows numbers as the form shows them', () => {
    const next = headerDefaults(
      start,
      { phone: 1200 },
      fields,
      (_field, value) => (typeof value === 'number' ? `n${String(value)}` : ''),
    );
    expect(next.values).toEqual({ phone: 'n1200' });
  });
});

describe('applyDefaults with numbers (K01-P6)', () => {
  it('fills a number default through toInput', () => {
    const line = { ...emptyLine('u1'), values: { itemId: id, quantity: '' } };
    const next = applyDefaults(line, { quantity: 2 }, meta, (_field, value) =>
      typeof value === 'number' ? String(value) : '',
    );
    expect(next.values.quantity).toBe('2');
    expect(applyDefaults(line, { quantity: 2 }, meta)).toBe(line);
  });
});

describe('typed line inputs and keyboard focus (K01-P7)', () => {
  const typed: LinesMeta = {
    ...meta,
    fields: [
      field('itemId', { field: 'item_id', kind: 'ref', required: true }),
      field('quantity', { field: 'quantity', kind: 'int', required: true }),
      field('price', { field: 'price', kind: 'money' }),
      field('flag', { field: 'flag', kind: 'bool' }),
    ],
  };
  // The form's own toWire: whole numbers in đồng, booleans as true/false.
  const wire = (f: LinesMeta['fields'][number], value: string) => {
    if (f.kind === 'int' || f.kind === 'money') {
      const parsed = parseWholeNumber(value, {
        money: f.kind === 'money',
        allowNegative: f.signed === true,
      });
      return parsed.ok ? parsed.value : value;
    }
    return f.kind === 'bool' ? value === 'true' : value;
  };
  it('sends false for an unticked box and a grouped int as its number', () => {
    const line = {
      ...emptyLine('a'),
      values: {
        itemId: 'i1',
        quantity: '1.250.000',
        flag: 'false',
      },
    };
    expect(lineElement(line, typed, wire)).toEqual({
      itemId: 'i1',
      quantity: 1250000,
      flag: false,
    });
  });
  it('sends a required unticked box as false, never leaving it out', () => {
    const required: LinesMeta = {
      ...typed,
      fields: [
        field('itemId', { field: 'item_id', kind: 'ref', required: true }),
        field('flag', { field: 'flag', kind: 'bool', required: true }),
      ],
    };
    const line = { ...emptyLine('a'), values: { itemId: 'i1' } };
    expect(lineElement(line, required, wire)).toEqual({
      itemId: 'i1',
      flag: false,
    });
  });
  it('shows a boolean quote default as the form shows it', () => {
    const line = { ...emptyLine('u1'), values: { itemId: 'i1' } };
    const next = applyDefaults(line, { flag: true }, typed, (_f, value) =>
      typeof value === 'boolean' ? String(value) : '',
    );
    expect(next.values.flag).toBe('true');
  });
  it('keeps a signed int negative only when the input allows it', () => {
    const signed: LinesMeta = {
      ...meta,
      fields: [
        field('adjust', {
          field: 'adjust',
          kind: 'int',
          signed: true,
          nullable: true,
        }),
      ],
    };
    const negative = { ...emptyLine('a'), values: { adjust: '-500' } };
    expect(lineElement(negative, signed, wire)).toEqual({ adjust: -500 });
    const unsigned = {
      ...signed,
      fields: [field('adjust', { field: 'adjust', kind: 'int' })],
    };
    // Unsigned: the text is what the user typed (validated before sending).
    expect(lineElement(negative, unsigned, wire)).toEqual({ adjust: '-500' });
  });
  it('focuses the next line after a removal, else the add button', () => {
    const lines = [emptyLine('a'), emptyLine('b'), emptyLine('c')];
    expect(focusAfterRemove(lines, 'a', typed)).toBe(
      // lineKey of the next line's first input.
      'line:b:itemId',
    );
    expect(focusAfterRemove(lines, 'b', typed)).toBe('line:c:itemId');
    expect(focusAfterRemove(lines, 'c', typed)).toBe(lineAddKey('lines'));
    expect(focusAfterRemove(lines, 'gone', typed)).toBeUndefined();
  });
  it('uses the remove button of a next line with no field', () => {
    const noFields: LinesMeta = { ...typed, fields: [] };
    const lines = [emptyLine('a'), emptyLine('b')];
    expect(focusAfterRemove(lines, 'a', noFields)).toBe(lineRemoveKey('b'));
  });
});

describe('quoteText (K01-P7)', () => {
  const column = (kind: string) => ({ field: 'amount', kind });
  it('formats whole numbers and money with the shared formatters', () => {
    expect(quoteText(column('money'), 1200000)).toBe('1.200.000\u00a0₫');
    expect(quoteText(column('int'), 1250000)).toBe('1.250.000');
    expect(quoteText(column('money'), -500)).toBe('-500\u00a0₫');
  });
  it('shows a dash for non-safe integers and keeps strings as typed', () => {
    expect(quoteText(column('money'), 1.5)).toBe('—');
    expect(quoteText(column('int'), Number.MAX_SAFE_INTEGER + 1)).toBe('—');
    expect(quoteText(column('int'), Number.NaN)).toBe('—');
    expect(quoteText(column('text'), 'tự do')).toBe('tự do');
    expect(quoteText(column('text'), '')).toBe('—');
    expect(quoteText(column('int'), null)).toBe('—');
  });
});
