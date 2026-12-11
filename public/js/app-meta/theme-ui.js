import { el } from "../lib.js";
import { render } from "../render.js";
import { THEME_COPY } from "./theme-copy.js";

/** The choices in the order of the segment. The kit (ak-theme.js) saves the choice under fn_theme and applies it. */
const THEME_CHOICES = ["system", "dark", "light"];

/** The choice in use, as the kit has it. */
const chosen = () => window.AppKit.theme.get();

/** The words for the current choice, shown under the Appearance row. */
export function themeSummary() {
  return THEME_COPY.options[chosen()];
}

/** Saves and applies a new choice, then redraws. */
function chooseTheme(choice) {
  if (choice === chosen()) return;
  window.AppKit.theme.set(choice);
  render();
}

function option(choice) {
  const on = chosen() === choice;
  return el("button", {
    id: `theme-${choice}`,
    type: "button",
    class: on ? "on" : "",
    "aria-pressed": on ? "true" : "false",
    text: THEME_COPY.options[choice],
    onclick: () => chooseTheme(choice),
  });
}

/** The Appearance panel: System / Dark / Light on the small segment, with one line of help. */
export function themePanel() {
  return el("div", { class: "panel stack" }, [
    el("h3", { text: THEME_COPY.heading }),
    el("div", { class: "segment theme-seg", role: "group", "aria-label": THEME_COPY.heading }, THEME_CHOICES.map(option)),
    el("p", { class: "help", text: THEME_COPY.help }),
  ]);
}
