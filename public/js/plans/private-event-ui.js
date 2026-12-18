import { el } from "../lib.js";
import { render } from "../render.js";
import { fuzzyFilter } from "./fuzzy.js";
import { PRIVATE_COPY } from "./private-event-copy.js";
import { privateWith, toggleInvite } from "./private-event.js";

/** The typing state of each picker, kept with its draft so a new sheet starts clean. */
const views = new WeakMap();

function viewOf(draft) {
  if (!views.has(draft)) views.set(draft, { query: "", open: false, active: 0 });
  return views.get(draft);
}

/** The friends still to pick that match what is typed, best match first. */
function choices(draft, people, view) {
  return fuzzyFilter(view.query, people.filter((person) => !draft.picked.has(person.id)), (person) => person.name);
}

/** One picked friend: a chip with a remove button. The mouse down is cancelled so the list under it does not close and shift the chip. */
function pickedChip(person, onRemove) {
  return el("span", { class: "invite-pick" }, [
    el("span", { class: "invite-pick-name", text: person.name }),
    el("button", { class: "invite-pick-x", type: "button", "aria-label": PRIVATE_COPY.remove(person.name), onmousedown: (event) => event.preventDefault(), onclick: onRemove }, [el("span", { "aria-hidden": "true", text: "×" })]),
  ]);
}

/** One row of the listbox. The mouse down is cancelled so the input keeps focus. */
function optionRow(person, active, onPick) {
  return el("div", {
    id: `invite-opt-${person.id}`,
    class: active ? "invite-option active" : "invite-option",
    role: "option",
    "aria-selected": active ? "true" : "false",
    text: person.name,
    onmousedown: (event) => event.preventDefault(),
    onclick: onPick,
  });
}

/**
 * The "Who is it for" combobox: picked friends as chips, a search box, and a listbox of the rest.
 * Writes the picks to draft.picked. Nothing picked means everyone. No friends to pick means no row.
 */
export function inviteField(draft, people, inline = false) {
  if (!people.length) return null;
  const view = viewOf(draft);
  const input = el("input", {
    id: "invite-query",
    class: inline ? "prow-input" : "sheet-control",
    type: "text",
    role: "combobox",
    autocomplete: "off",
    autocapitalize: "off",
    spellcheck: "false",
    "aria-label": PRIVATE_COPY.label,
    "aria-autocomplete": "list",
    "aria-controls": "invite-list",
    placeholder: PRIVATE_COPY.search,
  });
  input.value = view.query;
  const list = el("div", { id: "invite-list", class: "invite-list", role: "listbox", "aria-label": PRIVATE_COPY.label });
  const pick = (person) => {
    toggleInvite(draft, person.id);
    Object.assign(view, { query: "", active: 0, open: true });
    render();
    if (inline) queueMicrotask(() => document.getElementById("invite-query")?.focus());
  };
  const paint = () => {
    const found = choices(draft, people, view);
    view.active = Math.min(view.active, Math.max(found.length - 1, 0));
    input.setAttribute("aria-expanded", view.open ? "true" : "false");
    const current = view.open ? found[view.active] : null;
    if (current) input.setAttribute("aria-activedescendant", `invite-opt-${current.id}`);
    else input.removeAttribute("aria-activedescendant");
    list.hidden = !view.open;
    list.replaceChildren(...(found.length
      ? found.map((person, index) => optionRow(person, index === view.active, () => pick(person)))
      : [el("div", { class: "invite-empty", role: "option", "aria-disabled": "true", "aria-selected": "false", text: view.query ? PRIVATE_COPY.noMatch : PRIVATE_COPY.allPicked })]));
  };
  const show = () => {
    view.open = true;
    paint();
    requestAnimationFrame(() => list.scrollIntoView({ block: "nearest" }));
  };
  input.addEventListener("input", () => { view.query = input.value; view.active = 0; show(); });
  input.addEventListener("focus", show);
  input.addEventListener("click", show);
  input.addEventListener("blur", () => { view.open = false; paint(); });
  input.addEventListener("keydown", (event) => onInviteKey(event, { draft, view, input, paint, show, found: () => choices(draft, people, view), pick }));
  paint();
  const picked = people.filter((person) => draft.picked.has(person.id));
  const everyone = draft.picked.size === 0;
  const chips = picked.map((person) => pickedChip(person, () => { toggleInvite(draft, person.id); render(); }));
  if (inline) return [el("div", { class: "invite-picks" }, chips), input, list];
  return el("div", { class: "sheet-group invite-field" }, [
    el("label", { class: "sheet-label", for: "invite-query", text: PRIVATE_COPY.label }),
    el("div", { class: "invite-picks" }, [
      ...chips,
    ]),
    input,
    list,
    el("p", { class: "help", text: everyone ? PRIVATE_COPY.helpEveryone : PRIVATE_COPY.help }),
  ]);
}

/** Arrow keys move, Enter picks, Escape closes, Backspace on an empty box removes the last chip. */
function onInviteKey(event, { draft, view, input, paint, show, found, pick }) {
  const items = found();
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!view.open) return show();
    view.active = Math.max(0, Math.min(items.length - 1, view.active + (event.key === "ArrowDown" ? 1 : -1)));
    paint();
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (view.open && items[view.active]) pick(items[view.active]);
  } else if (event.key === "Escape" && view.open) {
    event.preventDefault();
    event.stopPropagation();
    view.open = false;
    paint();
  } else if (event.key === "Backspace" && !input.value && draft.picked.size) {
    toggleInvite(draft, [...draft.picked].pop());
    render();
  }
}

const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

/** The pill with a lock and the word "Private". The lock is decorative. */
export function privateBadge(className = "private-badge") {
  const badge = el("span", { class: className }, [el("span", { text: PRIVATE_COPY.marker })]);
  badge.insertAdjacentHTML("afterbegin", LOCK);
  return badge;
}

/** The "Private" badge with a grey "with Bea" line under it, on a card or sheet, or null for a public event. */
export function privateMarker(item, className = "private-line") {
  if (!item?.private) return null;
  const names = privateWith(item);
  return el("div", { class: className }, [privateBadge(), names ? el("p", { class: "private-with", text: names }) : null]);
}
