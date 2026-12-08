/** Words for private events: the people picker on the Free, Plan and Edit sheets, and the marker on cards. */
export const PRIVATE_COPY = {
  label: "Who is it for",
  search: "Search friends",
  everyoneHint: "Everyone in the circle",
  noMatch: "No one matches",
  allPicked: "Everyone is added",
  /** The aria-label of a chip's remove button. */
  remove: (name) => `Remove ${name}`,
  help: "Pick friends and only they can see it. They are the only ones who get a push.",
  helpEveryone: "Everyone in the circle can see it.",
  marker: "Private",
  /** The marker line with the people, like "Private · with Bea, Cam". */
  withNames: (names) => `Private · with ${names}`,
};
