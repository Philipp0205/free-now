/** UI copy of the one plan sheet (title, help, dock and shared bits). The input and the card live in invite-card-copy.js. */
export const PLAN_SHEET_COPY = {
  sheetTitle: "Free now",
  planTitle: "New plan",
  planSubtitle: "Type a sentence like this and the fields fill in.",
  addPlan: "Add plan",
  category: "Category",
  auto: "AUTO",
  helpLabel: "How does this work?",
  helpTitle: "How it reads your plan",
  helpLines: [
    "Day: heute / today, morgen / tomorrow, \u00fcbermorgen, weekdays like Freitag or Friday (also \"next friday\"), or a date like 24.12.",
    "Time: 20:00, 20 Uhr, 8pm, um 8, at 7, or an hour right after a day like \"morgen 7\". A bare hour from 1 to 11 means the evening.",
    "Place: whatever follows at, @, in, im, in der or bei, like \"at Luigi's\" or \"in Stuttgart\".",
    "Title: put it in quotes, like \"tacos night\" (also \u201e\u2026\u201c, \u201c\u2026\u201d or 'single'). Other words then go into the description.",
    "Description: start a new line (Enter) and everything after it is the description.",
    "Category: guessed from the title. You can change it on the card.",
    "No time, or a time in the next hour? Friends hear you are free now. A later time or another day makes a plan.",
    "Anything it gets wrong, fix with the pencils on the card.",
  ],
};
