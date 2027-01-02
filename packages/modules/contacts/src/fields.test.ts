import { describe, expect, it } from 'vitest';
import { normalizePhone } from '@kitbase/sdk';
import { createContactInput, updateContactInput } from './contract.js';

describe('normalizePhone', () => {
  it.each([
    '0912 345 678',
    '+84 912 345 678',
    '84912345678',
    '0912.345.678',
    '0912-345-678',
    '(+84) 912 345 678',
    ' 0912345678 ',
  ])('reads %j as the mobile number 0912345678', (raw) => {
    expect(normalizePhone(raw)).toBe('0912345678');
  });

  it.each([
    ['024 3825 1234', '02438251234'],
    ['+84 24 3825 1234', '02438251234'],
    ['8402838251234', '02838251234'],
  ])('reads landline %j as %s', (raw, phone) => {
    expect(normalizePhone(raw)).toBe(phone);
  });

  it.each(['', '   '])('treats %j as no phone', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });

  it.each([
    '091234567', // 9 digits
    '09123456789', // 11 digits not starting with 02
    '912345678', // missing leading 0
    '0312 345 6789', // 11 digits starting with 03
    '+1 415 555 0100', // foreign number
    '+84 2 4382 51234 9', // too long
    '0912a45678',
    '0912_345_678',
    '0912345678 ext 1',
    '++84912345678',
    '0912+345678',
  ])('rejects %j', (raw) => {
    expect(normalizePhone(raw)).toBeUndefined();
  });
});

describe('contact input', () => {
  it('normalizes text fields and leaves optional fields empty', () => {
    expect(
      createContactInput.parse({
        name: '  Nguyễn Thị Lân ',
        phone: '0912 345 678',
        email: ' lan@example.test ',
        note: '  ',
      }),
    ).toEqual({
      name: 'Nguyễn Thị Lân',
      phone: '0912345678',
      email: 'lan@example.test',
      note: null,
    });
    expect(createContactInput.parse({ name: 'Lân' })).toEqual({
      name: 'Lân',
      phone: null,
      email: null,
      note: null,
    });
  });

  it('stores names in NFC so decomposed Vietnamese input matches', () => {
    const decomposed = 'Nguyễn'.normalize('NFD');
    expect(createContactInput.parse({ name: decomposed }).name).toBe(
      'Nguyễn'.normalize('NFC'),
    );
  });

  it('accepts the boundaries of 200 name and 5,000 note characters', () => {
    expect(
      createContactInput.safeParse({
        name: 'ễ'.repeat(200),
        note: 'ễ'.repeat(5000),
      }).success,
    ).toBe(true);
  });

  it('reports every invalid field by path', () => {
    const result = createContactInput.safeParse({
      name: 'a'.repeat(201),
      phone: '12345',
      email: 'not-an-email',
      note: 'x'.repeat(5001),
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'name',
      'phone',
      'email',
      'note',
    ]);
  });

  it.each([{}, { name: '' }, { name: '   ' }, { name: 'Lân', address: 'x' }])(
    'rejects create input %j',
    (input) => {
      expect(createContactInput.safeParse(input).success).toBe(false);
    },
  );

  it('updates only provided fields and clears optional fields with null or blank', () => {
    const contactId = crypto.randomUUID();
    expect(
      updateContactInput.parse({ contactId, phone: '+84 912 345 678' }),
    ).toEqual({ contactId, phone: '0912345678' });
    expect(
      updateContactInput.parse({ contactId, phone: null, email: '' }),
    ).toEqual({ contactId, phone: null, email: null });
  });

  it.each([
    { contactId: 'not-a-uuid', name: 'Lân' },
    { contactId: '00000000-0000-4000-8000-000000000000' },
    { contactId: '00000000-0000-4000-8000-000000000000', name: null },
    { contactId: '00000000-0000-4000-8000-000000000000', name: ' ' },
  ])('rejects update input %j', (input) => {
    expect(updateContactInput.safeParse(input).success).toBe(false);
  });
});
