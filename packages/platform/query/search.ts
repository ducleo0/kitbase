import { sql, type RawBuilder } from 'kysely';
import type { ModuleManifest } from '../../sdk/src/module.js';

/** Bound patterns only; wildcard characters in user input are always literal. */
export function searchConditions(
  table: ModuleManifest['tables'][string],
  query: string,
): RawBuilder<unknown>[] {
  const columns = Object.entries(table.columns).filter(([, c]) => c.searchable);
  const phone = /^\+?[\d\s.()-]+$/u.test(query.trim());
  const tokens = phone
    ? [query.trim()]
    : query.normalize('NFC').trim().split(/\s+/u);
  if (!tokens.length || tokens.some((token) => Array.from(token).length < 2))
    throw new Error('query.invalid_input');
  return tokens.map((token) => {
    const key = phone
      ? sql<string>`platform.vn_phone(${token})`
      : sql<string>`platform.vn_fold(${token})`;
    const pattern = sql<string>`'%' || replace(replace(replace(${key}, chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%'`;
    const matches = columns
      .filter(([, column]) => phone || column.kind !== 'phone')
      .map(([name, column]) => {
        const value = sql.ref(`r.${name}`);
        const folded =
          column.kind === 'phone'
            ? sql`platform.vn_phone(${value})`
            : sql`platform.vn_fold(${value})`;
        // Numeric searches can still match text; phone matching needs 4 digits.
        // A complete foreign number must retain its country code. Short fragments
        // remain substring searches, without inferring any missing country code.
        return column.kind === 'phone'
          ? sql`(length(${key}) >= 4 and ${folded} like ${pattern}
              and (length(${key}) < 10 or ${folded} ~ '^0[0-9]{9}$' or ${folded} = ${key}))`
          : sql`${folded} like ${pattern}`;
      });
    if (!matches.length) return sql`false`;
    return sql`(r.search_text like ${pattern} and (${sql.join(matches, sql` or `)}))`;
  });
}
