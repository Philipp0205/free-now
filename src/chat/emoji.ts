/** Longest accepted reaction, in UTF-16 units. The longest standard sequences (a family, a flag with a subdivision) are well under this. */
export const EMOJI_MAX_UNITS = 32;

// The `v` flag needs ES2024 in a literal, so build it. RGI_Emoji is the standard set: single emoji, skin tones, flags, keycaps and ZWJ sequences.
const RGI_EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * The canonical form of exactly one emoji grapheme of bounded length, or null.
 * The picker data adds a redundant U+FE0F to emoji that already show as emoji (a check mark button),
 * so when the value is not RGI but is once every U+FE0F is stripped, the stripped form wins.
 * Text-default characters (a bare heavy check, a copyright sign) stay rejected.
 */
export function canonicalEmoji(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > EMOJI_MAX_UNITS) return null;
  let count = 0;
  for (const _ of graphemes.segment(value)) {
    count += 1;
    if (count > 1) return null;
  }
  if (RGI_EMOJI.test(value)) return value;
  const stripped = value.replaceAll("\uFE0F", "");
  return stripped.length > 0 && RGI_EMOJI.test(stripped) ? stripped : null;
}

/** True for exactly one emoji grapheme of bounded length (the picker's redundant U+FE0F form counts). */
export function isSingleEmoji(value: unknown): value is string {
  return canonicalEmoji(value) !== null;
}
