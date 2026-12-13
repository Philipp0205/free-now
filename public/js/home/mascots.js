// The mascots a circle can pick: pure data, no DOM. A mascot is a skin: the stage rules in taco-joy.js are the same for all.
// The taco keeps its drawn face, arm and outfits (taco-shell.js); every other mascot is a Noto Emoji object (see THIRD_PARTY.md).
export const DEFAULT_MASCOT = "taco";
export const CATEGORIES = ["friends", "sports", "interests", "food"];

// Where the stage face sits on an object in the 124x124 box: the centre of the object unless a mascot lists its own spot.
// An animal with `skin` gets a patch of that colour behind the face, which hides its own eyes and mouth.
const MIDDLE = { x: 62, y: 66, scale: 0.8, rotate: 0 };
const FACE_SPOTS = {
  cat: { x: 62, y: 72, scale: 1.3, skin: "#ffc022" },
  fox: { x: 65, y: 72, scale: 1.1, skin: "#ff6b15" },
  panda: { x: 62, y: 68, scale: 1.3, skin: "#ffffff" },
  frog: { x: 62, y: 70, scale: 0.9, skin: "#8cc63f" },
  penguin: { x: 47, y: 70, scale: 0.75, skin: "#ffffff" },
  unicorn: { x: 59, y: 63, scale: 0.9, skin: "#e8e8e8" },
  ghost: { x: 64, y: 60, scale: 1.3, skin: "#e6e6e6" },
  bicycle: { x: 60, y: 66, scale: 0.75, skin: "#ffffffcc" },
  biceps: { x: 66, y: 72, skin: "#ffd98a" },
  "running-shoe": { x: 62, y: 70, scale: 0.8, skin: "#ffffffcc" },
  "soccer-ball": { y: 62, scale: 0.95, skin: "#ffffffdd" },
  wine: { y: 52, scale: 0.75, skin: "#ffffffcc" },
  popcorn: { y: 76, scale: 0.95, skin: "#fff6e0dd" },
  guitar: { x: 51, y: 64, scale: 0.85, rotate: -35, skin: "#ffffffcc" },
  books: { x: 60, y: 60, scale: 0.85, skin: "#ffffffdd" },
  coffee: { y: 58, scale: 0.8, skin: "#ffffffdd" },
  pizza: { x: 56, y: 64, scale: 0.8, skin: "#ffe3a3dd" },
  avocado: { y: 66, scale: 0.9, skin: "#d7e88add" },
  burrito: { y: 62, scale: 0.8, rotate: 45, skin: "#f3dfb8dd" },
};

const make = (category, list) => list.map(([id, label, code]) => ({ id, label, category, art: `/mascots/emoji_u${code}.svg`, face: { ...MIDDLE, ...FACE_SPOTS[id] } }));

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
