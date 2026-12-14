/** UI copy of the New plan sheet: the text field, the plan card under it and the More rows. */
export const INVITE_CARD_COPY = {
  inputLabel: "Describe your plan",
  placeholder: "tacos tomorrow 7 at luigi's",
  hint: "\u2726 Got it. Tap to change",
  cardLabel: "Your plan",
  titleLabel: "Plan title",
  titleEmpty: "Name your plan",
  pickDay: "Pick a day",
  now: "Now",
  pickPlace: "Pick a place",
  nameFirst: "Name your plan first",
  editWhen: "Edit date and time",
  whenLabel: "When",
  photoLabel: "Add a photo",
  moreLabel: "More",
  add: "Add",
  never: "Never",
  rows: {
    description: { icon: "list", label: "Description" },
    link: { icon: "link", label: "Link" },
    repeat: { icon: "repeat", label: "Repeat" },
    who: { icon: "people", label: "Who can see" },
  },
  shareLocation: "Share my location",
  editPlace: "Edit place",
  people: (count) => `${count} ${count === 1 ? "person" : "people"}`,
  /** "Ben and Clara are busy at 20:00", for the plan sheet. */
  busyAt(names, time) {
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    return `${who} ${names.length > 1 ? "are" : "is"} busy at ${time}`;
  },
};
