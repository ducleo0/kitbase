// C16-S06: show the value of a custom field by kind (flow C05 "Hiện và sửa
// theo kiểu", T22–T26). Read-only; editing comes later (T03+).
import type { ReactNode } from 'react';
import { BoolValue } from '../../../packages/ui/src/index.js';
import type { CustomFieldMeta } from './custom-field.js';
import { formatCustom } from './custom-values.js';
import { RelationChips } from './relation-chips.js';
import type { RelationRef } from './relation-refs.js';
import { vi } from './i18n/vi.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const optionOf = (meta: CustomFieldMeta, value: string) =>
  meta.enumValues?.find((option) => option.value === value);

function CustomTag({
  meta,
  value,
}: {
  meta: CustomFieldMeta;
  value: string;
}): ReactNode {
  const option = optionOf(meta, value);
  if (!option) return '—';
  return (
    <span className="custom-tag">
      <span
        className="custom-dot"
        data-color={String(option.color)}
        aria-hidden="true"
      />
      {/* formatCustom reads a multi-select value as an array. */}
      <span>
        {formatCustom(meta, meta.kind === 'multi_select' ? [value] : value)}
      </span>
    </span>
  );
}

const stars = [1, 2, 3, 4, 5] as const;

export function CustomValue({
  meta,
  value,
  panel = false,
  refs,
  onOpenRelation,
  hrefFor,
}: {
  meta: CustomFieldMeta;
  value: unknown;
  /** Side panel / detail: shows the extra affordances (T24, T26). */
  panel?: boolean;
  /** Relation refs from the server (`refs['custom.<key>']`, C16-S07). */
  refs?: readonly RelationRef[];
  onOpenRelation?: (id: string) => void;
  hrefFor?: (id: string) => string;
}): ReactNode {
  if (meta.kind === 'relation')
    return (
      <RelationChips
        refs={refs ?? []}
        {...(hrefFor ? { hrefFor } : {})}
        {...(onOpenRelation ? { onOpen: onOpenRelation } : {})}
      />
    );
  if (meta.kind === 'bool')
    return (
      <BoolValue
        value={value === true}
        yes={vi['admin.bool_yes']}
        no={vi['admin.bool_no']}
      />
    );
  if (meta.kind === 'number' || meta.kind === 'money')
    return (
      <span className="collection-number">{formatCustom(meta, value)}</span>
    );
  if (meta.kind === 'enum') {
    if (typeof value !== 'string' || !value) return '—';
    return <CustomTag meta={meta} value={value} />;
  }
  if (meta.kind === 'multi_select') {
    const values = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
    const known = values.filter((item) => optionOf(meta, item) !== undefined);
    if (!known.length) return '—';
    return (
      <span className="custom-tags">
        {known.map((item) => (
          <CustomTag key={item} meta={meta} value={item} />
        ))}
      </span>
    );
  }
  if (meta.kind === 'url') {
    if (typeof value !== 'string' || !value) return '—';
    const label = formatCustom(meta, value);
    const openLabel = fill(vi['admin.open_link'], { url: label });
    return (
      <>
        <a
          className="custom-link"
          href={value}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          {label}
        </a>
        {panel && (
          <a
            className="custom-open-link"
            href={value}
            target="_blank"
            rel="noopener noreferrer nofollow"
            aria-label={openLabel}
          >
            <svg
              className="custom-open-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
            {/* T24: icon only from 768px (aria-label names it); phone shows the text. */}
            <span className="custom-open-text">{openLabel}</span>
          </a>
        )}
      </>
    );
  }
  if (meta.kind === 'rating') {
    const count =
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 1 &&
      value <= 5
        ? value
        : 0;
    if (!count && !panel) return null;
    return (
      <span
        className="custom-stars"
        role="img"
        aria-label={count ? formatCustom(meta, value) : vi['admin.rating_none']}
      >
        {stars.map((star) => (
          <svg
            key={star}
            className={`custom-star${star <= count ? ' full' : ''}`}
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        ))}
      </span>
    );
  }
  return formatCustom(meta, value);
}
