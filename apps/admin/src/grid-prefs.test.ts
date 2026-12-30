import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampWidth,
  columnWidth,
  emptyPrefs,
  loadPrefs,
  migrateLegacyPrefs,
  moveField,
  parsePrefs,
  prefsKey,
  resolveColumns,
  savePrefs,
} from './grid-prefs.js';

const col = (field: string) => ({ field });
const list = [col('name'), col('phone'), col('email')];
const extra = [col('name'), col('phone'), col('email'), col('note')];

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  vi.stubGlobal('window', { localStorage: storage });
  return data;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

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
  it('keys prefs by account id', () => {
    const accountId = '0b3b4a8e-9b5a-4b7c-8f6d-1a2b3c4d5e6f';
    expect(prefsKey(accountId, 'ws-1', 'contacts.contact')).toBe(
      `kitbase.grid/${accountId}/ws-1/contacts.contact`,
    );
  });
  it('writes nothing and reads nothing when the owner is missing', () => {
    const data = fakeStorage();
    const key = prefsKey(undefined, 'ws-1', 'contacts.contact');
    expect(key).toBeUndefined();
    savePrefs(key, { widths: { phone: 300 }, order: [], hidden: ['phone'] });
    expect(data.size).toBe(0);
    expect(loadPrefs(key)).toEqual(emptyPrefs());
    const empty = prefsKey('', 'ws-1', 'contacts.contact');
    expect(empty).toBeUndefined();
    expect(loadPrefs(empty)).toEqual(emptyPrefs());
    savePrefs(empty, emptyPrefs());
    savePrefs(prefsKey('   ', 'ws-1', 'contacts.contact'), emptyPrefs());
    expect(data.size).toBe(0);
  });
  it('leaves the legacy email key alone when there is no account id', () => {
    const email = 'person@example.test';
    const oldKey = prefsKey(email, 'ws-1', 'contacts.contact');
    const data = fakeStorage({
      [oldKey]: JSON.stringify({ widths: {}, order: [], hidden: ['phone'] }),
    });
    migrateLegacyPrefs(undefined, email);
    expect(data.has(oldKey)).toBe(true);
    migrateLegacyPrefs('', email);
    expect(data.has(oldKey)).toBe(true);
  });
  it('moves prefs saved under the old email key to the account id', () => {
    const accountId = '0b3b4a8e-9b5a-4b7c-8f6d-1a2b3c4d5e6f';
    const email = 'person@example.test';
    const oldKey = prefsKey(email, 'ws-1', 'contacts.contact');
    const newKey = prefsKey(accountId, 'ws-1', 'contacts.contact');
    const data = fakeStorage({
      [oldKey]: JSON.stringify({ widths: {}, order: [], hidden: ['phone'] }),
    });
    migrateLegacyPrefs(accountId, email);
    expect(data.has(oldKey)).toBe(false);
    expect(loadPrefs(newKey).hidden).toEqual(['phone']);
  });
  it('keeps the account id prefs when both keys exist and removes the email key', () => {
    const accountId = '0b3b4a8e-9b5a-4b7c-8f6d-1a2b3c4d5e6f';
    const email = 'person@example.test';
    const oldKey = prefsKey(email, 'ws-1', 'contacts.contact');
    const newKey = prefsKey(accountId, 'ws-1', 'contacts.contact');
    const data = fakeStorage({
      [oldKey]: JSON.stringify({ widths: {}, order: [], hidden: ['phone'] }),
      [newKey]: JSON.stringify({ widths: {}, order: [], hidden: ['email'] }),
    });
    migrateLegacyPrefs(accountId, email);
    expect(loadPrefs(newKey).hidden).toEqual(['email']);
    expect(data.has(oldKey)).toBe(false);
  });
});
