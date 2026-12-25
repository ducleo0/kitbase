// Pure field rules shared by every catalog command. No I/O.

export const NAME_MAX = 200;
export const CODE_MAX = 64;
/** Money is whole đồng (rule 7), stored as bigint; JSON keeps it a safe integer. */
export const MONEY_MAX = Number.MAX_SAFE_INTEGER;

export const productStatuses = ['selling', 'stopped'] as const;
export type ProductStatus = (typeof productStatuses)[number];

/** NFC, trimmed, inner whitespace collapsed to one space. */
export function normalizeText(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

const graphemes = new Intl.Segmenter('vi', { granularity: 'grapheme' });

/** Characters as the user sees them ("ễ" or an emoji counts once). */
export function characterCount(value: string): number {
  return Array.from(graphemes.segment(value)).length;
}

/**
 * Comparison key for names that must be unique regardless of case and
 * diacritics: "Áo", "ÁO", "Ao" and "áo" share the key "ao"; "Đầm" is "dam".
 */
export function foldKey(value: string): string {
  return normalizeText(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/gu, 'd')
    .toLowerCase();
}

/**
 * Comparison key for SKUs, which are unique regardless of case (issue #240):
 * "AT-01" and "at-01" share the key "at-01". Diacritics still count.
 */
export function skuKey(sku: string): string {
  return sku.toLowerCase();
}

/** SKU and barcode: trimmed, as typed; blank means "no code". */
export function normalizeCode(raw: string): string | null {
  const code = raw.normalize('NFC').trim();
  return code ? code : null;
}
