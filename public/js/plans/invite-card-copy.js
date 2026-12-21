/** UI copy of the New plan sheet: the text field and the one list of plan rows under it. */
export const INVITE_CARD_COPY = {
  inputLabel: "Describe your plan",
  placeholder: "Amanda's inviting everyone for free tacos",
  cardLabel: "Your plan",
  titleLabel: "Plan title",
  pickDay: "Pick a day",
  now: "Now",
  nameFirst: "Name your plan first",
  notInCircle: "(not in your circle)",
  photoLabel: "Add a photo",
  photoChip: "Photo",
  /** Each row: its label, and the muted hint that shows while it is empty and tells what to type in the text field. */
  rows: {
    title: { label: "Title", hint: "start with a name, e.g. 'Tacos'" },
    when: { label: "When", hint: "add a time, e.g. 'tomorrow 7pm'" },
    repeat: { label: "Repeat", hint: "add 'every tuesday'" },
    place: { label: "Place", hint: "add a place, e.g. 'at luigi's'" },
    description: { label: "Details", hint: "add details after a full stop" },
    link: { label: "Link", hint: "paste a link, e.g. https://..." },
    who: { label: "Who", hint: "everyone, or add 'with max, tim'" },
  },
  shareLocation: "Share my location",
  /** "Ben and Clara are busy at 20:00", for the plan sheet. */
  busyAt(names, time) {
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    return `${who} ${names.length > 1 ? "are" : "is"} busy at ${time}`;
  },
};
