import { expect, it } from 'vitest';
import { vi } from '../../apps/admin/src/i18n/vi.js';
import {
  formatAdminValue,
  relatedTitle,
} from '../../apps/admin/src/collection-list.js';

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

it('shows a document ref title from refs, hides a refused one and leaves a missing one blank', () => {
  expect(
    formatAdminValue(
      { field: 'source_id', kind: 'docref' },
      { source_id: null },
    ),
  ).toBe('');
  expect(
    formatAdminValue(
      { field: 'source_id', kind: 'docref' },
      {
        source_id: 'doc-id',
        refs: {
          variant_id: { id: 'v1', title: 'Áo thun (Đỏ)', hidden: false },
          source_id: {
            entity: 'catalog.variant',
            id: 'doc-id',
            title: 'Áo thun (Đỏ)',
            hidden: false,
          },
        },
      },
    ),
  ).toBe('Áo thun (Đỏ)');
  expect(
    formatAdminValue(
      { field: 'source_id', kind: 'docref' },
      {
        source_id: 'doc-id',
        refs: {
          source_id: {
            entity: 'orders.receipt',
            id: 'doc-id',
            title: null,
            hidden: true,
          },
        },
      },
    ),
  ).toBe(vi['admin.no_access']);
});

it('translates an enum related title with enumLabelKey and keeps other titles', () => {
  expect(
    relatedTitle('inventory.stock_movement', 'reason', { reason: 'opening' }),
  ).toBe(vi['inventory.reason.opening']);
  expect(
    relatedTitle('catalog.product', 'name', { name: 'Áo thun basic' }),
  ).toBe('Áo thun basic');
});
