// C16-S07: a Relation value shown as record chips (flow C05 T27). A target
// the reader may not see is replaced by admin.no_access, never a chip or id.
import { Fragment, type ReactNode } from 'react';
import type { RelationRef } from './relation-refs.js';
import { vi } from './i18n/vi.js';

export function RelationChips({
  refs,
  hrefFor,
  onOpen,
}: {
  refs: readonly RelationRef[];
  hrefFor?: (id: string) => string;
  onOpen?: (id: string) => void;
}): ReactNode {
  if (!refs.length) return '—';
  if (refs.every((ref) => ref.hidden))
    return <span className="relation-denied">{vi['admin.no_access']}</span>;
  let denied = false;
  return (
    <span className="relation-chips">
      {refs.map((ref, index) => {
        const key = `${ref.id}-${String(index)}`;
        if (ref.hidden) {
          if (denied) return null;
          denied = true;
          return (
            <span key={key} className="relation-denied">
              {vi['admin.no_access']}
            </span>
          );
        }
        if (ref.missing || ref.title === null) return <span key={key}>—</span>;
        const chip = (
          <span className="record-chip" data-relation-id={ref.id}>
            <span className="record-mark" aria-hidden="true">
              {Array.from(ref.title)[0] ?? ''}
            </span>
            <span>{ref.title}</span>
          </span>
        );
        if (!onOpen) return <Fragment key={key}>{chip}</Fragment>;
        return (
          <a
            key={key}
            className="relation-link"
            href={hrefFor?.(ref.id)}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpen(ref.id);
            }}
          >
            {chip}
          </a>
        );
      })}
    </span>
  );
}
