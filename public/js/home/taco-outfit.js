// Pure rules for the mascot's automatic outfits. No DOM here.

/** Outfit names for a date in local time: one hat (party over santa), then sunglasses June to August. */
export function outfitsFor(now = new Date(), birthday = false) {
  const month = now.getMonth();
  const outfits = [];
  if (birthday) outfits.push("party");
  else if (month === 11) outfits.push("santa");
  if (month >= 5 && month <= 7) outfits.push("shades");
  return outfits;
}

/** True when the operator flagged the signed-in user's birthday. */
export function isBirthdayUser(user) {
  return user?.buzzAnimation === "birthday";
}
