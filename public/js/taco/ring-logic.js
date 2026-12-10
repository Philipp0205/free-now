/** Ring tier for a taco level: plain, color, metal, glow or legend. Unknown or odd levels are plain. */
export function ringTier(level) {
  const n = Number.isFinite(level) ? Math.floor(level) : 0;
  if (n >= 6) return "legend";
  if (n === 5) return "glow";
  if (n >= 3) return "metal";
  if (n >= 1) return "color";
  return "plain";
}

/** A person's taco level: their own taco, the viewer's, a circle member, then a chat participant. Unknown is 0. */
export function levelOf(person, { me, members = [], participants = [] } = {}) {
  if (Number.isFinite(person?.taco?.level)) return person.taco.level;
  const id = person?.id;
  if (!id) return 0;
  if (me?.user?.id === id && Number.isFinite(me.taco?.level)) return me.taco.level;
  const known = (members || []).find((m) => m.id === id && Number.isFinite(m.taco?.level));
  if (known) return known.taco.level;
  const chatty = (participants || []).find((p) => p.id === id && Number.isFinite(p.level));
  return chatty ? chatty.level : 0;
}
