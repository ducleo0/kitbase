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
  const length = (token: string) => Array.from(token).length;
  // ADR-009 §5 (#241): a one-character word only alongside a longer word;
  // a phone candidate stays one token of at least two characters.
  if (
    !tokens.length ||
    (phone
      ? tokens.some((token) => length(token) < 2)
      : !tokens.some((token) => length(token) >= 2))
  )
    throw new Error('query.invalid_input');
  return tokens.map((token) => {
    const key = phone
      ? sql<string>`platform.vn_phone(${token})`
      : sql<string>`platform.vn_fold(${token})`;
    if (!phone && length(token) < 2) {
      // Starts a word: at the start or after a character that is neither a
      // letter nor a digit. Every other character of the folded key is
      // escaped, so regex syntax in the input is matched literally.
      // Parenthesised: `~` and `||` share one precedence level in Postgres.
      const pattern = sql<string>`('(^|[^[:alnum:]])' || regexp_replace(${key}, '([^[:alnum:]])', repeat(chr(92), 3) || '1', 'g'))`;
      const matches = columns
        .filter(([, column]) => column.kind !== 'phone')
        .map(
          ([name]) =>
            sql`platform.vn_fold(${sql.ref(`r.${name}`)}) ~ ${pattern}`,
        );
      if (!matches.length) return sql`false`;
      return sql`(r.search_text ~ ${pattern} and (${sql.join(matches, sql` or `)}))`;
    }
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
