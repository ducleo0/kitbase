import { describe, expect, it } from 'vitest';
import { relatedLayout } from './related-block.js';

describe('relatedLayout', () => {
  it('keeps name-only rows when a block has no columns', () => {
    expect(relatedLayout(undefined, 'name')).toBeUndefined();
    expect(relatedLayout([], 'name')).toBeUndefined();
  });

  it('takes the title column when listed and keeps the rest in order', () => {
    const layout = relatedLayout(
      [
        { field: 'sku', kind: 'text' },
        { field: 'name', kind: 'text' },
        { field: 'price', kind: 'money' },
      ],
      'name',
    );
    expect(layout?.title?.field).toBe('name');
    expect(layout?.rest.map((column) => column.field)).toEqual([
      'sku',
      'price',
    ]);
  });

  it('keeps every column when the title field is not listed', () => {
    const layout = relatedLayout(
      [
        { field: 'sku', kind: 'text' },
        { field: 'cost', kind: 'int' },
      ],
      'name',
    );
    expect(layout?.title).toBeUndefined();
    expect(layout?.rest.map((column) => column.field)).toEqual(['sku', 'cost']);
  });
});
