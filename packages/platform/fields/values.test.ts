// C16-S02: pure rules for values of workspace custom fields (ADR-021 §2, §4;
// ADR-025 §2).
import { describe, expect, it } from 'vitest';
import {
  applyCustomPatch,
  checkCustomValue,
  CUSTOM_BYTES_MAX,
  jsonbTextBytes,
  RELATION_MAX,
  addedRelationIds,
  restoredRelationAttachments,
  validateCustomPatch,
  type ValueField,
} from './values.js';

const options: ValueField['enumValues'] = [
  { value: 'vip', label: 'VIP', archived: false, color: 1 },
  { value: 'cu', label: 'Cũ', archived: true, color: 0 },
  { value: 'moi', label: 'Mới', archived: false, color: 2 },
];
const fields = {
  text: { key: 'ma_noi_bo', kind: 'text' },
  longtext: { key: 'ghi_chu', kind: 'longtext' },
  number: { key: 'can_nang', kind: 'number', scale: 2 },
  integer: { key: 'so_lan', kind: 'number', scale: 0 },
  money: { key: 'cong_no', kind: 'money' },
  bool: { key: 'da_goi', kind: 'bool' },
  date: { key: 'ngay_sinh', kind: 'date' },
  datetime: { key: 'hen_luc', kind: 'datetime' },
  enum: { key: 'hang', kind: 'enum', enumValues: options },
  multi: { key: 'nhom', kind: 'multi_select', enumValues: options },
  phone: { key: 'sdt_phu', kind: 'phone' },
  email: { key: 'email_phu', kind: 'email' },
  url: { key: 'trang', kind: 'url' },
  rating: { key: 'danh_gia', kind: 'rating' },
  relation: {
    key: 'nguoi_gioi_thieu',
    kind: 'relation',
    multiple: false,
  },
  relations: {
    key: 'viec_lien_quan',
    kind: 'relation',
    multiple: true,
    target: 'tasks.task',
  },
} satisfies Record<string, ValueField>;
const check = (field: ValueField, raw: unknown, previous?: unknown) =>
  checkCustomValue(field, raw, previous);
const stored = (value: unknown) => ({ ok: true, value });
const refused = { ok: false };

describe('stored form of each kind (AC1)', () => {
  it.each([
    [fields.text, '  Mã  A1 ', 'Mã  A1'],
    [fields.longtext, 'Dòng 1\nDòng 2', 'Dòng 1\nDòng 2'],
    [fields.number, '12.5', 12.5],
    [fields.number, 12.25, 12.25],
    [fields.number, '-0.10', -0.1],
    [fields.integer, '7', 7],
    [fields.money, 1_500_000, 1_500_000],
    [fields.money, '-250000', -250_000],
    [fields.bool, true, true],
    [fields.date, '2024-02-29', '2024-02-29'],
    [fields.datetime, '2026-12-25T08:30:00+07:00', '2026-12-25T01:30:00.000Z'],
    [fields.datetime, '2026-12-25T01:30Z', '2026-12-25T01:30:00.000Z'],
    [fields.enum, 'vip', 'vip'],
    [fields.multi, ['moi', 'vip'], ['vip', 'moi']],
    [fields.phone, '+84 912 345 678', '0912345678'],
    [fields.phone, '028.1234.5678', '02812345678'],
    [fields.email, ' Lan@Example.VN ', 'lan@example.vn'],
    [fields.url, 'https://mocan.vn/a?b=1', 'https://mocan.vn/a?b=1'],
    [fields.rating, 5, 5],
    [fields.rating, '1', 1],
  ] as const)('%o accepts %o', (field, raw, value) => {
    expect(check(field, raw)).toEqual(stored(value));
  });
});

describe('wrong values (AC2)', () => {
  it.each([
    [fields.text, 'a\nb'],
    [fields.text, 'x'.repeat(501)],
    [fields.text, 12],
    [fields.longtext, 'x'.repeat(5001)],
    [fields.number, '1.234'],
    [fields.number, 1.005],
    [fields.number, '1,5'],
    [fields.number, '1e3'],
    [fields.number, 1e21],
    [fields.number, Number.NaN],
    [fields.number, '1234567890123456'],
    [fields.integer, '1.5'],
    [fields.money, 1.5],
    [fields.money, '1.000'],
    [fields.money, 1_000_000_000_000_000],
    [fields.bool, 'true'],
    [fields.bool, 1],
    [fields.date, '2026-02-30'],
    [fields.date, '25/12/2026'],
    [fields.datetime, '2026-12-25T08:30:00'],
    [fields.datetime, '2026-12-25 08:30:00Z'],
    [fields.datetime, '2026-12-25T24:00:00Z'],
    [fields.enum, 'khac'],
    [fields.enum, 'cu'],
    [fields.multi, 'vip'],
    [fields.multi, ['vip', 'vip']],
    [fields.multi, ['khac']],
    [fields.multi, ['cu']],
    [fields.multi, Array.from({ length: 21 }, () => 'vip')],
    [fields.phone, '12345'],
    [fields.email, 'lan@'],
    [fields.url, 'ftp://mocan.vn'],
    [fields.url, 'https://user:pass@mocan.vn'],
    [fields.url, 'https://user@mocan.vn'],
    [fields.url, 'mocan.vn'],
    [fields.url, 'https://moc an.vn'],
    [fields.url, `https://mocan.vn/${'a'.repeat(2048)}`],
    [fields.rating, 6],
    [fields.rating, 0],
    [fields.rating, 4.5],
  ] as const)('%o refuses %o', (field, raw) => {
    expect(check(field, raw)).toEqual(refused);
  });

  it('keeps an option hidden after it was chosen, never adds it again', () => {
    expect(check(fields.multi, ['cu', 'vip'], ['cu'])).toEqual(
      stored(['vip', 'cu']),
    );
    expect(check(fields.enum, 'cu', 'cu')).toEqual(stored('cu'));
    expect(check(fields.enum, 'cu', 'vip')).toEqual(refused);
  });
});

describe('datetime year boundaries (#307)', () => {
  it.each([
    ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000Z'],
    ['9999-12-31T23:59:59Z', '9999-12-31T23:59:59.000Z'],
  ] as const)('accepts %s and stores %s', (raw, value) => {
    expect(check(fields.datetime, raw)).toEqual(stored(value));
  });

  it.each(['0000-01-01T00:00:00+07:00', '9999-12-31T23:00:00-07:00'])(
    'refuses %s, which leaves years 0000-9999 in UTC',
    (raw) => {
      expect(check(fields.datetime, raw)).toEqual(refused);
    },
  );
});

describe('clearing (AC3)', () => {
  it.each([
    [fields.text, '   '],
    [fields.text, null],
    [fields.number, ''],
    [fields.money, null],
    [fields.bool, false],
    [fields.bool, null],
    [fields.date, ''],
    [fields.multi, []],
    [fields.enum, ''],
    [fields.rating, null],
    [fields.url, ''],
  ] as const)('%o treats %o as removal', (field, raw) => {
    expect(check(field, raw)).toEqual(stored(null));
  });
});

describe('patch', () => {
  const all = Object.values(fields);

  it('normalizes values and removes cleared keys', () => {
    const result = validateCustomPatch(
      all,
      { ma_noi_bo: ' A1 ', da_goi: false, nhom: [] },
      { da_goi: true, nhom: ['vip'], cu_da_an: 'giữ' },
    );
    expect(result).toEqual({
      ok: true,
      patch: { ma_noi_bo: 'A1', da_goi: null, nhom: null },
      attachments: [],
    });
    if (!result.ok) throw new Error('unexpected');
    expect(
      applyCustomPatch(
        { da_goi: true, nhom: ['vip'], cu_da_an: 'giữ' },
        result.patch,
      ),
    ).toEqual({ ma_noi_bo: 'A1', cu_da_an: 'giữ' });
  });

  it('refuses every wrong key with its copy key, never the value (AC2, AC4)', () => {
    const secret = 'Nguyễn Văn Bí Mật';
    const result = validateCustomPatch(all, {
      danh_gia: 6,
      trang: `ftp://${secret}`,
      khong_co: secret,
      'Sai Khoa': 1,
      // C16-S04: a Relation value is one UUID; anything else is malformed.
      nguoi_gioi_thieu: secret,
    });
    expect(result).toEqual({
      ok: false,
      details: {
        paths: [
          'custom.danh_gia',
          'custom.trang',
          'custom.khong_co',
          'custom',
          'custom.nguoi_gioi_thieu',
        ],
        fieldCodes: {
          'custom.danh_gia': 'platform.custom_field.invalid_rating',
          'custom.trang': 'platform.custom_field.invalid_url',
          'custom.nguoi_gioi_thieu': 'platform.custom_field.invalid_relation',
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain('Bí Mật');
  });

  it('refuses a value of a kind this release does not know', () => {
    expect(
      validateCustomPatch([{ key: 'tuong_lai', kind: 'formula' }], {
        tuong_lai: 'x',
      }),
    ).toMatchObject({ ok: false, details: { paths: ['custom.tuong_lai'] } });
  });

  it('refuses a patch that is not an object', () => {
    expect(validateCustomPatch(all, ['x'])).toMatchObject({
      ok: false,
      details: { paths: ['custom'] },
    });
  });

  it('keeps the stored object within 16 KB', () => {
    const many = Array.from({ length: 4 }, (_, index) => ({
      key: `ghi_chu_${String(index)}`,
      kind: 'longtext',
    }));
    const long = 'ễ'.repeat(5000);
    expect(
      validateCustomPatch(
        many,
        Object.fromEntries(many.map((field) => [field.key, long])),
      ),
    ).toEqual({
      ok: false,
      details: {
        paths: ['custom'],
        fieldCodes: { custom: 'platform.custom_field.too_large' },
      },
    });
  });

  it('measures the text PostgreSQL prints for jsonb', () => {
    expect(jsonbTextBytes({ a: 1, b: ['x', 'y'] })).toBe(
      '{"a": 1, "b": ["x", "y"]}'.length,
    );
    expect(jsonbTextBytes({ a: 'ễ' })).toBe(12);
    expect(CUSTOM_BYTES_MAX).toBe(16_384);
  });
});

// C16-S04 (ADR-025 §2, §3.3, §3.6): Relation values are checked for shape
// here; availability of the targets is checked by the command layer.
describe('Relation values (C16-S04)', () => {
  const a = '0193f3c1-0000-7000-8000-00000000000a';
  const b = '0193f3c1-0000-7000-8000-00000000000b';
  const c = '0193f3c1-0000-7000-8000-00000000000c';
  const one = { ...fields.relation, target: 'contacts.contact' };

  it('stores one lower-case UUID, or 1-20 distinct UUIDs in the order given', () => {
    expect(check(one, a.toUpperCase())).toEqual(stored(a));
    expect(check(fields.relations, [b, a.toUpperCase()])).toEqual(
      stored([b, a]),
    );
    const max = Array.from(
      { length: RELATION_MAX },
      (_, i) => `0193f3c1-0000-7000-8000-${String(i).padStart(12, '0')}`,
    );
    expect(check(fields.relations, max)).toEqual(stored(max));
  });

  it.each([
    [one, [a]],
    [one, 'not-a-uuid'],
    [one, 42],
    [fields.relations, a],
    [fields.relations, [a, a.toUpperCase()]],
    [fields.relations, [a, 'x']],
    [
      fields.relations,
      Array.from(
        { length: RELATION_MAX + 1 },
        (_, i) => `0193f3c1-0000-7000-8000-${String(i).padStart(12, '0')}`,
      ),
    ],
  ])('refuses a malformed value %#', (field, raw) => {
    expect(check(field, raw)).toEqual(refused);
  });

  it('removes the key for empty, null and the empty array', () => {
    expect(check(one, '')).toEqual(stored(null));
    expect(check(one, null)).toEqual(stored(null));
    expect(check(fields.relations, [])).toEqual(stored(null));
  });

  it('reports only ids newly attached, per key and target (ADR-018 §2)', () => {
    const result = validateCustomPatch(
      [one, fields.relations],
      { nguoi_gioi_thieu: b, viec_lien_quan: [a, c] },
      { nguoi_gioi_thieu: a, viec_lien_quan: [a] },
    );
    expect(result).toEqual({
      ok: true,
      patch: { nguoi_gioi_thieu: b, viec_lien_quan: [a, c] },
      attachments: [
        { key: 'nguoi_gioi_thieu', target: 'contacts.contact', ids: [b] },
        { key: 'viec_lien_quan', target: 'tasks.task', ids: [c] },
      ],
    });
    // Unlinking and keeping ids attach nothing.
    expect(
      validateCustomPatch(
        [one, fields.relations],
        { nguoi_gioi_thieu: null, viec_lien_quan: [a] },
        { nguoi_gioi_thieu: a, viec_lien_quan: [a, c] },
      ),
    ).toMatchObject({ ok: true, attachments: [] });
  });

  it('finds the ids an undo would link again, archived fields included', () => {
    expect(addedRelationIds([a, b], a)).toEqual([b]);
    expect(addedRelationIds(a, [a, b])).toEqual([]);
    expect(
      restoredRelationAttachments(
        [
          {
            key: 'nguoi_gioi_thieu',
            kind: 'relation',
            target: 'contacts.contact',
          },
          { key: 'viec_lien_quan', kind: 'relation', target: 'tasks.task' },
          { key: 'ghi_chu', kind: 'text' },
        ],
        { nguoi_gioi_thieu: a, viec_lien_quan: [a, b] },
        { nguoi_gioi_thieu: c, viec_lien_quan: [a], ghi_chu: b },
      ),
    ).toEqual([
      { key: 'nguoi_gioi_thieu', target: 'contacts.contact', ids: [c] },
    ]);
  });
});
