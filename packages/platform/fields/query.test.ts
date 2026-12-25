// C16-S03: pure rules for filtering and sorting by workspace custom fields
// (ADR-025 §2, §7.1).
import { describe, expect, it } from 'vitest';
import {
  customFieldKey,
  customFilterOperators,
  isSortableCustomKind,
  planCustomFilter,
  planCustomSort,
  type QueryField,
} from './query.js';
import { CUSTOM_FIELD_KINDS } from './definition.js';

const options: QueryField['enumValues'] = [
  { value: 'vip', label: 'VIP', archived: false, color: 1 },
  { value: 'cu', label: 'Cũ', archived: true, color: 0 },
  { value: 'moi', label: 'Mới', archived: false, color: 2 },
];
const field = (kind: string, extra: Partial<QueryField> = {}): QueryField => ({
  key: 'k',
  kind,
  revision: 1,
  ...extra,
});
const contains = (...values: unknown[]) => ({
  op: 'contains',
  documents: values.map((value) => ({ k: value })),
});

describe('customFieldKey', () => {
  it('reads only custom.<key> paths', () => {
    expect(customFieldKey('custom.ngay_sinh')).toBe('ngay_sinh');
    for (const path of [
      'ngay_sinh',
      'custom.',
      'custom.Ab',
      'custom.a.b',
      'x.custom.a',
    ])
      expect(customFieldKey(path)).toBeUndefined();
  });
});

describe('operators by kind (ADR-025 §2)', () => {
  it('declares exactly the table of the ADR for all 14 kinds', () => {
    expect(Object.keys(customFilterOperators).sort()).toEqual(
      [...CUSTOM_FIELD_KINDS].sort(),
    );
    for (const kind of CUSTOM_FIELD_KINDS)
      for (const operator of ['eq', 'in', 'isNull'] as const) {
        const allowed = customFilterOperators[kind]?.includes(operator);
        const value =
          operator === 'isNull'
            ? true
            : kind === 'relation'
              ? '7f1d2c34-5b6a-4c8d-9e0f-1a2b3c4d5e6f'
              : kind === 'bool'
                ? true
                : ['number', 'money', 'rating'].includes(kind)
                  ? 3
                  : ['enum', 'multi_select'].includes(kind)
                    ? 'vip'
                    : kind === 'phone'
                      ? '0912345678'
                      : kind === 'email'
                        ? 'a@b.vn'
                        : 'x';
        const plan = planCustomFilter(
          field(kind, {
            enumValues: options,
            scale: 0,
            multiple: false,
          }),
          { [operator]: operator === 'in' ? [value] : value },
        );
        expect(plan === undefined, `${kind} ${operator}`).toBe(!allowed);
      }
  });

  it('refuses an unknown kind and an empty condition', () => {
    expect(
      planCustomFilter(field('future_kind'), { isNull: true }),
    ).toBeUndefined();
    expect(planCustomFilter(field('text'), {})).toBeUndefined();
  });
});

describe('planCustomFilter', () => {
  it('normalizes values like a write: trimmed text, canonical phone and email, JSON numbers', () => {
    expect(planCustomFilter(field('text'), { eq: '  Mã 01 ' })).toEqual([
      contains('Mã 01'),
    ]);
    expect(
      planCustomFilter(field('phone'), {
        in: ['+84 912 345 678', '0912345678'],
      }),
    ).toEqual([contains('0912345678')]);
    expect(planCustomFilter(field('email'), { eq: 'Lan@Example.VN' })).toEqual([
      contains('lan@example.vn'),
    ]);
    expect(
      planCustomFilter(field('number', { scale: 2 }), { eq: '62.50' }),
    ).toEqual([contains(62.5)]);
    expect(planCustomFilter(field('money'), { eq: -1500000 })).toEqual([
      contains(-1500000),
    ]);
    expect(planCustomFilter(field('rating'), { in: [4, '5'] })).toEqual([
      contains(4, 5),
    ]);
  });

  it('refuses values that can never be stored', () => {
    for (const [kind, operators, extra] of [
      ['text', { eq: '' }, {}],
      ['text', { eq: 5 }, {}],
      ['number', { eq: '1.234' }, { scale: 2 }],
      ['number', { eq: true }, { scale: 2 }],
      ['money', { eq: 1.5 }, {}],
      ['rating', { eq: 6 }, {}],
      ['phone', { eq: '123' }, {}],
      ['email', { in: ['khong-phai-email'] }, {}],
      ['enum', { eq: 'khong_co' }, { enumValues: options }],
      ['multi_select', { in: ['khong_co'] }, { enumValues: options }],
      ['relation', { eq: 'not-a-uuid' }, { multiple: false }],
      ['bool', { eq: 'true' }, {}],
      ['text', { isNull: 'yes' }, {}],
      ['text', { in: [] }, {}],
      [
        'text',
        { in: Array.from({ length: 21 }, (_, i) => `v${String(i)}`) },
        {},
      ],
    ] as const)
      expect(
        planCustomFilter(field(kind, extra as Partial<QueryField>), operators),
        `${kind} ${JSON.stringify(operators)}`,
      ).toBeUndefined();
  });

  it('accepts 20 values in `in` and drops duplicates', () => {
    const values = Array.from({ length: 20 }, (_, i) => `v${String(i)}`);
    expect(planCustomFilter(field('text'), { in: values })).toEqual([
      contains(...values),
    ]);
    expect(planCustomFilter(field('text'), { in: ['a', ' a'] })).toEqual([
      contains('a'),
    ]);
  });

  it('keeps hidden options filterable', () => {
    expect(
      planCustomFilter(field('enum', { enumValues: options }), {
        in: ['cu', 'vip'],
      }),
    ).toEqual([contains('cu', 'vip')]);
  });

  it('matches Multi-select rows holding at least one value', () => {
    expect(
      planCustomFilter(field('multi_select', { enumValues: options }), {
        in: ['vip', 'cu'],
      }),
    ).toEqual([contains(['vip'], ['cu'])]);
  });

  it('Boolean eq true is containment, eq false is "no key"', () => {
    expect(planCustomFilter(field('bool'), { eq: true })).toEqual([
      contains(true),
    ]);
    expect(planCustomFilter(field('bool'), { eq: false })).toEqual([
      { op: 'excludes', document: { k: true } },
    ]);
  });

  it('isNull checks the key', () => {
    expect(planCustomFilter(field('date'), { isNull: true })).toEqual([
      { op: 'hasKey', key: 'k', present: false },
    ]);
    expect(planCustomFilter(field('url'), { isNull: false })).toEqual([
      { op: 'hasKey', key: 'k', present: true },
    ]);
  });

  it('Relation matches the single id or membership in the list', () => {
    const id = '7F1D2C34-5B6A-4C8D-9E0F-1A2B3C4D5E6F';
    const lower = id.toLowerCase();
    expect(
      planCustomFilter(field('relation', { multiple: false }), { eq: id }),
    ).toEqual([contains(lower)]);
    expect(
      planCustomFilter(field('relation', { multiple: true }), { in: [id] }),
    ).toEqual([contains([lower])]);
  });

  it('ANDs several operators of one field', () => {
    expect(planCustomFilter(field('text'), { eq: 'a', isNull: false })).toEqual(
      [contains('a'), { op: 'hasKey', key: 'k', present: true }],
    );
  });
});

describe('planCustomSort (ADR-025 §7.1)', () => {
  it('sorts the eight sortable kinds and refuses the six others', () => {
    const sortable = CUSTOM_FIELD_KINDS.filter(isSortableCustomKind);
    expect(sortable).toEqual([
      'text',
      'number',
      'money',
      'bool',
      'date',
      'datetime',
      'enum',
      'rating',
    ]);
    for (const kind of [
      'longtext',
      'multi_select',
      'relation',
      'phone',
      'email',
      'url',
      'future_kind',
    ])
      expect(planCustomSort(field(kind))).toBeUndefined();
    expect(planCustomSort(field('text'))).toEqual({ kind: 'text' });
    expect(planCustomSort(field('rating'))).toEqual({ kind: 'numeric' });
    expect(planCustomSort(field('datetime'))).toEqual({ kind: 'time' });
    expect(planCustomSort(field('bool'))).toEqual({ kind: 'flag' });
  });

  it('orders Select by option order, archived options included', () => {
    expect(planCustomSort(field('enum', { enumValues: options }))).toEqual({
      kind: 'option',
      options: ['vip', 'cu', 'moi'],
    });
  });
});
