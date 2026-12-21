import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EMOJI_MAX_UNITS, canonicalEmoji, isSingleEmoji } from "../../src/chat/emoji.js";
import { REACTIONS } from "../../src/chat/chat.js";
import { canonicalEmoji as clientCanonicalEmoji, toggledReactions, REACTIONS as CLIENT_REACTIONS } from "../../public/js/mentions.js";

test("one emoji grapheme is accepted: quick set, pictographs, skin tones, flags, keycaps, ZWJ sequences", () => {
  for (const ok of [...REACTIONS, "🎉", "👋", "🫠", "🙂", "👍🏽", "🇩🇪", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "1️⃣", "#️⃣", "👨‍👩‍👧‍👦", "🏳️‍🌈", "🧑🏽‍🤝‍🧑🏿", "⌚", "❤️‍🔥"]) {
    assert.equal(isSingleEmoji(ok), true, JSON.stringify(ok));
    assert.ok(ok.length <= EMOJI_MAX_UNITS, ok);
  }
});

test("empty, plain text, digits, several emoji, whitespace and stray joiners are rejected", () => {
  for (const bad of ["", " ", "a", "A", "1", "#", "*", "hello", "👍a", "a👍", "👍 ", " 👍", "👍👍", "🎉🎉", "👍🏽👍🏽", "🇩🇪🇫🇷", "\u200d", "\u{1F3FD}x", "\ufe0f", "👍\n", "<b>", "a\uFE0F", "👩‍🍕"]) {
    assert.equal(isSingleEmoji(bad), false, JSON.stringify(bad));
  }
});

test("the picker's redundant U+FE0F form is accepted and canonicalized", () => {
  for (const ok of ["\u2705\uFE0F", "👍\uFE0F", "\u2B50\uFE0F", "\u2714\uFE0F", "\u2611\uFE0F", "😍"]) {
    assert.equal(isSingleEmoji(ok), true, JSON.stringify(ok));
  }
  assert.equal(canonicalEmoji("\u2705\uFE0F"), "\u2705");
  assert.equal(canonicalEmoji("👍\uFE0F"), "👍");
  assert.equal(canonicalEmoji("\u2764\uFE0F"), "\u2764\uFE0F");
  assert.equal(canonicalEmoji("\u2714\uFE0F"), "\u2714\uFE0F");
  for (const bad of ["hello", "👍😍", "\u2705\uFE0F\u2705\uFE0F"]) {
    assert.equal(canonicalEmoji(bad), null, JSON.stringify(bad));
  }
});

test("text-default emoji and variation selectors normalize identically on client and server", () => {
  const pairs = [
    ["✅", "✅"], ["✅\uFE0F", "✅"], ["✅\uFE0E", "✅"],
    ["✔", "✔️"], ["✔\uFE0E", "✔️"], ["✔️", "✔️"],
    ["☑", "☑️"], ["☑\uFE0E", "☑️"], ["☑️", "☑️"],
    ["❤", "❤️"], ["©", "©️"], ["™", "™️"],
    ["1\u20E3", "1️⃣"], ["1\uFE0E\u20E3", "1️⃣"],
    ["🏳‍🌈", "🏳️‍🌈"], ["👩‍⚕", "👩‍⚕️"],
    ["🕵🏽‍♀", "🕵🏽‍♀️"],
    ["❤\uFE0E‍🔥\uFE0F", "❤️‍🔥"],
    ["👁️‍🗨", "👁️‍🗨️"],
  ];
  for (const [input, expected] of pairs) {
    assert.equal(canonicalEmoji(input), expected, JSON.stringify(input));
    assert.equal(clientCanonicalEmoji(input), expected, JSON.stringify(input));
    assert.equal(canonicalEmoji(expected), expected, "canonicalization is idempotent");
  }
});

test("the client canonicalizes the picker's redundant U+FE0F form like the server, so picking it again toggles it off", () => {
  for (const emoji of ["\u2705\uFE0F", "👍\uFE0F", "\u2B50\uFE0F", "\u2705", "\u2714\uFE0F", "\u2611\uFE0F", "😍", "\u2714", "©", "hello"]) {
    assert.equal(clientCanonicalEmoji(emoji), canonicalEmoji(emoji) ?? emoji, JSON.stringify(emoji));
  }
  assert.equal(clientCanonicalEmoji("\u2705\uFE0F"), "\u2705");
});

test("every emoji in the picker data is accepted", () => {
  const data = JSON.parse(readFileSync("node_modules/emoji-picker-element-data/en/emojibase/data.json", "utf8")) as Array<{ emoji: string; skins?: Array<{ emoji: string }> }>;
  const all = data.flatMap((item) => [item.emoji, ...(item.skins ?? []).map((skin) => skin.emoji)]);
  assert.ok(all.length > 1000);
  assert.deepEqual(all.filter((emoji) => !isSingleEmoji(emoji)), []);
  for (const emoji of all) {
    const expected = canonicalEmoji(emoji);
    for (const variant of [emoji.replaceAll("\uFE0F", ""), emoji.replaceAll("\uFE0F", "\uFE0E"), `${emoji}\uFE0F`]) {
      assert.equal(canonicalEmoji(variant), expected, JSON.stringify(variant));
      assert.equal(clientCanonicalEmoji(variant), expected, JSON.stringify(variant));
    }
  }
});

test("non-strings, indexes and overlong values are rejected", () => {
  for (const bad of [0, 1, 5, -1, NaN, true, false, null, undefined, {}, [], ["👍"], { emoji: "👍" }, Symbol.iterator]) {
    assert.equal(isSingleEmoji(bad), false, String(bad));
  }
  assert.equal(isSingleEmoji("👍".repeat(EMOJI_MAX_UNITS)), false);
  // One grapheme joined past the bound: a ZWJ chain of many people is not a real emoji.
  const soup = Array.from({ length: 30 }, () => "👩").join("\u200d");
  assert.ok(soup.length > EMOJI_MAX_UNITS);
  assert.equal(isSingleEmoji(soup), false);
  assert.equal(isSingleEmoji("x".repeat(10_000)), false);
});

test("the client quick list matches the server's, so pills sort the same on both sides", () => {
  assert.deepEqual([...CLIENT_REACTIONS], [...REACTIONS]);
});

test("toggledReactions keeps the quick reactions first in order and puts other emoji after them in the order they came", () => {
  const me = "Ada";
  let list = toggledReactions([], "🎉", me);
  assert.deepEqual(list, [{ emoji: "🎉", count: 1, mine: true, names: ["Ada"] }]);
  list = toggledReactions(list, "👋", me);
  list = toggledReactions(list, "🔥", me);
  list = toggledReactions(list, "👍", me);
  assert.deepEqual(list.map((item) => item.emoji), ["👍", "🔥", "🎉", "👋"]);
  // Taking one back removes the pill; another person's count on a custom emoji goes up and down.
  const others = [{ emoji: "🎉", count: 1, mine: false, names: ["Nia"] }];
  const joined = toggledReactions(others, "🎉", me);
  assert.deepEqual(joined, [{ emoji: "🎉", count: 2, mine: true, names: ["Nia", "Ada"] }]);
  assert.deepEqual(toggledReactions(joined, "🎉", me), others);
  assert.deepEqual(toggledReactions(toggledReactions([], "👋", me), "👋", me), []);
  // The input is not changed.
  assert.deepEqual(others, [{ emoji: "🎉", count: 1, mine: false, names: ["Nia"] }]);
});
