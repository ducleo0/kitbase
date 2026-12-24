// C16-S01: pure rules of custom field definitions (ADR-021 §1, ADR-025 §1-§2).
import { describe, expect, it } from 'vitest';
import {
  createOptions,
  CUSTOM_FIELD_KINDS,
  customFieldCodes,
  defineInputSchema,
  keyBase,
  normalizeLabel,
  restoreOptions,
  uniqueKey,
  updateInputSchema,
  updateOptions,
  type StoredOption,
} from './definition.js';

const issues = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) =>
  (result.error?.issues ?? []).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));

describe('key generated from the label', () => {
  it.each([
    ['Ngày sinh', 'ngay_sinh'],
    ['Đường đi', 'duong_di'],
    ['  Mã   nội bộ #2 ', 'ma_noi_bo_2'],
    ['Nguồn khách (Facebook)', 'nguon_khach_facebook'],
    ['123 số', 'field_123_so'],
    ['日本', 'field'],
    ['🎂', 'field'],
  ])('%s → %s', (label, key) => {
    expect(keyBase(label)).toBe(key);
  });

  it('stays within the stored key pattern and leaves room for a suffix', () => {
    const key = keyBase(
      'Một nhãn rất dài để thử giới hạn độ dài của khoá trường',
    );
    expect(key.length).toBeLessThanOrEqual(32);
    expect(key).not.toMatch(/_$/);
    expect(uniqueKey(key, new Set([key]))).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });

  it('adds _2, _3… only when the key is taken', () => {
    expect(uniqueKey('ngay_sinh', new Set())).toBe('ngay_sinh');
    expect(uniqueKey('ngay_sinh', new Set(['ngay_sinh']))).toBe('ngay_sinh_2');
    expect(uniqueKey('ngay_sinh', new Set(['ngay_sinh', 'ngay_sinh_2']))).toBe(
      'ngay_sinh_3',
    );
  });
});

describe('label', () => {
  it('is one NFC line without surrounding spaces', () => {
    expect(normalizeLabel('  Ngày\n\tsinh  ')).toBe('Ngày sinh');
    expect(normalizeLabel('Nga\u0300y')).toBe('Ngày');
  });

  it('rejects empty and > 80 characters with the field code, accepts 80', () => {
    const define = (label: string) =>
      defineInputSchema.safeParse({
        entity: 'contacts.contact',
        label,
        kind: 'text',
        pii: false,
      });
    expect(issues(define('   '))).toEqual([
      { path: 'label', message: customFieldCodes.labelRequired },
    ]);
    expect(issues(define('a'.repeat(81)))).toEqual([
      { path: 'label', message: customFieldCodes.labelTooLong },
    ]);
    expect(define('ễ'.repeat(80)).success).toBe(true);
    // Code points, as Postgres char_length counts them.
    expect(define('🎂'.repeat(80)).success).toBe(true);
    expect(define('🎂'.repeat(81)).success).toBe(false);
  });
});

describe('define input by kind (ADR-025 §1)', () => {
  const base = { entity: 'contacts.contact', label: 'Trường', pii: false };
  const extras: Record<string, object> = {
    number: { scale: 2 },
    enum: { enumValues: [{ label: 'VIP', color: 1 }] },
    multi_select: { enumValues: [{ label: 'Hà Nội' }] },
    relation: { target: 'contacts.contact', multiple: false },
  };

  it('accepts all 14 kinds with their required settings', () => {
    expect(CUSTOM_FIELD_KINDS).toHaveLength(14);
    for (const kind of CUSTOM_FIELD_KINDS)
      expect(
        defineInputSchema.safeParse({ ...base, kind, ...extras[kind] }).success,
      ).toBe(true);
  });

  it('requires scale for Number, options for Select, target and multiple for Relation', () => {
    expect(
      issues(defineInputSchema.safeParse({ ...base, kind: 'number' })),
    ).toEqual([{ path: 'scale', message: customFieldCodes.scaleRequired }]);
    for (const kind of ['enum', 'multi_select']) {
      expect(issues(defineInputSchema.safeParse({ ...base, kind }))).toEqual([
        { path: 'enumValues', message: customFieldCodes.optionsRequired },
      ]);
      expect(
        issues(defineInputSchema.safeParse({ ...base, kind, enumValues: [] })),
      ).toEqual([
        { path: 'enumValues', message: customFieldCodes.optionsRequired },
      ]);
    }
    expect(
      issues(defineInputSchema.safeParse({ ...base, kind: 'relation' })),
    ).toEqual([
      { path: 'target', message: customFieldCodes.targetRequired },
      { path: 'multiple', message: customFieldCodes.multipleRequired },
    ]);
  });

  it('refuses settings that do not belong to the kind', () => {
    expect(
      issues(
        defineInputSchema.safeParse({
          ...base,
          kind: 'text',
          scale: 0,
          enumValues: [{ label: 'A' }],
          target: 'contacts.contact',
          multiple: true,
        }),
      ),
    ).toEqual([
      { path: 'enumValues', message: customFieldCodes.optionsNotAllowed },
      { path: 'scale', message: customFieldCodes.scaleNotAllowed },
      { path: 'target', message: customFieldCodes.targetNotAllowed },
      { path: 'multiple', message: customFieldCodes.multipleNotAllowed },
    ]);
  });

  it('limits scale to 0-4, colours to 0-6 and options to 100', () => {
    for (const scale of [-1, 5, 1.5])
      expect(
        defineInputSchema.safeParse({ ...base, kind: 'number', scale }).success,
      ).toBe(false);
    expect(
      defineInputSchema.safeParse({
        ...base,
        kind: 'enum',
        enumValues: [{ label: 'A', color: 7 }],
      }).success,
    ).toBe(false);
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ label: `L${String(i)}` }));
    expect(
      defineInputSchema.safeParse({
        ...base,
        kind: 'enum',
        enumValues: many(100),
      }).success,
    ).toBe(true);
    expect(
      issues(
        defineInputSchema.safeParse({
          ...base,
          kind: 'enum',
          enumValues: many(101),
        }),
      ),
    ).toContainEqual({
      path: 'enumValues',
      message: customFieldCodes.optionsTooMany,
    });
  });

  it('rejects two options with the same name, ignoring letter case and spaces', () => {
    expect(
      issues(
        defineInputSchema.safeParse({
          ...base,
          kind: 'enum',
          enumValues: [{ label: 'Khách VIP' }, { label: ' khách  vip ' }],
        }),
      ),
    ).toEqual([
      { path: 'enumValues', message: customFieldCodes.optionDuplicate },
    ]);
    expect(
      issues(
        defineInputSchema.safeParse({
          ...base,
          kind: 'enum',
          enumValues: [{ label: ' ' }],
        }),
      ),
    ).toEqual([
      {
        path: 'enumValues.0.label',
        message: customFieldCodes.optionLabelRequired,
      },
    ]);
  });
});

describe('update input', () => {
  const fieldId = crypto.randomUUID();

  it('refuses kind, scale, target, multiple, entity and key by name', () => {
    for (const [name, value] of [
      ['kind', 'text'],
      ['scale', 1],
      ['target', 'tasks.task'],
      ['multiple', true],
      ['entity', 'tasks.task'],
      ['key', 'other'],
    ] as const)
      expect(
        issues(
          updateInputSchema.safeParse({ fieldId, label: 'A', [name]: value }),
        ),
      ).toEqual([{ path: name, message: customFieldCodes.immutable }]);
  });

  it('needs at least one change', () => {
    expect(issues(updateInputSchema.safeParse({ fieldId }))).toEqual([
      { path: '', message: customFieldCodes.nothingToUpdate },
    ]);
    expect(updateInputSchema.safeParse({ fieldId, position: 3 }).success).toBe(
      true,
    );
  });
});

describe('options', () => {
  const current: StoredOption[] = createOptions([
    { label: 'Khách mới', color: 1 },
    { label: 'Khách quen' },
  ]);

  it('generates stable unique values', () => {
    expect(current).toEqual([
      { value: 'khach_moi', label: 'Khách mới', archived: false, color: 1 },
      { value: 'khach_quen', label: 'Khách quen', archived: false, color: 0 },
    ]);
    expect(
      createOptions([{ label: 'A+' }, { label: 'A-' }]).map((o) => o.value),
    ).toEqual(['a', 'a_2']);
  });

  it('adds, relabels, recolours, reorders and hides without touching values', () => {
    expect(
      updateOptions(current, [
        { value: 'khach_quen', label: 'Khách thân', color: 3 },
        { value: 'khach_moi', label: 'Khách mới', archived: true },
        { label: 'Khách moi' },
      ]),
    ).toEqual({
      ok: true,
      options: [
        { value: 'khach_quen', label: 'Khách thân', archived: false, color: 3 },
        { value: 'khach_moi', label: 'Khách mới', archived: true, color: 1 },
        // A new label whose key equals an existing value gets a suffix.
        { value: 'khach_moi_2', label: 'Khách moi', archived: false, color: 0 },
      ],
    });
  });

  it('refuses removing an option, an unknown value, duplicates and no visible option', () => {
    expect(
      updateOptions(current, [{ value: 'khach_moi', label: 'Khách mới' }]),
    ).toEqual({ ok: false, code: customFieldCodes.optionRemoved });
    expect(
      updateOptions(current, [
        ...current,
        { value: 'invented', label: 'Khác' },
      ]),
    ).toEqual({ ok: false, code: customFieldCodes.optionNotFound });
    expect(
      updateOptions(current, [...current, { label: 'KHÁCH MỚI' }]),
    ).toEqual({ ok: false, code: customFieldCodes.optionDuplicate });
    expect(
      updateOptions(
        current,
        current.map((option) => ({ ...option, archived: true })),
      ),
    ).toEqual({ ok: false, code: customFieldCodes.optionsRequired });
  });

  it('undo keeps options added since the snapshot, hidden', () => {
    const added: StoredOption = {
      value: 'vip',
      label: 'VIP',
      archived: false,
      color: 2,
    };
    expect(restoreOptions(current, [...current, added])).toEqual([
      ...current,
      { ...added, archived: true },
    ]);
  });
});
