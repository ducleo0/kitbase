// Pure field rules shared by every contacts command. No I/O.

export const NAME_MAX = 200;
export const NOTE_MAX = 5000;
export const EMAIL_MAX = 254;

/** NFC so that decomposed input (common on macOS/iOS) compares equal later. */
export function normalizeText(raw: string): string {
  return raw.normalize('NFC').trim();
}

const graphemes = new Intl.Segmenter('vi', { granularity: 'grapheme' });

/** Characters as the user sees them ("ễ" or an emoji counts once). */
export function characterCount(value: string): number {
  return Array.from(graphemes.segment(value)).length;
}
