// The mascots a circle can pick: pure data, no DOM. A mascot is a skin: the stage rules in taco-joy.js are the same for all.
// The taco keeps its drawn face, arm and outfits (taco-shell.js); every other mascot is a Noto Emoji object (see THIRD_PARTY.md).
export const DEFAULT_MASCOT = "taco";
export const CATEGORIES = ["friends", "sports", "interests", "food"];

const make = (category, list) => list.map(([id, label, code]) => ({ id, label, category, art: `/mascots/emoji_u${code}.svg` }));

export const MASCOTS = [
  ...make("friends", [["taco", "Taco", "1f32e"], ["cat", "Cat", "1f431"], ["fox", "Fox", "1f98a"], ["panda", "Panda", "1f43c"],
    ["frog", "Frog", "1f438"], ["penguin", "Penguin", "1f427"], ["unicorn", "Unicorn", "1f984"], ["ghost", "Ghost", "1f47b"]]),
  ...make("sports", [["bicycle", "Bicycle", "1f6b2"], ["biceps", "Biceps", "1f4aa"], ["running-shoe", "Running shoe", "1f45f"], ["soccer-ball", "Soccer ball", "26bd"]]),
  ...make("interests", [["wine", "Wine", "1f377"], ["popcorn", "Popcorn", "1f37f"], ["guitar", "Guitar", "1f3b8"], ["books", "Books", "1f4da"], ["coffee", "Coffee", "2615"]]),
  ...make("food", [["pizza", "Pizza", "1f355"], ["avocado", "Avocado", "1f951"], ["burrito", "Burrito", "1f32f"]]),
];

/** The mascot with an id; the taco for a missing or unknown id. */
export const mascotById = (id) => MASCOTS.find((mascot) => mascot.id === id) ?? MASCOTS[0];

/** The mascot of a circle payload (circle.mascot), the taco when it has none. */
export const mascotOfCircle = (circle) => mascotById(circle?.mascot);

/** True for the taco, the one mascot with a drawn face, arm and outfits. */
export const isDrawn = (mascot) => mascot.id === DEFAULT_MASCOT;

/** The mascots of one category, in picker order. */
export const mascotsIn = (category) => MASCOTS.filter((mascot) => mascot.category === category);

/** A Noto Emoji object as svg markup in the 124x124 mascot box, for every mascot but the taco. */
export const objectArt = (mascot) => `<image href="${mascot.art}" x="8" y="14" width="108" height="104"/>`;
