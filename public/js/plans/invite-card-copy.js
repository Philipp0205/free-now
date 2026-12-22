/** UI copy of the New plan sheet: the text field and the one list of plan rows under it. */
export const INVITE_CARD_COPY = {
  inputLabel: "Describe your plan",
  placeholder: "Tacos every Wednesday 19:00 at Amanda's. I will make the invite. https://tacos.example/invite invite everyone",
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
    title: { label: "Title", hint: "Tacos" },
    when: { label: "When", hint: "Wednesday 19:00" },
    repeat: { label: "Repeat", hint: "Every Wednesday" },
    place: { label: "Place", hint: "Amanda's" },
    description: { label: "Details", hint: "I will make the invite." },
    link: { label: "Link", hint: "https://tacos.example/invite" },
    who: { label: "Who", hint: "Everyone" },
  },
  shareLocation: "Share my location",
  /** "Ben and Clara are busy at 20:00", for the plan sheet. */
  busyAt(names, time) {
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    return `${who} ${names.length > 1 ? "are" : "is"} busy at ${time}`;
  },
};
