// Whole numbers and money in đồng (ADR-026 §7, architecture rule 7), shared by
// module columns and C16 custom fields Number (scale 0) and Currency. Pure and
// locale-fixed so every screen shows `1.096` and `1.250.000 ₫` the same way
// (flow C05 "Hiện và sửa theo kiểu").

/** `1096` → `1.096`. */
export function formatWholeNumber(value: number): string {
  const digits = String(Math.abs(Math.trunc(value))).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    '.',
  );
  return value < 0 ? `-${digits}` : digits;
}

/** `1250000` → `1.250.000 ₫` (no-break space before the currency sign). */
export function formatMoney(value: number): string {
  return `${formatWholeNumber(value)}\u00a0₫`;
}

export type WholeNumberInput =
  { readonly ok: true; readonly value: number | null } | { readonly ok: false };

/**
 * Reads what a person typed: `1250000` or grouped `1.250.000` (dot or space
 * between groups of three). Blank is `null`. Letters, signs, decimals
 * (`1,5`, `1.5`) and numbers beyond the safe integer range are rejected, so
 * the caller can show `admin.invalid_int` / `admin.invalid_money`. Money may
 * keep a trailing `₫` as pasted from a screen.
 */
export function parseWholeNumber(
  text: string,
  options: { readonly money?: boolean } = {},
): WholeNumberInput {
  let value = text.trim();
  if (options.money) value = value.replace(/[\s\u00a0]*₫$/, '');
  if (!value) return { ok: true, value: null };
  if (!/^(\d+|\d{1,3}([.\s\u00a0]\d{3})+)$/.test(value)) return { ok: false };
  const number = Number(value.replace(/[.\s\u00a0]/g, ''));
  return Number.isSafeInteger(number)
    ? { ok: true, value: number }
    : { ok: false };
}
