// ADR-026 §6.7, components/K01.md §8: value lines of the Thuộc tính form.
import { describe, expect, it } from 'vitest';
import {
  addValue,
  emptyValueLine,
  enterValue,
  noticeTexts,
  parseValuePath,
  removeValue,
  splitTyped,
  typeValue,
  valueKey,
  valueLinesFromData,
  valueLinesPayload,
  valueMessages,
  type ValueLinesMeta,
} from './form-values.js';

const meta: ValueLinesMeta = {
  input: 'options',
  query: 'sample.get_options',
  min: 0,
  max: 2,
  fields: [
    { input: 'name', kind: 'text', labelKey: 'a', required: true },
    { input: 'values', kind: 'text_list', labelKey: 'b', required: true },
  ],
  keys: { line: 'l', add: 'a', remove: 'r' },
};
const counter = () => {
  let n = 0;
  return () => `u${String(++n)}`;
};

describe('splitTyped', () => {
  it.each([
    ['S, M, L', ['S', 'M', 'L']],
    ['S,', ['S', '']],
    ['  Đỏ', ['Đỏ']],
    ['Xanh dương ', ['Xanh dương ']],
    [',', ['']],
    ['S,,M', ['S', 'M']],
    ['', ['']],
  ])('%j gives %j', (text, parts) => {
    expect(splitTyped(text)).toEqual(parts);
  });
});

describe('value rows', () => {
  it('opens one blank line with one blank value when nothing is saved', () => {
    const lines = valueLinesFromData([], meta, counter());
    expect(lines).toEqual([
      { uid: 'u1', texts: {}, items: [{ uid: 'u2', text: '', saved: false }] },
    ]);
  });

  it('marks loaded values as saved', () => {
    const [line] = valueLinesFromData(
      [{ name: 'Size', values: ['S', 'M'] }],
      meta,
      counter(),
    );
    expect(line?.texts).toEqual({ name: 'Size' });
    expect(line?.items.map((item) => [item.text, item.saved])).toEqual([
      ['S', true],
      ['M', true],
    ]);
  });

  it('splits a pasted list into rows and focuses the last one', () => {
    const next = counter();
    const line = emptyValueLine(meta, next);
    const first = line.items[0]?.uid ?? '';
    const typed = typeValue(line, first, 'S, M, L', next);
    expect(typed.line.items.map((item) => item.text)).toEqual(['S', 'M', 'L']);
    expect(typed.focus).toBe(typed.line.items[2]?.uid);
  });

  it('never edits a saved value', () => {
    const [line] = valueLinesFromData(
      [{ name: 'Size', values: ['S'] }],
      meta,
      counter(),
    );
    if (!line) throw new Error('no line');
    const uid = line.items[0]?.uid ?? '';
    expect(typeValue(line, uid, 'X', counter()).line).toBe(line);
  });

  it('Enter adds a row after the last filled value, else moves down', () => {
    const next = counter();
    let line = emptyValueLine(meta, next);
    const first = line.items[0]?.uid ?? '';
    expect(enterValue(line, first, next).focus).toBeUndefined();
    line = typeValue(line, first, 'S', next).line;
    const added = enterValue(line, first, next);
    expect(added.line.items).toHaveLength(2);
    expect(enterValue(added.line, first, next).focus).toBe(added.focus);
  });

  it('removing the last value leaves one blank row', () => {
    const next = counter();
    const line = emptyValueLine(meta, next);
    const after = removeValue(line, line.items[0]?.uid ?? '', next);
    expect(after.items).toHaveLength(1);
    expect(after.items[0]?.text).toBe('');
    expect(addValue(after, next).line.items).toHaveLength(2);
  });
});

describe('valueLinesPayload', () => {
  it('drops blank values and blank lines and maps sent indices to rows', () => {
    const lines = [
      {
        uid: 'a',
        texts: { name: ' Màu ' },
        items: [
          { uid: 'a1', text: 'Đen', saved: true },
          { uid: 'a2', text: '  ', saved: false },
          { uid: 'a3', text: 'Trắng ', saved: false },
        ],
      },
      {
        uid: 'b',
        texts: { name: '' },
        items: [{ uid: 'b1', text: '', saved: false }],
      },
      { uid: 'c', texts: {}, items: [{ uid: 'c1', text: 'S', saved: false }] },
    ];
    const sent = valueLinesPayload(lines, meta);
    expect(sent.elements).toEqual([
      { name: 'Màu', values: ['Đen', 'Trắng'] },
      { name: '', values: ['S'] },
    ]);
    expect(sent.map).toEqual([
      { uid: 'a', items: ['a1', 'a3'] },
      { uid: 'c', items: ['c1'] },
    ]);
  });
});

describe('error paths of the sent array', () => {
  const map = [
    { uid: 'a', items: ['a1', 'a3'] },
    { uid: 'c', items: ['c1'] },
  ];
  it.each([
    ['options', {}],
    ['options.1', { line: 'c' }],
    ['options.0.name', { line: 'a', field: 'name' }],
    ['options.0.values', { line: 'a', field: 'values' }],
    ['options.0.values.1', { line: 'a', field: 'values', item: 'a3' }],
    ['options.5.name', undefined],
    ['other.0.name', undefined],
    ['options.0.values.1.x', undefined],
  ])('%s lands on %j', (path, target) => {
    expect(parseValuePath(path, 'options', map)).toEqual(target);
  });

  it('keys messages by line and field and marks invalid values', () => {
    expect(
      valueMessages(
        [
          { path: 'options.0.values.1', text: 'dup' },
          { path: 'options.0.values', text: 'second' },
          { path: 'options', text: 'too many' },
          { path: 'productId', text: 'ignored' },
        ],
        'options',
        map,
      ),
    ).toEqual({
      messages: { [valueKey('a', 'values')]: 'dup', options: 'too many' },
      invalid: ['a3'],
    });
  });
});

describe('noticeTexts', () => {
  const copy = {
    'catalog.option.preview': 'Sẽ có {total} biến thể: thêm {added}.',
    'catalog.option.first_variant': 'Loại hiện có thành {name}.',
    'other.preview': 'Không hiện',
  };
  it('keeps keys of the module in copy, formats numbers, in order', () => {
    expect(
      noticeTexts(
        [
          { key: 'catalog.option.preview', params: { total: 1200, added: 2 } },
          { key: 'other.preview' },
          { key: 'catalog.missing' },
          { key: 'catalog.option.first_variant', params: { name: 'Áo (Đen)' } },
        ],
        'catalog',
        copy,
        (value) => new Intl.NumberFormat('vi-VN').format(value),
      ),
    ).toEqual([
      'Sẽ có 1.200 biến thể: thêm 2.',
      'Loại hiện có thành Áo (Đen).',
    ]);
  });
});
