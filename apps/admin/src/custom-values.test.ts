import { describe, expect, it } from 'vitest';
import type { CustomFieldMeta } from './custom-field.js';
import {
  customEditText,
  customFormText,
  customPayload,
  customRejection,
  flattenCustom,
  formatCustom,
  nextOptionColor,
  parseCustom,
  sameCustomValue,
  selectableOptions,
} from './custom-values.js';
import { vi } from './i18n/vi.js';

const meta = (
  patch: Partial<CustomFieldMeta> & { kind: string },
): CustomFieldMeta => ({
  id: '00000000-0000-4000-8000-000000000001',
  key: 'f',
  label: 'Trường',
  pii: false,
  position: 0,
  sortable: false,
  ...patch,
});

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const options = [
  { value: 'a', label: 'Mới', archived: false, color: 1 },
  { value: 'b', label: 'Cũ', archived: true, color: 2 },
  { value: 'c', label: 'Đang làm', archived: false, color: 3 },
];
const enumMeta = meta({ kind: 'enum', enumValues: options });
const multiMeta = meta({ kind: 'multi_select', enumValues: options });

describe('flattenCustom', () => {
  it('adds custom.<key> for each custom entry without changing the row', () => {
    const row = { id: '1', title: 'A', custom: { a: 1, b: 'x' } };
    expect(flattenCustom(row)).toEqual({
      id: '1',
      title: 'A',
      custom: { a: 1, b: 'x' },
      'custom.a': 1,
      'custom.b': 'x',
    });
    expect(row).toEqual({ id: '1', title: 'A', custom: { a: 1, b: 'x' } });
  });

  it('returns the row unchanged when it has no custom object', () => {
    expect(flattenCustom({ id: '1' })).toEqual({ id: '1' });
    expect(flattenCustom({ id: '1', custom: null })).toEqual({
      id: '1',
      custom: null,
    });
  });

  it('feeds each custom column path with its display text', () => {
    const row = flattenCustom({
      id: '1',
      custom: { f: 'b', n: 4, u: 'https://www.mocan.vn/a' },
    });
    expect(formatCustom(enumMeta, row['custom.f'])).toBe('Cũ (đã ẩn)');
    expect(formatCustom(meta({ kind: 'rating' }), row['custom.n'])).toBe(
      '4/5 sao',
    );
    expect(formatCustom(meta({ kind: 'url' }), row['custom.u'])).toBe(
      'mocan.vn',
    );
    expect(formatCustom(meta({ kind: 'text' }), row['custom.missing'])).toBe(
      '—',
    );
  });
});

describe('formatCustom', () => {
  it('formats number with its scale', () => {
    expect(formatCustom(meta({ kind: 'number', scale: 0 }), 1096)).toBe(
      '1.096',
    );
    expect(formatCustom(meta({ kind: 'number', scale: 1 }), 1234.5)).toBe(
      '1.234,5',
    );
    expect(formatCustom(meta({ kind: 'number', scale: 4 }), 1234.5678)).toBe(
      '1.234,5678',
    );
    expect(formatCustom(meta({ kind: 'number' }), 12)).toBe('12');
    expect(formatCustom(meta({ kind: 'number', scale: 1 }), null)).toBe('—');
  });

  it('formats money, including negative amounts', () => {
    expect(formatCustom(meta({ kind: 'money' }), 1250000)).toBe(
      '1.250.000\u00a0₫',
    );
    expect(formatCustom(meta({ kind: 'money' }), -1250000)).toBe(
      '-1.250.000\u00a0₫',
    );
  });

  it('shows boolean as Có/Không, treating absent as Không', () => {
    expect(formatCustom(meta({ kind: 'bool' }), true)).toBe(
      vi['admin.bool_yes'],
    );
    expect(formatCustom(meta({ kind: 'bool' }), undefined)).toBe(
      vi['admin.bool_no'],
    );
    expect(formatCustom(meta({ kind: 'bool' }), false)).toBe(
      vi['admin.bool_no'],
    );
  });

  it('formats date and datetime in Vietnam time', () => {
    expect(formatCustom(meta({ kind: 'date' }), '2026-10-22')).toBe(
      '22/10/2026',
    );
    expect(
      formatCustom(meta({ kind: 'datetime' }), '2026-10-22T07:30:00.000Z'),
    ).toBe('22/10/2026 14:30');
  });

  it('formats enum and multi_select labels, marking archived options', () => {
    expect(formatCustom(enumMeta, 'a')).toBe('Mới');
    expect(formatCustom(enumMeta, 'b')).toBe('Cũ (đã ẩn)');
    expect(formatCustom(enumMeta, 'gone')).toBe('—');
    expect(formatCustom(multiMeta, ['a', 'c'])).toBe('Mới, Đang làm');
    expect(formatCustom(multiMeta, ['b', 'a'])).toBe('Cũ (đã ẩn), Mới');
    expect(formatCustom(multiMeta, [])).toBe('—');
  });

  it('formats url as a short domain and keeps a broken one as typed', () => {
    expect(formatCustom(meta({ kind: 'url' }), 'https://www.mocan.vn/a')).toBe(
      'mocan.vn',
    );
    expect(formatCustom(meta({ kind: 'url' }), 'not a url')).toBe('not a url');
  });

  it('formats rating as n/5 sao', () => {
    expect(formatCustom(meta({ kind: 'rating' }), 4)).toBe('4/5 sao');
  });

  it('shows text-like kinds as their string and unknown kinds safely', () => {
    for (const kind of ['text', 'longtext', 'phone', 'email'])
      expect(formatCustom(meta({ kind }), 'xin chào')).toBe('xin chào');
    expect(formatCustom(meta({ kind: 'future' }), 'abc')).toBe('abc');
    expect(formatCustom(meta({ kind: 'future' }), { nested: 1 })).toBe('—');
  });
});

describe('customEditText', () => {
  it('starts from the right text for each kind', () => {
    expect(customEditText(meta({ kind: 'number', scale: 1 }), 12.5)).toBe(
      '12,5',
    );
    expect(customEditText(meta({ kind: 'number', scale: 1 }), 12)).toBe('12,0');
    expect(customEditText(meta({ kind: 'number', scale: 0 }), 1096)).toBe(
      '1096',
    );
    expect(customEditText(meta({ kind: 'money' }), 1250000)).toBe('1.250.000');
    expect(customEditText(meta({ kind: 'money' }), -5000)).toBe('-5.000');
    expect(customEditText(meta({ kind: 'date' }), '2026-10-22')).toBe(
      '2026-10-22',
    );
    expect(
      customEditText(meta({ kind: 'datetime' }), '2026-10-22T07:30:00.000Z'),
    ).toBe('2026-10-22T14:30');
    expect(customEditText(meta({ kind: 'rating' }), 4)).toBe('4');
    expect(customEditText(meta({ kind: 'bool' }), true)).toBe('true');
    expect(customEditText(meta({ kind: 'bool' }), undefined)).toBe('');
    expect(customEditText(meta({ kind: 'text' }), 'abc')).toBe('abc');
    expect(customEditText(meta({ kind: 'text' }), null)).toBe('');
    expect(customEditText(meta({ kind: 'number', scale: 1 }), null)).toBe('');
  });
});

describe('parseCustom', () => {
  it('treats blank as clearing the key', () => {
    expect(parseCustom(meta({ kind: 'text' }), '   ')).toEqual({
      ok: true,
      value: null,
    });
    expect(parseCustom(meta({ kind: 'number', scale: 1 }), '')).toEqual({
      ok: true,
      value: null,
    });
  });

  it('clears text, phone, email and url when empty or only spaces', () => {
    for (const kind of ['text', 'phone', 'email', 'url'])
      for (const text of ['', '   '])
        expect(parseCustom(meta({ kind }), text)).toEqual({
          ok: true,
          value: null,
        });
  });

  it('parses number with comma decimals and grouped thousands', () => {
    const one = meta({ kind: 'number', scale: 1 });
    expect(parseCustom(one, '12,5')).toEqual({ ok: true, value: 12.5 });
    expect(parseCustom(one, '1.234,5')).toEqual({ ok: true, value: 1234.5 });
    expect(parseCustom(one, '1234,5')).toEqual({ ok: true, value: 1234.5 });
    expect(parseCustom(one, '-1.234,5')).toEqual({ ok: true, value: -1234.5 });
    expect(parseCustom(meta({ kind: 'number', scale: 0 }), '1.096')).toEqual({
      ok: true,
      value: 1096,
    });
  });

  it('rejects bad numbers with the right copy', () => {
    const one = meta({ kind: 'number', scale: 1 });
    expect(parseCustom(one, '12,55')).toEqual({
      ok: false,
      message: fill(vi['admin.invalid_decimals'], { n: '1' }),
    });
    expect(parseCustom(meta({ kind: 'number', scale: 0 }), '12,5')).toEqual({
      ok: false,
      message: vi['admin.invalid_whole'],
    });
    for (const text of ['abc', '1.23,4', '12.5'])
      expect(parseCustom(one, text)).toEqual({
        ok: false,
        message: vi['admin.invalid_number'],
      });
    expect(parseCustom(one, '1234567890123456')).toEqual({
      ok: false,
      message: vi['admin.invalid_number'],
    });
  });

  it('parses money as whole đồng (AC4) and rejects bad amounts', () => {
    const money = meta({ kind: 'money' });
    expect(parseCustom(money, '1250000')).toEqual({
      ok: true,
      value: 1250000,
    });
    expect(parseCustom(money, '1.250.000')).toEqual({
      ok: true,
      value: 1250000,
    });
    expect(parseCustom(money, '12a')).toEqual({
      ok: false,
      message: vi['admin.invalid_money'],
    });
    expect(parseCustom(money, '1000000000000000')).toEqual({
      ok: false,
      message: vi['admin.invalid_money'],
    });
    // ADR-025 §2: negative amounts (debt) are accepted, bad signs are not.
    expect(parseCustom(money, '-5000')).toEqual({ ok: true, value: -5000 });
    expect(parseCustom(money, '-5.000')).toEqual({ ok: true, value: -5000 });
    expect(parseCustom(money, '-1.250.000 ₫')).toEqual({
      ok: true,
      value: -1250000,
    });
    for (const bad of ['--5', '5-', '-', '-1000000000000000'])
      expect(parseCustom(money, bad)).toEqual({
        ok: false,
        message: vi['admin.invalid_money'],
      });
    const edit = customEditText(money, -5000);
    expect(edit).toBe('-5.000');
    expect(parseCustom(money, edit)).toEqual({ ok: true, value: -5000 });
  });

  it('accepts links with or without scheme and rejects unsafe ones', () => {
    const url = meta({ kind: 'url' });
    expect(parseCustom(url, 'mocan.vn')).toEqual({
      ok: true,
      value: 'https://mocan.vn/',
    });
    expect(parseCustom(url, 'https://mocan.vn/a')).toEqual({
      ok: true,
      value: 'https://mocan.vn/a',
    });
    for (const text of ['ftp://x', 'https://u:p@x.vn'])
      expect(parseCustom(url, text)).toEqual({
        ok: false,
        message: vi['admin.invalid_link'],
      });
  });

  it('checks email, text length and rating', () => {
    expect(parseCustom(meta({ kind: 'email' }), 'a@b.vn')).toEqual({
      ok: true,
      value: 'a@b.vn',
    });
    expect(parseCustom(meta({ kind: 'email' }), 'khong phai')).toEqual({
      ok: false,
      message: vi['admin.invalid_email'],
    });
    expect(parseCustom(meta({ kind: 'text' }), 'a'.repeat(500))).toEqual({
      ok: true,
      value: 'a'.repeat(500),
    });
    expect(parseCustom(meta({ kind: 'text' }), 'a'.repeat(501))).toEqual({
      ok: false,
      message: fill(vi['admin.invalid_long'], { max: '500' }),
    });
    expect(parseCustom(meta({ kind: 'longtext' }), 'a'.repeat(5001))).toEqual({
      ok: false,
      message: fill(vi['admin.invalid_long'], { max: '5000' }),
    });
    expect(parseCustom(meta({ kind: 'rating' }), '4')).toEqual({
      ok: true,
      value: 4,
    });
    expect(parseCustom(meta({ kind: 'rating' }), '6')).toEqual({
      ok: false,
      message: vi['admin.choice_gone'],
    });
    expect(parseCustom(meta({ kind: 'rating' }), '0')).toEqual({
      ok: false,
      message: vi['admin.choice_gone'],
    });
  });

  it('parses date and converts datetime from Vietnam time to UTC', () => {
    expect(parseCustom(meta({ kind: 'date' }), '2026-10-22')).toEqual({
      ok: true,
      value: '2026-10-22',
    });
    expect(parseCustom(meta({ kind: 'date' }), '2026-02-30').ok).toBe(false);
    expect(parseCustom(meta({ kind: 'datetime' }), '2026-10-22T14:30')).toEqual(
      { ok: true, value: '2026-10-22T07:30:00.000Z' },
    );
    expect(parseCustom(meta({ kind: 'datetime' }), '2026-10-22T25:00').ok).toBe(
      false,
    );
  });

  it('handles bool and enum', () => {
    expect(parseCustom(meta({ kind: 'bool' }), 'true')).toEqual({
      ok: true,
      value: true,
    });
    expect(parseCustom(meta({ kind: 'bool' }), 'false')).toEqual({
      ok: true,
      value: null,
    });
    expect(parseCustom(enumMeta, 'a')).toEqual({ ok: true, value: 'a' });
  });

  it('reads a multi-select form value as its list, empty as null', () => {
    expect(parseCustom(multiMeta, JSON.stringify(['a', 'b']))).toEqual({
      ok: true,
      value: ['a', 'b'],
    });
    expect(parseCustom(multiMeta, JSON.stringify([]))).toEqual({
      ok: true,
      value: null,
    });
    expect(parseCustom(multiMeta, '')).toEqual({ ok: true, value: null });
    expect(parseCustom(multiMeta, 'not json').ok).toBe(false);
  });
});

describe('customRejection', () => {
  it('maps core rejection codes to copy from copy/vi.md', () => {
    expect(customRejection('platform.custom_field.too_large')).toBe(
      vi['admin.custom_too_large'],
    );
    expect(customRejection('platform.custom_field.invalid_number')).toBe(
      vi['admin.invalid_number'],
    );
    expect(customRejection('platform.custom_field.invalid_money')).toBe(
      vi['admin.invalid_money'],
    );
    expect(customRejection('platform.custom_field.invalid_url')).toBe(
      vi['admin.invalid_link'],
    );
    expect(customRejection('platform.custom_field.invalid_phone')).toBe(
      vi['contacts.error.invalid_phone'],
    );
    expect(customRejection('platform.custom_field.invalid_email')).toBe(
      vi['admin.invalid_email'],
    );
    for (const code of [
      'platform.custom_field.invalid_enum',
      'platform.custom_field.invalid_multi_select',
      'platform.custom_field.invalid_rating',
      'platform.custom_field.relation_unavailable',
    ])
      expect(customRejection(code)).toBe(vi['admin.choice_gone']);
  });

  it('leaves text kinds and unknown codes to the generic sentence', () => {
    expect(customRejection('platform.custom_field.invalid_text')).toBe(
      undefined,
    );
    expect(customRejection('platform.custom_field.invalid_longtext')).toBe(
      undefined,
    );
    expect(customRejection('something.else')).toBe(undefined);
    expect(customRejection(undefined)).toBe(undefined);
  });
});

describe('selectableOptions', () => {
  it('keeps active options and archived ones already held by the record', () => {
    expect(selectableOptions(enumMeta, 'b')).toEqual([
      { value: 'a', label: 'Mới', color: 1, archived: false },
      { value: 'b', label: 'Cũ', color: 2, archived: true },
      { value: 'c', label: 'Đang làm', color: 3, archived: false },
    ]);
    expect(selectableOptions(enumMeta, 'a')).toEqual([
      { value: 'a', label: 'Mới', color: 1, archived: false },
      { value: 'c', label: 'Đang làm', color: 3, archived: false },
    ]);
    expect(selectableOptions(multiMeta, ['c', 'b'])).toEqual([
      { value: 'a', label: 'Mới', color: 1, archived: false },
      { value: 'b', label: 'Cũ', color: 2, archived: true },
      { value: 'c', label: 'Đang làm', color: 3, archived: false },
    ]);
    expect(selectableOptions(multiMeta, null)).toEqual([
      { value: 'a', label: 'Mới', color: 1, archived: false },
      { value: 'c', label: 'Đang làm', color: 3, archived: false },
    ]);
  });
});

describe('nextOptionColor', () => {
  it('picks the lowest unused color then wraps after six', () => {
    expect(nextOptionColor([])).toBe(1);
    expect(nextOptionColor([{ color: 1 }, { color: 3 }])).toBe(2);
    const all = [1, 2, 3, 4, 5, 6].map((color) => ({ color }));
    expect(nextOptionColor(all)).toBe(1);
    expect(nextOptionColor([...all, { color: 1 }])).toBe(2);
  });
});

describe('sameCustomValue', () => {
  it('compares values and arrays in order, treating null and undefined alike', () => {
    expect(sameCustomValue(null, undefined)).toBe(true);
    expect(sameCustomValue(null, 0)).toBe(false);
    expect(sameCustomValue(12.5, 12.5)).toBe(true);
    expect(sameCustomValue(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameCustomValue(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameCustomValue(['a'], 'a')).toBe(false);
  });
});

describe('customFormText', () => {
  it('starts from edit text, or the JSON list for multi-select', () => {
    expect(customFormText(meta({ kind: 'text' }), 'abc')).toBe('abc');
    expect(customFormText(meta({ kind: 'money' }), 1250000)).toBe('1.250.000');
    expect(customFormText(multiMeta, ['a', 'b'])).toBe('["a","b"]');
    expect(customFormText(multiMeta, null)).toBe('');
  });
});

describe('relation values (C16-S07)', () => {
  const relationOne = meta({
    key: 'rel',
    kind: 'relation',
    target: 'tasks.task',
    multiple: false,
  });
  const relationMany = meta({
    key: 'many',
    kind: 'relation',
    target: 'tasks.task',
    multiple: true,
  });

  it('parses one id or a JSON list of ids, blank as null', () => {
    expect(parseCustom(relationOne, ' id-1 ')).toEqual({
      ok: true,
      value: 'id-1',
    });
    expect(parseCustom(relationOne, '')).toEqual({ ok: true, value: null });
    expect(parseCustom(relationMany, JSON.stringify(['a', 'b']))).toEqual({
      ok: true,
      value: ['a', 'b'],
    });
    expect(parseCustom(relationMany, '[]')).toEqual({ ok: true, value: null });
    expect(parseCustom(relationMany, '')).toEqual({ ok: true, value: null });
    expect(parseCustom(relationMany, 'not json').ok).toBe(false);
  });

  it('never formats a stored id', () => {
    expect(formatCustom(relationOne, 'id-1')).toBe('—');
    expect(formatCustom(relationMany, ['id-1', 'id-2'])).toBe('—');
  });

  it('starts the form text with the stored id or the JSON list', () => {
    expect(customFormText(relationOne, 'id-1')).toBe('id-1');
    expect(customEditText(relationOne, 'id-1')).toBe('id-1');
    expect(customFormText(relationMany, ['a', 'b'])).toBe('["a","b"]');
    expect(customEditText(relationMany, ['a'])).toBe('["a"]');
    expect(customFormText(relationMany, null)).toBe('');
    expect(customEditText(relationMany, null)).toBe('');
    expect(customEditText(relationOne, null)).toBe('');
  });

  it('sends relation values in the payload and leaves them out when unchanged', () => {
    const fields = [relationOne, relationMany];
    const initial = { rel: 'id-1', many: JSON.stringify(['a', 'b']) };
    expect(customPayload(fields, initial, initial, 'edit')).toBeUndefined();
    expect(customPayload(fields, {}, {}, 'create')).toBeUndefined();
    expect(customPayload(fields, initial, {}, 'create')).toEqual({
      rel: 'id-1',
      many: ['a', 'b'],
    });
    expect(
      customPayload(
        fields,
        { rel: 'id-2', many: JSON.stringify(['a', 'c']) },
        initial,
        'edit',
      ),
    ).toEqual({ rel: 'id-2', many: ['a', 'c'] });
    expect(
      customPayload(fields, { rel: '', many: '[]' }, initial, 'edit'),
    ).toEqual({
      rel: null,
      many: null,
    });
  });
});

describe('customPayload', () => {
  const fields = [
    meta({ key: 'note', kind: 'text' }),
    meta({ key: 'price', kind: 'money' }),
    meta({ key: 'ok', kind: 'bool' }),
    meta({ key: 'tags', kind: 'multi_select', enumValues: options }),
  ];

  it('create sends keys with a value and omits blank ones', () => {
    expect(
      customPayload(
        fields,
        { note: '  ', price: '1.250.000', ok: '', tags: '[]' },
        {},
        'create',
      ),
    ).toEqual({ price: 1250000 });
    expect(
      customPayload(
        fields,
        {
          note: 'Ghi',
          price: '1250000',
          ok: 'true',
          tags: JSON.stringify(['a', 'c']),
        },
        {},
        'create',
      ),
    ).toEqual({ note: 'Ghi', price: 1250000, ok: true, tags: ['a', 'c'] });
    expect(customPayload(fields, {}, {}, 'create')).toBeUndefined();
  });

  it('edit sends only changed keys and a cleared key as null', () => {
    const initial = {
      note: 'Ghi',
      price: '1.250.000',
      ok: 'true',
      tags: JSON.stringify(['a', 'c']),
    };
    // The same number written differently is not an edit.
    expect(
      customPayload(
        fields,
        {
          note: 'Ghi',
          price: '1250000',
          ok: 'true',
          tags: JSON.stringify(['a', 'c']),
        },
        initial,
        'edit',
      ),
    ).toBeUndefined();
    expect(
      customPayload(
        fields,
        {
          note: 'Ghi mới',
          price: '1.250.000',
          ok: '',
          tags: JSON.stringify(['a', 'c']),
        },
        initial,
        'edit',
      ),
    ).toEqual({ note: 'Ghi mới', ok: null });
    // ADR-025 "Làm rõ" (#327): clearing a typed field sends null.
    expect(
      customPayload(fields, { ...initial, note: '   ' }, initial, 'edit'),
    ).toEqual({ note: null });
  });
});
