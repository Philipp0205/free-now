/** Automatic event categories from the title and description. Pure, no I/O. */
import { HttpError } from "../lib/http.js";
export const CATEGORIES = ["food", "drinks", "coffee", "sport", "outdoors", "culture", "games", "party", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Words that start with a stem, and short words that must stand alone (with an optional plural s). */
type Rule = { category: Category; stems: string[]; words: string[] };

/** Fixed priority order: the first category with a hit wins. */
const RULES: Rule[] = [
  {
    category: "food",
    stems: ["essen", "mittagessen", "abendessen", "dinner", "sushi", "pizza", "brunch", "lunch", "grill", "restaurant", "barbecue", "bbq", "fruehstueck", "frühstück", "breakfast", "burger", "pasta", "kochen", "döner", "doener"],
    words: [],
  },
  {
    category: "drinks",
    stems: ["bier", "beer", "drink", "wein", "cocktail", "aperol", "biergarten", "stammtisch", "feierabend"],
    words: ["bar", "pub", "wine"],
  },
  { category: "coffee", stems: ["kaffee", "coffee", "cafe", "café"], words: [] },
  {
    category: "sport",
    stems: ["padel", "tennis", "fussball", "fußball", "football", "laufen", "running", "joggen", "jogging", "yoga", "klettern", "bouldern", "volleyball", "basketball", "schwimmen"],
    words: ["run", "gym"],
  },
  {
    category: "outdoors",
    stems: ["wandern", "wanderung", "hike", "hiking", "spaziergang", "picknick", "picnic", "camping", "radtour", "biking", "bergtour"],
    words: ["walk", "bike", "see", "berg", "lake"],
  },
  {
    category: "culture",
    stems: ["kino", "film", "museum", "konzert", "concert", "theater", "theatre", "ausstellung", "comedy", "opera"],
    words: ["oper"],
  },
  {
    category: "games",
    stems: ["spieleabend", "brettspiel", "kartenspiel", "poker", "zocken", "gaming", "schach"],
    words: ["board game", "board games", "karten", "switch", "chess"],
  },
  {
    category: "party",
    stems: ["party", "feier", "geburtstag", "birthday", "disco", "tanzen", "festival", "clubbing"],
    words: ["club", "rave"],
  },
];

const START = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(rule: Rule): RegExp {
  const parts = [...rule.stems.map((s) => `${escape(s)}`), ...rule.words.map((w) => `${escape(w)}s?${END}`)];
  return new RegExp(`${START}(?:${parts.join("|")})`, "iu");
}

const COMPILED = RULES.map((rule) => ({ category: rule.category, re: compile(rule) }));

function firstMatch(text: string): Category | null {
  const hit = COMPILED.find((rule) => rule.re.test(text));
  return hit ? hit.category : null;
}

/** Title wins; the description is only read when the title has no match. */
export function classifyCategory(title: string, description: string | null | undefined): Category {
  return firstMatch(title ?? "") ?? firstMatch(description ?? "") ?? "other";
}

/** Reads a category from a body. Undefined means not sent, null means auto, anything unknown is a 400. */
export function readCategory(body: Record<string, unknown>): Category | null | undefined {
  if (!Object.prototype.hasOwnProperty.call(body, "category")) return undefined;
  const value = body.category;
  if (value === null || value === "auto") return null;
  if (isCategory(value)) return value;
  throw new HttpError(400, "Pick a valid category.");
}

/** True when the value is one of the known categories. */
function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}
