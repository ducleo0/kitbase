import { describe, expect, it } from 'vitest';
import {
  clampWidth,
  columnWidth,
  emptyPrefs,
  moveField,
  parsePrefs,
  resolveColumns,
} from './grid-prefs.js';

const col = (field: string) => ({ field });
const list = [col('name'), col('phone'), col('email')];
const extra = [col('name'), col('phone'), col('email'), col('note')];

describe('grid prefs (ADR-024 §4)', () => {
  it('shows list columns and hides detail-only ones by default', () => {
    const result = resolveColumns(list, extra, 'name', emptyPrefs());
    expect(result.visible.map((c) => c.field)).toEqual([
      'name',
      'phone',
      'email',
    ]);
    expect(result.all.map((c) => c.field)).toEqual([
      'name',
      'phone',
      'email',
      'note',
    ]);
  });
  it('applies saved order and hidden, ignores unknown names, keeps the title', () => {
    const result = resolveColumns(
      list,
      extra,
      'name',
      parsePrefs(
        JSON.stringify({
          widths: { gone: 300 },
          order: ['gone', 'note', 'email'],
          hidden: ['phone', 'name', 'removed'],
        }),
      ),
    );
    expect(result.visible.map((c) => c.field)).toEqual([
      'name',
      'note',
      'email',
    ]);
  });
  it('falls back to defaults on broken data', () => {
    expect(parsePrefs('{nope')).toEqual(emptyPrefs());
    expect(parsePrefs('{"widths":"x"}')).toEqual(emptyPrefs());
    expect(parsePrefs(null)).toEqual(emptyPrefs());
  });
  it('clamps widths and ignores non-numbers', () => {
    expect(clampWidth(5)).toBe(80);
    expect(clampWidth(5000)).toBe(640);
    expect(
      columnWidth({ widths: { phone: 300 }, order: [] }, 'phone', false),
    ).toBe(300);
    expect(columnWidth(emptyPrefs(), 'name', true)).toBe(260);
  });
  it('moves a column but never above the title', () => {
    expect(moveField(['name', 'a', 'b'], 'b', -1)).toEqual(['name', 'b', 'a']);
    expect(moveField(['name', 'a', 'b'], 'a', -1)).toEqual(['name', 'a', 'b']);
    expect(moveField(['name', 'a', 'b'], 'b', 1)).toEqual(['name', 'a', 'b']);
  });
});
