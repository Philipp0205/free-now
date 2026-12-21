/** Longest accepted reaction, in UTF-16 units. The longest standard sequences (a family, a flag with a subdivision) are well under this. */
export const EMOJI_MAX_UNITS = 32;

// The `v` flag needs ES2024 in a literal, so build it. RGI_Emoji is the standard set: single emoji, skin tones, flags, keycaps and ZWJ sequences.
const RGI_EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const TEXT_EMOJI = new RegExp("[\\p{Emoji}--\\p{Emoji_Presentation}--\\p{Emoji_Component}](?!\\p{Emoji_Modifier})", "gv");
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * The canonical form of exactly one emoji grapheme of bounded length, or null.
 * Normalize presentation selectors, then qualify text-default emoji and keycaps.
 * The final RGI check rejects text, standalone digits and non-emoji ZWJ chains.
 */
export function canonicalEmoji(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > EMOJI_MAX_UNITS) return null;
  let count = 0;
  for (const _ of graphemes.segment(value)) {
    count += 1;
    if (count > 1) return null;
  }
  if (RGI_EMOJI.test(value)) return value;
  const stripped = value.replace(/[\uFE0E\uFE0F]/g, "");
  if (RGI_EMOJI.test(stripped)) return stripped;
  const qualified = stripped.replace(TEXT_EMOJI, "$&\uFE0F").replace(/([#*0-9])\u20E3/g, "$1\uFE0F\u20E3");
  return RGI_EMOJI.test(qualified) ? qualified : null;
}

/** True for exactly one emoji grapheme of bounded length, including presentation variants. */
export function isSingleEmoji(value: unknown): value is string {
  return canonicalEmoji(value) !== null;
}
