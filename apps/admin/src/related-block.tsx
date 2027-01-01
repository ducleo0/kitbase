import type { ReactNode } from 'react';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import {
  AdminValue,
  adminLabel,
  formatAdminValue,
  isNumberKind,
  relatedTitle,
} from './collection-list.js';

type View = WorkspaceSchema['modules'][number]['views'][number];
type RelatedBlockMeta = NonNullable<View['related']>[number];
/** ADR-026 §9 E (K01-P7): one column of a related block's `columns`. */
export type RelatedColumn = NonNullable<RelatedBlockMeta['columns']>[number];
type Row = Record<string, unknown>;
export type RelatedLayout = {
  title: RelatedColumn | undefined;
  rest: RelatedColumn[];
};

/**
 * K01-P7: the columns a related row shows — the title column when it is
 * listed, then every other column in manifest order. `undefined` keeps the
 * name-only row of a block without `columns`.
 */
export function relatedLayout(
  columns: readonly RelatedColumn[] | undefined,
  titleField: string,
): RelatedLayout | undefined {
  if (!columns?.length) return undefined;
  return {
    title: columns.find((column) => column.field === titleField),
    rest: columns.filter((column) => column.field !== titleField),
  };
}

/**
 * K01-P7: the rows of one related block. A row is a stretched link on its
 * name; the other columns follow as cells with a hidden label. Above 768px
 * the same rows form a grid under a header row (aria-hidden, labels only).
 */
export function RelatedBlock({
  block,
  rows,
  workspaceId,
  onOpen,
}: {
  block: RelatedBlockMeta;
  rows: readonly Row[];
  workspaceId: string;
  onOpen: (entity: string, id: string) => void;
}) {
  const layout = relatedLayout(block.columns, block.titleField);
  const link = (row: Row, text: ReactNode) => (
    <a
      href={`/w/${workspaceId}/collections/${block.entity}/${typeof row.id === 'string' ? encodeURIComponent(row.id) : ''}`}
      onClick={(event) => {
        event.preventDefault();
        if (typeof row.id === 'string') onOpen(block.entity, row.id);
      }}
    >
      {text}
    </a>
  );
  if (!layout)
    return (
      <ul className="related-list">
        {rows.map((row, n) => (
          <li
            className="related-row"
            key={typeof row.id === 'string' ? row.id : n}
          >
            {link(row, relatedTitle(block.entity, block.titleField, row))}
          </li>
        ))}
      </ul>
    );
  const titleColumn = layout.title;
  return (
    <>
      <div className="related-head" aria-hidden="true">
        <span
          className={
            titleColumn && isNumberKind(titleColumn.kind)
              ? 'collection-number'
              : undefined
          }
        >
          {titleColumn ? adminLabel(titleColumn.labelKey) : ''}
        </span>
        {layout.rest.map((column) => (
          <span
            key={column.field}
            className={
              isNumberKind(column.kind) ? 'collection-number' : undefined
            }
          >
            {adminLabel(column.labelKey)}
          </span>
        ))}
      </div>
      <ul className="related-list">
        {rows.map((row, n) => (
          <li
            className="related-row"
            key={typeof row.id === 'string' ? row.id : n}
          >
            {link(
              row,
              titleColumn
                ? formatAdminValue(titleColumn, row)
                : relatedTitle(block.entity, block.titleField, row),
            )}
            {layout.rest.map((column) => (
              <span
                key={column.field}
                className={
                  isNumberKind(column.kind)
                    ? 'related-cell collection-number'
                    : 'related-cell'
                }
              >
                <span className="visually-hidden">
                  {adminLabel(column.labelKey)}
                </span>{' '}
                <AdminValue column={column} row={row} />
              </span>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
