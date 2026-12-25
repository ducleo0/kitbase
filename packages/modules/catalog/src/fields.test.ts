import { describe, expect, it } from 'vitest';
import { foldKey, normalizeCode, normalizeText, skuKey } from './fields.js';
import {
  createCategoryInput,
  createProductInput,
  updateCategoryInput,
  updateProductInput,
} from './contract.js';

const issues = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) =>
  (result.error?.issues ?? []).map((issue) => [
    issue.path.join('.'),
    issue.message,
  ]);

describe('skuKey (#240)', () => {
  it('ignores case only, keeping diacritics and punctuation', () => {
    expect(skuKey('AT-01')).toBe(skuKey('at-01'));
    expect(skuKey('At-01')).toBe('at-01');
    expect(skuKey('ÁO-01')).toBe('áo-01');
    expect(skuKey('ÁO-01')).not.toBe(skuKey('AO-01'));
  });
});

describe('foldKey (K01-S01 AC2)', () => {
  it.each([
    ['Áo', 'ao'],
    ['Ao', 'ao'],
    ['ÁO', 'ao'],
    ['  áo  ', 'ao'],
    ['Áo'.normalize('NFD'), 'ao'],
    ['Đầm   dạ hội', 'dam da hoi'],
    ['Quần Jean', 'quan jean'],
  ])('folds %j to %j', (raw, key) => {
    expect(foldKey(raw)).toBe(key);
  });

  it('keeps names that differ in letters apart', () => {
    expect(foldKey('Áo')).not.toBe(foldKey('Áo khoác'));
    expect(foldKey('Đầm')).not.toBe(foldKey('Dâm bụt'));
  });
});

describe('text and codes', () => {
  it('stores NFC text with collapsed whitespace', () => {
    expect(normalizeText('  Áo   thun\tbasic ')).toBe('Áo thun basic');
    expect(normalizeText('Nguyễn'.normalize('NFD'))).toBe(
      'Nguyễn'.normalize('NFC'),
    );
  });

  it('treats a blank code as no code and keeps the case typed', () => {
    expect(normalizeCode('  ')).toBeNull();
    expect(normalizeCode(' AT-01 ')).toBe('AT-01');
    expect(normalizeCode('at-01')).toBe('at-01');
  });
});

describe('product input (AC1, AC4)', () => {
  it('defaults to a tracked variant that cannot sell when out of stock', () => {
    expect(
      createProductInput.parse({
        name: ' Áo thun basic ',
        price: 150_000,
        cost: 80_000,
      }),
    ).toEqual({
      name: 'Áo thun basic',
      categoryId: null,
      price: 150_000,
      cost: 80_000,
      sku: null,
      barcode: null,
      trackStock: true,
      allowBackorder: false,
    });
  });

  it('accepts zero prices, 200 characters and no cost', () => {
    expect(
      createProductInput.safeParse({
        name: 'ễ'.repeat(200),
        price: 0,
        cost: null,
        sku: '',
      }).success,
    ).toBe(true);
  });

  it.each([
    [{ price: 1 }, [['name', 'expected string, received undefined']]],
    [{ name: '', price: 1 }, [['name', 'catalog.name_required']]],
    [{ name: '   ', price: 1 }, [['name', 'catalog.name_required']]],
    [{ name: 'a'.repeat(201), price: 1 }, [['name', 'catalog.name_too_long']]],
    [{ name: 'Áo' }, [['price', 'catalog.price_required']]],
    [{ name: 'Áo', price: null }, [['price', 'catalog.price_required']]],
    [{ name: 'Áo', price: -1 }, [['price', 'catalog.price_negative']]],
    [{ name: 'Áo', price: 1, cost: -1 }, [['cost', 'catalog.cost_negative']]],
  ])('rejects %j by field', (input, expected) => {
    const result = createProductInput.safeParse(input);
    expect(result.success).toBe(false);
    const found = issues(result);
    for (const [path, message] of expected) {
      expect(found.map(([p]) => p)).toContain(path);
      if (message?.startsWith('catalog.'))
        expect(found).toContainEqual([path, message]);
    }
  });

  it.each([
    { name: 'Áo', price: 1.5 },
    { name: 'Áo', price: 150_000, cost: 80_000.5 },
    { name: 'Áo', price: '150000' },
    { name: 'Áo', price: Number.MAX_SAFE_INTEGER + 1 },
    { name: 'Áo', price: 1, status: 'selling' },
  ])('rejects money that is not whole đồng and unknown inputs: %j', (input) => {
    expect(createProductInput.safeParse(input).success).toBe(false);
  });

  it('updates only provided fields and requires at least one', () => {
    const productId = crypto.randomUUID();
    expect(
      updateProductInput.parse({ productId, price: 120_000, sku: ' ' }),
    ).toEqual({ productId, price: 120_000, sku: null });
    expect(updateProductInput.safeParse({ productId }).success).toBe(false);
    expect(
      updateProductInput.safeParse({ productId, price: null }).success,
    ).toBe(false);
    expect(
      updateProductInput.safeParse({ productId, status: 'stopped' }).success,
    ).toBe(true);
    expect(
      updateProductInput.safeParse({ productId, status: 'hidden' }).success,
    ).toBe(false);
  });
});

describe('category input (AC2)', () => {
  it.each([
    [{ name: '' }, 'catalog.category_required'],
    [{ name: '  ' }, 'catalog.category_required'],
    [{ name: 'x'.repeat(201) }, 'catalog.category_too_long'],
  ])('rejects %j with %s', (input, code) => {
    expect(issues(createCategoryInput.safeParse(input))).toEqual([
      ['name', code],
    ]);
  });

  it('needs a name to rename', () => {
    const categoryId = crypto.randomUUID();
    expect(updateCategoryInput.safeParse({ categoryId }).success).toBe(false);
    expect(
      updateCategoryInput.parse({ categoryId, name: ' Áo  khoác ' }),
    ).toEqual({ categoryId, name: 'Áo khoác' });
  });
});
