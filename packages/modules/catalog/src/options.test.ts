import { describe, expect, it } from 'vitest';
import { vi } from '../../../platform/i18n/vi.js';
import {
  combinations,
  currentOptions,
  duplicateIndex,
  planOptions,
  quoteOptions,
  variantName,
  variantTotal,
  type ExistingVariant,
  type ProductOption,
} from './options.js';

const color = (...values: string[]): ProductOption => ({
  name: 'Màu',
  values,
});
const size = (...values: string[]): ProductOption => ({ name: 'Size', values });
const variant = (
  id: string,
  position: number,
  a: string | null = null,
  b: string | null = null,
): ExistingVariant => ({ id, position, values: [a, b] });
const grid = [
  variant('wm', 1, 'Trắng', 'M'),
  variant('wl', 2, 'Trắng', 'L'),
  variant('bm', 3, 'Đen', 'M'),
  variant('bl', 4, 'Đen', 'L'),
];
const gridOptions = [color('Trắng', 'Đen'), size('M', 'L')];

describe('variant names (AC6)', () => {
  it('follows the approved copy and never uses a middle dot', () => {
    expect(variantName('Áo thun basic', ['Đen', 'M'])).toBe(
      'Áo thun basic (Đen / M)',
    );
    expect(variantName('Áo thun basic', ['Đen', null])).toBe(
      'Áo thun basic (Đen)',
    );
    expect(variantName('Áo thun basic', [null, null])).toBe('Áo thun basic');
    const template = vi['catalog.variant_name'];
    expect(
      template
        .replace('{product}', 'Áo thun basic')
        .replace('{values}', 'Đen / M'),
    ).toBe(variantName('Áo thun basic', ['Đen', 'M']));
    expect(variantName('Áo', ['Đen', 'M'])).not.toContain('·');
  });
});

describe('option values', () => {
  it('finds a repeated value regardless of case (AC5)', () => {
    expect(duplicateIndex(['M', 'L', 'm'])).toBe(2);
    expect(duplicateIndex(['M', 'L'])).toBe(-1);
    // Diacritics still tell values apart.
    expect(duplicateIndex(['Đen', 'Den'])).toBe(-1);
  });

  it('counts and lists combinations, first option slowest', () => {
    expect(variantTotal([])).toBe(1);
    expect(variantTotal(gridOptions)).toBe(4);
    expect(combinations(gridOptions)).toEqual([
      ['Trắng', 'M'],
      ['Trắng', 'L'],
      ['Đen', 'M'],
      ['Đen', 'L'],
    ]);
    expect(combinations([])).toEqual([[null, null]]);
  });

  it('reads the current options from the variants in position order', () => {
    expect(currentOptions(['Màu', 'Size'], [...grid].reverse())).toEqual(
      gridOptions,
    );
    expect(currentOptions([null, null], [variant('h', 1)])).toEqual([]);
  });
});

describe('planning variants for new options', () => {
  it('turns the hidden variant into the first combination and adds the rest (AC1)', () => {
    const plan = planOptions([], [variant('hidden', 1)], gridOptions);
    expect(plan.keep).toEqual([
      { id: 'hidden', values: ['Trắng', 'M'], position: 1 },
    ]);
    expect(plan.create).toEqual([
      { values: ['Trắng', 'L'], position: 2, template: 'hidden' },
      { values: ['Đen', 'M'], position: 3, template: 'hidden' },
      { values: ['Đen', 'L'], position: 4, template: 'hidden' },
    ]);
    expect(plan.remove).toEqual([]);
  });

  it('adds only the combinations of a new value and keeps the others (AC3)', () => {
    const plan = planOptions(gridOptions, grid, [
      color('Trắng', 'Đen'),
      size('M', 'L', 'XL'),
    ]);
    expect(plan.keep.map((keep) => keep.id)).toEqual(['wm', 'wl', 'bm', 'bl']);
    expect(plan.create).toEqual([
      { values: ['Trắng', 'XL'], position: 5, template: 'wm' },
      { values: ['Đen', 'XL'], position: 6, template: 'bm' },
    ]);
    expect(plan.remove).toEqual([]);
  });

  it('removes the variants of a value taken out (AC4)', () => {
    const plan = planOptions(gridOptions, grid, [
      color('Trắng', 'Đen'),
      size('M'),
    ]);
    expect(plan.remove).toEqual(['wl', 'bl']);
    expect(plan.create).toEqual([]);
    expect(plan.keep).toEqual([
      { id: 'wm', values: ['Trắng', 'M'], position: 1 },
      { id: 'bm', values: ['Đen', 'M'], position: 3 },
    ]);
  });

  it('does not bring back a variant removed on purpose', () => {
    const three = grid.filter((v) => v.id !== 'bl');
    const plan = planOptions(gridOptions, three, [
      color('Trắng', 'Đen'),
      size('M', 'L', 'XL'),
    ]);
    expect(plan.create.map((c) => c.values)).toEqual([
      ['Trắng', 'XL'],
      ['Đen', 'XL'],
    ]);
  });

  it('re-cases a value and renames an option without new variants', () => {
    const plan = planOptions(gridOptions, grid, [
      { name: 'Màu sắc', values: ['trắng', 'Đen'] },
      size('M', 'L'),
    ]);
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.keep[0]).toEqual({
      id: 'wm',
      values: ['trắng', 'M'],
      position: 1,
    });
  });

  it('merges variants into the first when an option is dropped, down to one hidden variant', () => {
    const one = planOptions(gridOptions, grid, [color('Trắng', 'Đen')]);
    expect(one.keep).toEqual([
      { id: 'wm', values: ['Trắng', null], position: 1 },
      { id: 'bm', values: ['Đen', null], position: 3 },
    ]);
    expect(one.remove).toEqual(['wl', 'bl']);
    const none = planOptions(gridOptions, grid, []);
    expect(none.keep).toEqual([
      { id: 'wm', values: [null, null], position: 1 },
    ]);
    expect(none.remove).toEqual(['wl', 'bm', 'bl']);
    expect(none.create).toEqual([]);
  });

  it('matches options by name when their order changes', () => {
    const plan = planOptions(gridOptions, grid, [
      size('M', 'L'),
      color('Trắng', 'Đen'),
    ]);
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.keep.map((keep) => [keep.id, keep.values])).toEqual([
      ['wm', ['M', 'Trắng']],
      ['bm', ['M', 'Đen']],
      ['wl', ['L', 'Trắng']],
      ['bl', ['L', 'Đen']],
    ]);
  });

  it('never leaves a product without a variant', () => {
    const sparse = [
      variant('wm', 1, 'Trắng', 'M'),
      variant('bl', 2, 'Đen', 'L'),
    ];
    const plan = planOptions([color('Trắng', 'Đen'), size('M', 'L')], sparse, [
      color('Trắng'),
      size('L'),
    ]);
    expect(plan.remove).toEqual(['wm', 'bl']);
    expect(plan.create).toEqual([
      { values: ['Trắng', 'L'], position: 3, template: 'wm' },
    ]);
  });
});

describe('quoteOptions (ADR-026 §6.7)', () => {
  const limits = {
    clean: (raw: string) => raw.trim(),
    tooLong: (value: string) => value.length > 5,
  };
  const quote = (next: ProductOption[], current = grid) =>
    quoteOptions(
      'Áo',
      currentOptions(['Màu', 'Size'], current),
      current,
      next,
      limits,
    );

  it('says what planOptions does, so the preview and the command agree', () => {
    const next = [color('Trắng', 'Đen', 'Xanh'), size('M')];
    const plan = planOptions(
      [color('Trắng', 'Đen'), size('M', 'L')],
      grid,
      next,
    );
    expect(quote(next).notices).toEqual([
      {
        key: 'catalog.option.preview_removed',
        params: {
          total: plan.keep.length + plan.create.length,
          added: plan.create.length,
          kept: plan.keep.length,
          removed: plan.remove.length,
        },
      },
    ]);
    expect(quote([]).notices).toEqual([
      { key: 'catalog.option.preview_single', params: { removed: 3 } },
    ]);
  });

  it('names the first variant when a single product gets options (AC1)', () => {
    const single = [variant('one', 1)];
    expect(
      quoteOptions('Áo', [], single, [size('S', 'M')], limits).notices,
    ).toEqual([
      {
        key: 'catalog.option.preview',
        params: { total: 2, added: 1, kept: 1 },
      },
      { key: 'catalog.option.first_variant', params: { name: 'Áo (S)' } },
    ]);
    expect(quoteOptions('Áo', [], single, [], limits).notices).toEqual([]);
  });

  it('reports problems on the sent paths and leaves values_required to the command', () => {
    expect(
      quote([
        { name: 'Màu', values: ['Đen', 'đen', 'xxxxxx', ' '] },
        { name: 'màu', values: [] },
        { name: '', values: ['A'] },
      ]).issues,
    ).toEqual([
      { code: 'catalog.option_third', field: 'options' },
      { code: 'catalog.value_dup', field: 'options.0.values.1' },
      { code: 'catalog.value_too_long', field: 'options.0.values.2' },
      { code: 'catalog.values_required', field: 'options.0.values.3' },
      { code: 'catalog.option_dup', field: 'options.1.name' },
      { code: 'catalog.option_name', field: 'options.2.name' },
    ]);
    const many = Array.from({ length: 11 }, (_, n) => String(n));
    expect(quote([color(...many), size(...many)])).toEqual({
      issues: [{ code: 'catalog.variants_max', field: 'options' }],
      notices: [],
    });
  });

  it('returns only copy keys that exist', () => {
    const copy = vi as Readonly<Partial<Record<string, string>>>;
    const single = [variant('one', 1)];
    const keys = [
      ...quote([]).notices,
      ...quote([color('Trắng')]).notices,
      ...quoteOptions('Áo', [], single, [size('S')], limits).notices,
    ].map((notice) => notice.key);
    for (const key of keys) expect(copy[key]).toBeDefined();
  });
});
