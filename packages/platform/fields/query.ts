// Pure rules for filtering and sorting lists by workspace custom fields
// (ADR-021 §5; ADR-025 §2, §7). No I/O and no SQL: the collection runner
// turns these plans into bound SQL on the `custom` column.
import {
  checkCustomValue,
  type StoredValue,
  type ValueField,
} from './values.js';
import { CUSTOM_IN_MAX } from '../../sdk/src/collection-schema.js';

/** What a list reader needs of an active definition. */
export interface QueryField extends ValueField {
  /** Changes with every edit of the definition (cursor validity, §7.2). */
  revision: number;
}
export type CustomOperator = 'eq' | 'in' | 'isNull';

/** ADR-025 §2, column "Lọc". A kind this release does not know has none. */
export const customFilterOperators: Readonly<
  Record<string, readonly CustomOperator[]>
> = {
  text: ['eq', 'in', 'isNull'],
  longtext: ['isNull'],
  number: ['eq', 'isNull'],
  money: ['eq', 'isNull'],
  bool: ['eq'],
  date: ['isNull'],
  datetime: ['isNull'],
  enum: ['eq', 'in', 'isNull'],
  multi_select: ['in', 'isNull'],
  phone: ['eq', 'in', 'isNull'],
  email: ['eq', 'in', 'isNull'],
  url: ['isNull'],
  rating: ['eq', 'in', 'isNull'],
  relation: ['eq', 'in', 'isNull'],
};

/**
 * One SQL condition on `custom`, all served by the GIN `jsonb_ops` index:
 * `contains` = OR of `custom @> document`, `excludes` = NOT `custom @>`,
 * `hasKey` = `custom ? key` (negated for "empty").
 */
export type CustomCondition =
  | { op: 'contains'; documents: Record<string, StoredValue>[] }
  | { op: 'excludes'; document: Record<string, StoredValue> }
  | { op: 'hasKey'; key: string; present: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `custom.<key>` → `<key>`; anything else is not a custom field path. */
export function customFieldKey(path: string): string | undefined {
  return /^custom\.([a-z][a-z0-9_]{0,39})$/.exec(path)?.[1];
}

/**
 * The stored form a matching row holds for one filter value. Values are
 * normalized like a write (text trimmed, phone and email canonical, number
 * as a JSON number), except that hidden options stay selectable.
 */
function stored(field: QueryField, raw: unknown): StoredValue | undefined {
  if (field.kind === 'relation') {
    if (typeof raw !== 'string' || !UUID.test(raw)) return undefined;
    const id = raw.toLowerCase();
    return field.multiple ? [id] : id;
  }
  if (field.kind === 'multi_select') {
    // One option per value: `in` matches rows holding at least one of them.
    return typeof raw === 'string' &&
      field.enumValues?.some((option) => option.value === raw)
      ? [raw]
      : undefined;
  }
  // `previous = raw`: a hidden option may be filtered on, not newly written.
  const checked = checkCustomValue(field, raw, raw);
  return checked.ok && checked.value !== null ? checked.value : undefined;
}

/**
 * Conditions for `filter['custom.<key>']`, ANDed by the caller. `undefined`
 * when an operator does not fit the kind or a value can never be stored.
 */
export function planCustomFilter(
  field: QueryField,
  operators: Readonly<Record<string, unknown>>,
): CustomCondition[] | undefined {
  const allowed = customFilterOperators[field.kind] ?? [];
  const entries = Object.entries(operators);
  if (!entries.length) return undefined;
  const conditions: CustomCondition[] = [];
  for (const [operator, value] of entries) {
    if (!(allowed as readonly string[]).includes(operator)) return undefined;
    if (operator === 'isNull') {
      if (typeof value !== 'boolean') return undefined;
      conditions.push({ op: 'hasKey', key: field.key, present: !value });
      continue;
    }
    if (field.kind === 'bool') {
      // Only `true` is stored: `eq: false` is "no key" (ADR-025 §2).
      if (typeof value !== 'boolean') return undefined;
      const document = { [field.key]: true };
      conditions.push(
        value
          ? { op: 'contains', documents: [document] }
          : { op: 'excludes', document },
      );
      continue;
    }
    const values = operator === 'in' ? value : [value];
    if (
      !Array.isArray(values) ||
      values.length < 1 ||
      values.length > CUSTOM_IN_MAX
    )
      return undefined;
    const documents = new Map<string, Record<string, StoredValue>>();
    for (const raw of values as unknown[]) {
      const match = stored(field, raw);
      if (match === undefined) return undefined;
      documents.set(JSON.stringify(match), { [field.key]: match });
    }
    conditions.push({ op: 'contains', documents: [...documents.values()] });
  }
  return conditions;
}

/**
 * ADR-025 §7.1: how a sortable kind orders. `text` follows Vietnamese ICU
 * order, `numeric` casts the JSON number, `time` compares the fixed-width
 * UTC text, `option` follows the definition's option order, `flag` puts
 * "no" before "yes".
 */
export type CustomSort =
  | { kind: 'text' | 'numeric' | 'time' | 'flag' }
  | { kind: 'option'; options: string[] };
const sortKinds: Readonly<
  Record<string, 'text' | 'numeric' | 'time' | 'option' | 'flag'>
> = {
  text: 'text',
  number: 'numeric',
  money: 'numeric',
  rating: 'numeric',
  date: 'time',
  datetime: 'time',
  enum: 'option',
  bool: 'flag',
};

export function isSortableCustomKind(kind: string): boolean {
  return Object.hasOwn(sortKinds, kind);
}

/** `undefined` for Long text, Multi-select, Relation, Phone, Email, Link. */
export function planCustomSort(field: QueryField): CustomSort | undefined {
  const kind = sortKinds[field.kind];
  if (!kind) return undefined;
  if (kind === 'option')
    // Archived options keep their place (ADR-025 §7.1).
    return {
      kind,
      options: (field.enumValues ?? []).map((option) => option.value),
    };
  return { kind };
}
