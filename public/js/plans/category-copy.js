/** Words and emoji for event categories. "other" has no chip, so it is not listed here. */
export const CATEGORY_COPY = {
  label: "Category",
  auto: "Auto",
  other: "Other",
  search: "Search categories",
  noMatch: "No category found",
  chipLabel: (name) => `Category: ${name}`,
  names: {
    food: { emoji: "🍽️", name: "food" },
    drinks: { emoji: "🍻", name: "drinks" },
    coffee: { emoji: "☕", name: "coffee" },
    sport: { emoji: "🏃", name: "sport" },
    outdoors: { emoji: "🌲", name: "outdoors" },
    culture: { emoji: "🎭", name: "culture" },
    concert: { emoji: "🎤", name: "concert" },
    games: { emoji: "🎲", name: "games" },
    party: { emoji: "🎉", name: "party" },
  },
};
