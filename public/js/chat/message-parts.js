/**
 * A chat message cut into pieces for the thread. The links come from the kit (AppKit.chatLinks.find, ak-chat-links.js);
 * the mentions are the app's. No DOM and no Preact, so tests can import it once window.AppKit is there.
 */

/**
 * The message cut into `{ type: "text" | "mention" | "link", text }` pieces, in order, with `name` on a mention
 * and `url` on a link. `mentions` are `{ start, end, name }` from findMentions. A mention inside a URL stays part of it.
 */
export function messageParts(text, mentions = []) {
  const source = String(text ?? "");
  const links = window.AppKit.chatLinks.find(source);
  const marks = [
    ...links.map((link) => ({ type: "link", start: link.start, end: link.end, url: link.url })),
    ...mentions
      .filter((mention) => !links.some((link) => mention.start < link.end && mention.end > link.start))
      .map((mention) => ({ type: "mention", start: mention.start, end: mention.end, name: mention.name })),
  ].sort((a, b) => a.start - b.start);
  const parts = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start > at) parts.push({ type: "text", text: source.slice(at, mark.start) });
    const piece = { ...mark, text: source.slice(mark.start, mark.end) };
    delete piece.start;
    delete piece.end;
    parts.push(piece);
    at = mark.end;
  }
  if (at < source.length) parts.push({ type: "text", text: source.slice(at) });
  return parts;
}
