import { describe, expect, it } from 'vitest';
import { formatAdminValue } from './collection-list.js';
import { vi } from './i18n/vi.js';
import { relationRefs, relationText } from './relation-refs.js';

const one = { id: 'a', title: 'Áo', hidden: false };
const two = { id: 'b', title: 'Quần', hidden: false };

describe('relationRefs', () => {
  it('reads one ref stored as an object', () => {
    expect(relationRefs({ refs: { 'custom.rel': one } }, 'custom.rel')).toEqual(
      [one],
    );
  });

  it('reads many refs stored as an array', () => {
    expect(
      relationRefs({ refs: { 'custom.rel': [one, two] } }, 'custom.rel'),
    ).toEqual([one, two]);
  });

  it('keeps a missing marker', () => {
    const missing = {
      id: 'c',
      title: null,
      hidden: false,
      missing: true,
    };
    expect(
      relationRefs({ refs: { 'custom.rel': missing } }, 'custom.rel'),
    ).toEqual([missing]);
  });

  it('returns an empty list for a wrong shape', () => {
    expect(relationRefs({}, 'custom.rel')).toEqual([]);
    expect(relationRefs({ refs: null }, 'custom.rel')).toEqual([]);
    expect(relationRefs({ refs: { 'custom.rel': 'a' } }, 'custom.rel')).toEqual(
      [],
    );
    expect(
      relationRefs({ refs: { 'custom.rel': { id: 1 } } }, 'custom.rel'),
    ).toEqual([]);
    expect(
      relationRefs({ refs: { 'custom.rel': [one, 'x', two] } }, 'custom.rel'),
    ).toEqual([one, two]);
  });
});

describe('relationText', () => {
  it('joins titles and shows a dash when empty', () => {
    expect(relationText([])).toBe('—');
    expect(relationText([one, two])).toBe('Áo, Quần');
  });

  it('shows no_access once however many refs are hidden', () => {
    const hidden = { id: 'h', title: null, hidden: true };
    expect(relationText([hidden, { ...hidden, id: 'h2' }])).toBe(
      vi['admin.no_access'],
    );
    expect(relationText([one, hidden, { ...hidden, id: 'h3' }])).toBe(
      `Áo, ${vi['admin.no_access']}`,
    );
  });

  it('shows a dash for missing or title-less refs', () => {
    expect(
      relationText([
        { id: 'a', title: null, hidden: false },
        { id: 'b', title: 'Quần', hidden: false, missing: true },
      ]),
    ).toBe('—, —');
  });
});

describe('formatAdminValue with a Relation field in refs', () => {
  it('keeps an ordinary ref or member column readable when another entry is a list', () => {
    const row = {
      owner: 'u1',
      refs: {
        owner: { id: 'u1', title: 'Lan', hidden: false },
        'custom.rel': [one, two],
      },
    };
    expect(formatAdminValue({ field: 'owner', kind: 'member' }, row)).toBe(
      'Lan',
    );
    expect(formatAdminValue({ field: 'owner', kind: 'ref' }, row)).toBe('Lan');
    const denied = {
      ...row,
      refs: { ...row.refs, owner: { id: 'u1', title: null, hidden: true } },
    };
    expect(formatAdminValue({ field: 'owner', kind: 'ref' }, denied)).toBe(
      vi['admin.no_access'],
    );
  });

  it('never shows a Relation id in the text', () => {
    const row = { refs: { 'custom.rel': [one, two] } };
    expect(
      formatAdminValue(
        {
          field: 'custom.rel',
          kind: 'relation',
          custom: {
            id: '00000000-0000-4000-8000-000000000001',
            key: 'rel',
            label: 'Liên kết',
            kind: 'relation',
            pii: false,
            position: 0,
            sortable: false,
          },
        },
        { ...row, 'custom.rel': ['a', 'b'] },
      ),
    ).toBe('Áo, Quần');
  });
});
