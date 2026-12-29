import { describe, expect, it } from 'vitest';
import { createProductRegistry } from '../../apps/api/src/composition.js';
import { formatAdminValue } from '../../apps/admin/src/collection-list.js';

const readableKinds = new Set(['ref', 'member', 'docref']);

/**
 * C05-309: hidden detail columns can only show real values when the list
 * query returns them (the server resolves refs only for its `fields`).
 */
function detailOnlyReadableColumns() {
  const cases: { module: string; entity: string; query: string }[] = [];
  for (const module of createProductRegistry().list()) {
    const views = module.admin?.views ?? [];
    for (const detail of views) {
      if (detail.kind !== 'detail' || !detail.query) continue;
      const table = module.tables[detail.entity.slice(module.id.length + 1)];
      if (!table) continue;
      const listColumns = new Set(
        views
          .filter(
            (view) =>
              view.kind === 'list' &&
              view.entity === detail.entity &&
              view.query === detail.query,
          )
          .flatMap((view) => view.columns ?? []),
      );
      const hidden = (detail.columns ?? []).filter(
        (field) =>
          !listColumns.has(field) &&
          readableKinds.has(table.columns[field]?.kind ?? ''),
      );
      if (!hidden.length) continue;
      const query = module.queries.find((item) => item.name === detail.query);
      expect(
        query?.collection,
        `${module.id}: ${detail.entity} query ${detail.query}`,
      ).toBeDefined();
      for (const field of hidden)
        expect(
          query?.collection?.fields,
          `${module.id}: ${detail.entity}.${field} missing from ${detail.query}.fields`,
        ).toContain(field);
      cases.push({
        module: module.id,
        entity: detail.entity,
        query: detail.query,
      });
    }
  }
  return cases;
}

describe('C05-309 hidden detail columns and readable refs', () => {
  it('keeps every ref/member/docref detail-only column in the list query fields', () => {
    expect(detailOnlyReadableColumns().length).toBeGreaterThan(0);
  });

  it('formats ref and member columns from refs as titles, not a dash', () => {
    const ref = formatAdminValue(
      { field: 'contact_id', kind: 'ref' },
      {
        contact_id: '0b3b4a8e-9b5a-4b7c-8f6d-1a2b3c4d5e6f',
        refs: {
          contact_id: { title: 'Lê Văn Cột', hidden: false },
        },
      },
    );
    expect(ref).toBe('Lê Văn Cột');
    expect(ref).not.toBe('—');
    const member = formatAdminValue(
      { field: 'assignee_member_id', kind: 'member' },
      {
        assignee_member_id: '1c4c5b9f-ac6b-4c8d-9a7e-2b3c4d5e6f70',
        refs: {
          assignee_member_id: { title: 'Lan Nguyễn', hidden: false },
        },
      },
    );
    expect(member).toBe('Lan Nguyễn');
    expect(member).not.toBe('—');
  });
});
