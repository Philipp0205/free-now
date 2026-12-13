import { el, run } from "../lib.js";
import { state } from "../state.js";
import { api } from "../session.js";
import { closeSheet, openSheet } from "../sheets.js";
import { youAreAdmin } from "../members.js";
import { CATEGORIES, mascotOfCircle, mascotsIn } from "../home/mascots.js";
import { MASCOT_COPY } from "./mascot-copy.js";
import { stillTaco } from "../home/taco-gear-still.js";
import { tacoLevel } from "../home/taco-joy.js";

const icon = (mascot, size) => el("img", { class: "mascot-img", src: mascot.art, alt: "", width: String(size), height: String(size) });

/** A mascot's still art at the circle's current stage, so its stage face shows in the picker. */
function stillIcon(mascot, size) {
  const holder = el("span", { class: "mascot-still" });
  holder.innerHTML = stillTaco(tacoLevel(state.me?.circle?.heat), size, mascot.id);
  return holder;
}

/** The "Mascot" row of the circle settings: it shows the current mascot, and opens the picker for admins only. */
export function mascotRow() {
  const mascot = mascotOfCircle(state.me?.circle);
  const admin = youAreAdmin();
  const row = el("button", {
    class: "mascot-row",
    id: "mascot-row",
    type: "button",
    disabled: !admin,
    "aria-label": MASCOT_COPY.rowLabel(mascot.label),
    onclick: () => openSheet("mascot"),
  }, [
    icon(mascot, 32),
    el("span", { class: "mascot-row-text" }, [el("strong", { text: MASCOT_COPY.row }), el("span", { text: mascot.label })]),
  ]);
  return el("div", { class: "stack" }, [row, admin ? null : el("p", { class: "help", text: MASCOT_COPY.adminsOnly })]);
}

/** Saves the picked mascot for the circle and closes the sheet. The server checks that the viewer is an admin. */
async function pick(id) {
  await run(async () => {
    const data = await api("/api/circles/mascot", { method: "PUT", body: { mascot: id } });
    state.me = { ...state.me, circle: data.circle };
    state.sheet = null;
  });
}

function choice(mascot, current) {
  const on = mascot.id === current.id;
  return el("button", {
    class: `mascot-choice${on ? " on" : ""}`,
    type: "button",
    "data-mascot": mascot.id,
    "aria-pressed": on ? "true" : "false",
    "aria-label": mascot.label,
    onclick: () => { void pick(mascot.id); },
  }, [stillIcon(mascot, 48), el("span", { text: mascot.label })]);
}

/** The picker sheet: every mascot in its group (Friends, Sports, Interests, Food), the current one marked. */
export function mascotSheet() {
  const current = mascotOfCircle(state.me?.circle);
  const groups = CATEGORIES.map((category) => el("section", { class: "mascot-group" }, [
    el("h3", { text: MASCOT_COPY.groups[category] }),
    el("div", { class: "mascot-grid" }, mascotsIn(category).map((mascot) => choice(mascot, current))),
  ]));
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("div", { class: "sheet mascot-sheet", role: "dialog", "aria-label": MASCOT_COPY.sheetTitle }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: MASCOT_COPY.sheetTitle }),
        el("p", { class: "help", text: MASCOT_COPY.sheetIntro }),
      ]),
      el("div", { class: "sheet-scroll" }, groups),
      el("div", { class: "sheet-dock" }, [el("button", { class: "btn", type: "button", text: MASCOT_COPY.done, onclick: closeSheet })]),
    ]),
  ]);
}
