import { el } from "../lib.js";
import { CATEGORY_COPY } from "./category-copy.js";
import { categoryOptions, matchCategories } from "./category-match.js";

/** The small emoji chip with the category name on a plan card or sheet. "other" or none gives null. */
export function categoryChip(plan, className = "category-chip") {
  const entry = CATEGORY_COPY.names[plan?.category];
  if (!entry) return null;
  return el("span", {
    class: className,
    role: "img",
    "data-category": plan.category,
    "aria-label": CATEGORY_COPY.chipLabel(entry.name),
    text: `${entry.emoji} ${entry.name}`,
  });
}

/** "🎤 concert", or just "Auto" for a choice without an emoji. */
function optionText(option) {
  return option.emoji ? `${option.emoji} ${option.name}` : option.name;
}

/** One row of the category listbox. The mouse down is cancelled so the search input keeps focus. */
function categoryRow(id, option, active, selected, onPick) {
  return el("div", {
    id: `${id}-opt-${option.value}`,
    class: active ? "category-option active" : "category-option",
    role: "option",
    "data-value": option.value,
    "aria-selected": selected ? "true" : "false",
    text: optionText(option),
    onmousedown: (event) => event.preventDefault(),
    onclick: onPick,
  });
}

/** Arrow keys move the active row, Enter picks it, Escape closes the list but not the sheet. */
function onCategoryKey(event, ctl) {
  const found = ctl.found();
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    ctl.active = Math.max(0, Math.min(found.length - 1, ctl.active + (event.key === "ArrowDown" ? 1 : -1)));
    ctl.paint();
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (found[ctl.active]) ctl.pick(found[ctl.active]);
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    ctl.close(true);
  }
}

/** Open state, typed query and active row per draft and field, so a re-render of the sheet keeps an open list open. */
const views = new WeakMap();

function viewOf(draft, id) {
  if (!views.has(draft)) views.set(draft, new Map());
  const byId = views.get(draft);
  if (!byId.has(id)) byId.set(id, { open: false, query: "", active: 0 });
  return byId.get(id);
}

/** Puts the saved open state back on screen after a re-render, with the typed query and focus in the search box. */
function restoreOpen(input, state) {
  if (!state.open) return;
  input.value = state.query;
  input.focus({ preventScroll: true });
}

/**
 * The "Category" picker for the plan form: a button with the current choice that opens a search box and a listbox.
 * draft.category is "auto" (or unset) or a category. The id stays on the button.
 */
export function categoryField(draft, id) {
  const state = viewOf(draft, id);
  const button = el("button", {
    id,
    class: "sheet-control category-button",
    type: "button",
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    "aria-controls": `${id}-panel`,
    "aria-labelledby": `${id}-label ${id}`,
  });
  const input = el("input", {
    id: `${id}-search`,
    class: "sheet-control",
    type: "text",
    role: "combobox",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
    "aria-label": CATEGORY_COPY.label,
    "aria-autocomplete": "list",
    "aria-controls": `${id}-list`,
    "aria-expanded": "false",
    placeholder: CATEGORY_COPY.search,
  });
  const list = el("div", { id: `${id}-list`, class: "category-list", role: "listbox", "aria-label": CATEGORY_COPY.label });
  const panel = el("div", { id: `${id}-panel`, class: "category-panel" }, [input, list]);
  const found = () => matchCategories(state.query);
  const paint = () => {
    const current = draft.category || "auto";
    const rows = found();
    state.active = Math.min(state.active, Math.max(rows.length - 1, 0));
    button.textContent = optionText(categoryOptions().find((o) => o.value === current) ?? categoryOptions()[0]);
    button.setAttribute("aria-expanded", String(state.open));
    input.setAttribute("aria-expanded", String(state.open));
    // Closed, the panel is out of the page, so its hidden search box is not a zero-height field.
    if (state.open && !panel.isConnected) button.after(panel);
    if (!state.open && panel.isConnected) panel.remove();
    const active = state.open ? rows[state.active] : null;
    if (active) input.setAttribute("aria-activedescendant", `${id}-opt-${active.value}`);
    else input.removeAttribute("aria-activedescendant");
    list.replaceChildren(...(rows.length
      ? rows.map((option, index) => categoryRow(id, option, index === state.active, option.value === current, () => ctl.pick(option)))
      : [el("div", { class: "category-empty", role: "option", "aria-disabled": "true", "aria-selected": "false", text: CATEGORY_COPY.noMatch })]));
    list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  };
  const ctl = {
    found,
    paint,
    get active() { return state.active; },
    set active(value) { state.active = value; },
    open() {
      Object.assign(state, { open: true, query: "", active: 0 });
      input.value = "";
      paint();
      input.focus({ preventScroll: true });
      requestAnimationFrame(() => panel.scrollIntoView({ block: "nearest" }));
    },
    close(refocus) {
      state.open = false;
      paint();
      if (refocus) button.focus();
    },
    pick(option) {
      draft.category = option.value;
      ctl.close(true);
    },
  };
  button.addEventListener("mousedown", (event) => { if (state.open) event.preventDefault(); });
  button.addEventListener("click", () => (state.open ? ctl.close(false) : ctl.open()));
  input.addEventListener("input", () => { state.query = input.value; state.active = 0; paint(); });
  // A re-render removes this input and blurs it; only a real blur (tap outside) closes the list.
  input.addEventListener("blur", () => { if (state.open && input.isConnected) ctl.close(false); });
  input.addEventListener("keydown", (event) => onCategoryKey(event, ctl));
  paint();
  restoreOpen(input, state);
  return el("div", { class: "sheet-group category-field" }, [
    el("span", { id: `${id}-label`, class: "sheet-label", text: CATEGORY_COPY.label }),
    button,
    state.open ? panel : null,
  ]);
}

/** The category to send: null for Auto, so the server classifies from the text. */
export function categoryBody(draft) {
  return !draft.category || draft.category === "auto" ? null : draft.category;
}
