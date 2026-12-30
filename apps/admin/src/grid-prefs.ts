// C05-S15 · ADR-024 §4: column widths, visibility and order live in this
// browser only, keyed by person + workspace + module. No server, no PII.
import { z } from 'zod';

export const minColumnWidth = 80;
export const maxColumnWidth = 640;
export const defaultColumnWidth = 180;
export const defaultTitleWidth = 260;

const prefsSchema = z.object({
  widths: z.record(z.string(), z.number()).default({}),
  order: z.array(z.string()).default([]),
  // Absent means "use the defaults"; present means the person chose.
  hidden: z.array(z.string()).optional(),
});
export type GridPrefs = z.infer<typeof prefsSchema>;
export const emptyPrefs = (): GridPrefs => ({ widths: {}, order: [] });

/**
 * C05-309: prefs need a real account id. No id means no key, so nothing is
 * read from or written to localStorage for this visit.
 */
export function prefsKey(
  accountId: string,
  workspaceId: string,
  entity: string,
): string;
export function prefsKey(
  accountId: string | undefined,
  workspaceId: string,
  entity: string,
): string | undefined;
export function prefsKey(
  accountId: string | undefined,
  workspaceId: string,
  entity: string,
): string | undefined {
  const owner = accountId?.trim();
  return owner
    ? `kitbase.grid/${encodeURIComponent(owner)}/${workspaceId}/${entity}`
    : undefined;
}
const prefsPrefix = (owner: string) =>
  `kitbase.grid/${encodeURIComponent(owner)}/`;

/**
 * C05-309: preferences used to be keyed by email. Move every key of that
 * person to the account id; an existing id key wins, and the email key is
 * removed so no PII stays in localStorage.
 */
export function migrateLegacyPrefs(
  accountId: string | undefined,
  legacyOwner: string | undefined,
) {
  const account = accountId?.trim();
  const legacy = legacyOwner?.trim();
  if (!account || !legacy || account === legacy) return;
  try {
    const storage = window.localStorage;
    const prefix = prefsPrefix(legacy);
    const oldKeys: string[] = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) oldKeys.push(key);
    }
    for (const oldKey of oldKeys) {
      const newKey = `kitbase.grid/${encodeURIComponent(account)}/${oldKey.slice(prefix.length)}`;
      if (storage.getItem(newKey) === null) {
        const raw = storage.getItem(oldKey);
        if (raw !== null) storage.setItem(newKey, raw);
      }
      storage.removeItem(oldKey);
    }
  } catch {
    // Storage blocked or full: the grid still works for this visit.
  }
}

export function parsePrefs(raw: string | null): GridPrefs {
  if (!raw) return emptyPrefs();
  try {
    const parsed = prefsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyPrefs();
  } catch {
    return emptyPrefs();
  }
}
export function loadPrefs(key: string | undefined): GridPrefs {
  if (!key) return emptyPrefs();
  try {
    return parsePrefs(window.localStorage.getItem(key));
  } catch {
    return emptyPrefs();
  }
}
export function savePrefs(key: string | undefined, prefs: GridPrefs) {
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Storage full or blocked: the grid still works for this visit.
  }
}

export const clampWidth = (value: number) =>
  Math.min(maxColumnWidth, Math.max(minColumnWidth, Math.round(value)));

type Named = { field: string };
export type ResolvedColumns<T extends Named> = {
  /** Every candidate in menu order, title first. */
  all: T[];
  /** Columns shown on the table, in order. */
  visible: T[];
  isHidden: (field: string) => boolean;
};

/**
 * `listColumns` are shown by default; `extraColumns` (detail fields missing
 * from the list view, T17) are hidden by default. Saved names that no longer
 * exist are ignored; the title column is always first and always shown.
 */
export function resolveColumns<T extends Named>(
  listColumns: T[],
  extraColumns: T[],
  titleField: string | undefined,
  prefs: GridPrefs,
): ResolvedColumns<T> {
  const known = [
    ...listColumns,
    ...extraColumns.filter(
      (extra) => !listColumns.some((item) => item.field === extra.field),
    ),
  ];
  const title = known.find((item) => item.field === titleField) ?? known[0];
  const rest = known.filter((item) => item !== title);
  const rank = new Map(prefs.order.map((field, index) => [field, index]));
  const ordered = rest
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const left = rank.get(a.item.field);
      const right = rank.get(b.item.field);
      if (left !== undefined && right !== undefined) return left - right;
      if (left !== undefined) return -1;
      if (right !== undefined) return 1;
      return a.index - b.index;
    })
    .map(({ item }) => item);
  const all = title ? [title, ...ordered] : ordered;
  const defaultHidden = new Set(extraColumns.map((item) => item.field));
  for (const item of listColumns) defaultHidden.delete(item.field);
  const hidden = prefs.hidden ? new Set(prefs.hidden) : defaultHidden;
  const isHidden = (field: string) =>
    field !== title?.field && hidden.has(field);
  return {
    all,
    visible: all.filter((item) => !isHidden(item.field)),
    isHidden,
  };
}

export function columnWidth(
  prefs: GridPrefs,
  field: string,
  isTitle: boolean,
): number {
  const saved = prefs.widths[field];
  return typeof saved === 'number' && Number.isFinite(saved)
    ? clampWidth(saved)
    : isTitle
      ? defaultTitleWidth
      : defaultColumnWidth;
}

/** The menu order after moving `field` by `delta` places (never above the title). */
export function moveField(
  all: string[],
  field: string,
  delta: number,
): string[] {
  const from = all.indexOf(field);
  const to = Math.min(all.length - 1, Math.max(1, from + delta));
  if (from < 1 || from === to) return all;
  const next = [...all];
  next.splice(from, 1);
  next.splice(to, 0, field);
  return next;
}
