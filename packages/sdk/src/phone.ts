// Shared Vietnamese phone normalization (ADR-026 §13.7). No I/O.

const MOBILE = /^0\d{9}$/;
const LANDLINE = /^02\d{9}$/;

/**
 * Vietnamese phone numbers only (N29). Returns the national form ("0912345678"),
 * `null` for a blank value, or `undefined` when the value is not a valid number.
 */
export function normalizePhone(raw: string): string | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const compact = trimmed.replace(/[\s.\-()]/g, '');
  let digits: string;
  const international = /^\+?84(\d+)$/.exec(compact);
  if (international?.[1]) {
    // "+84 0912…" repeats the trunk prefix; keep a single leading 0.
    const rest = international[1];
    digits = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (/^\d+$/.test(compact)) digits = compact;
  else return undefined;
  return MOBILE.test(digits) || LANDLINE.test(digits) ? digits : undefined;
}
