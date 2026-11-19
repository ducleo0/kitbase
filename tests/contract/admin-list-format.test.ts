import { expect, it } from 'vitest';
import { formatAdminValue } from '../../apps/admin/src/collection-list.js';

it('formats dates without host timezone and datetimes in Vietnam, empty and protected refs', () => {
  expect(
    formatAdminValue({ field: 'day', kind: 'date' }, { day: '2026-11-05' }),
  ).toBe('05/11/2026');
  expect(
    formatAdminValue(
      { field: 'at', kind: 'datetime' },
      { at: '2026-11-05T00:30:00Z' },
    ),
  ).toContain('07:30');
  expect(
    formatAdminValue({ field: 'name', kind: 'text' }, { name: null }),
  ).toBe('—');
  expect(
    formatAdminValue(
      { field: 'owner', kind: 'member' },
      { owner: 'secret-id', refs: { owner: { hidden: true, title: null } } },
    ),
  ).not.toContain('secret-id');
});

it('renders only declared enum labels without exposing raw values', () => {
  expect(
    formatAdminValue(
      {
        field: 'stage',
        kind: 'enum',
        enumLabels: { secret: 'fixture.untranslated' },
      },
      { stage: 'secret' },
    ),
  ).toBe('—');
  expect(
    formatAdminValue(
      { field: 'stage', kind: 'enum', enumLabels: { secret: 'admin.list' } },
      { stage: 'secret' },
    ),
  ).toBe('Danh sách');
});
