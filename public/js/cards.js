import { compactTone, planGradientClass } from "./card-grad.js";
import { state } from "./state.js";
import { render } from "./render.js";
import { chatRow } from "./chat.js";
import { ENDED_COPY } from "./chat/ended-copy.js";
import { youAreAdmin } from "./members.js";
import { canShareCircles, endManaged, mapsUrl, openAdminEdit, openArrivalPicker, openEventDetail, openPeopleSheet, openShareCircles } from "./event-sheets.js";
import { clock, appTz, el, icon, remaining, run } from "./lib.js";
import { arrivalDefault, arriveClock, avatarStack, replySummary, sendReply } from "./replies.js";
import { guestAvatar } from "./avatars.js";
import { compactTitle, compactWhen, compactWho } from "./compact-home.js";
import { addPlanToCalendar, cardActions, planOpen, remindCooling, remindFriends, shareMenuItem } from "./plan-share.js";
import { calendarSavedState, readSaved } from "./calendar-saved.js";
import { CALENDAR_ADD, CALENDAR_UPDATE } from "./calendar-copy.js";
import { placeLine, removedNote } from "./map-card.js";
import { eventIsNow } from "./map-pin.js";
import { eventRange } from "./plans/event-end.js";
import { MAYBE_COPY } from "./plans/maybe-copy.js";
import { privateBadge } from "./plans/private-event-ui.js";
import { api, refresh } from "./session.js";
import { HOST_TRANSFER_COPY } from "./plans/host-transfer-copy.js";
import { categoryChip } from "./plans/category-ui.js";
import { repeatMarker } from "./plans/repeat-ui.js";
import { eventPhoto, photoThumb } from "./plans/event-photo-ui.js";
import { momentChip } from "./plans/moment-ui.js";
import { muteRow } from "./plans/mute-event.js";
import { canProposeDate } from "./plans/propose-date.js";
import { openProposeDate } from "./plans/propose-date-ui.js";
import { PROPOSE_COPY } from "./plans/propose-date-copy.js";

/** Card menu opened by the latest ⋯ tap; the render that draws it pops it in once. */
let menuJustOpened = null;
const pendingMaybe = new Set();

/** The kit's pop for a menu that was just opened by a ⋯ tap. render() calls it once the menu is placed. */
export function playMenuPop() {
  const key = menuJustOpened;
  menuJustOpened = null;
  if (!key || state.cardMenu !== key) return;
  const menu = document.querySelector(`.card-more[data-menu="${CSS.escape(key)}"]`)?.parentElement?.querySelector(".card-menu");
  if (menu) window.AppKit?.pop?.in?.(menu);
}

/** The open menu before a render, with where it sat, so the render can pop it out instead of dropping it. */
export function captureOpenMenu() {
  const menu = document.querySelector(".card-menu:not(.ak-pop-out)");
  const key = menu?.parentElement?.querySelector(".card-more")?.dataset.menu;
  return menu && key ? { menu, key } : null;
}

/**
 * After a render that closed a card menu, puts the old menu back for the kit's pop-out, then removes it.
 * The state is already closed: the ghost is inert and hidden from assistive tech, and its card keeps
 * .menu-open (overflow visible) until the pop ends. A card that is gone, or a menu that is open again, is skipped.
 * render() rebuilds the page, so a ghost never outlives the next render.
 */
export function ghostClosedMenu(captured) {
  const pop = window.AppKit?.pop;
  if (!captured || !pop?.out) return;
  const { menu, key } = captured;
  if (state.cardMenu === key || document.querySelector(".card-menu")) return;
  const host = document.querySelector(`.card-more[data-menu="${CSS.escape(key)}"]`)?.parentElement;
  if (!host) return;
  const card = host.closest(".card, .map-card");
  menu.setAttribute("aria-hidden", "true");
  menu.setAttribute("inert", "");
  card?.classList.add("menu-open");
  host.append(menu);
  const done = () => {
    menu.remove();
    card?.classList.remove("menu-open");
  };
  const out = pop.out(menu);
  if (out?.then) out.then(done, done);
  else setTimeout(done, 160);
}

/** A social's when text: its range when it has an end, else "from 19:00" or the time left. */
function socialWhen(social) {
  const range = eventRange("social", social, Date.now(), appTz());
  if (range) return range;
  return social.startsAt && social.startsAt > Date.now() ? `from ${clock(social.startsAt)}` : remaining(social.expiresAt);
}

/** A plan's time: its range when it has an end, else its start time. */
function planTime(plan) {
  return eventRange("plan", plan, Date.now(), appTz()) || plan.time || "";
}

/** A small "Ended" tag for a recently ended card. */
function endedLabel() {
  return el("span", { class: "ended-label", text: ENDED_COPY.label });
}

/** The when text of a recently ended social: its time range, else when it ran out. Never "0m left". */
function socialEndedWhen(social) {
  return eventRange("social", social, Date.now(), appTz()) || clock(social.expiresAt);
}

/** Keeps the faces and menu on a separate row above the card title. */
function cardHeader(kind, item, ended) {
  return el("div", { class: "card-header" }, [
    el("button", {
      type: "button",
      "aria-label": "Show people",
      style: "border:0;padding:0;background:transparent;cursor:pointer",
      onclick: (event) => {
        event.stopPropagation();
        openPeopleSheet(kind, item, ended);
      },
    }, [avatarStack(item)]),
    ended ? null : cardOverflow(kind, item),
  ]);
}

/** Displays the card's date, host and optional markers together. */
function cardMeta(text, item, plan = false) {
  return el("div", { class: "card-meta" }, [
    el("p", { text }),
    plan ? categoryChip(item) : null,
    item.private ? privateBadge("private-badge private-line") : null,
    plan ? repeatMarker(item) : null,
  ]);
}

/** A social card. `ended`: it ended in the last 48h, so it is muted, has no replies or menu, and keeps its chat. */
export function socialCard(social, { ended = false } = {}) {
  const mine = social.creator.id === state.me.user.id;
  const upcoming = !ended && social.startsAt && social.startsAt > Date.now();
  const happening = !ended && eventIsNow("social", social, Date.now(), appTz());
  const menuOpen = state.cardMenu === `social:${social.id}`;
  const open = () => openEventDetail("social", social, ended ? "ended" : undefined);
  return el("article", {
    class: [
      state.focusSocial === social.id ? "card card-now focused" : upcoming ? "card card-now later" : "card card-now",
      happening ? "happening-now" : "",
      ended ? "card-ended" : "",
      menuOpen ? "menu-open" : "",
    ].filter(Boolean).join(" "),
    "data-social": social.id,
    "data-happening-now": happening ? "1" : null,
  }, [
    el("div", { class: "card-bg", onclick: open }),
    el("div", { class: "card-copy" }, [
      el("div", {
        class: "card-body",
        role: "button",
        tabindex: "0",
        "aria-label": "Open details",
        onclick: open,
      }, [
        cardHeader("social", social, ended),
        ended ? endedLabel() : null,
        removedNote(social),
        el("h3", { text: social.note || (upcoming ? "Free later" : "Free now") }),
        cardMeta(`${ended ? socialEndedWhen(social) : socialWhen(social)} · ${social.creator.name}`, social),
        placeLine(social.location, social.place, { kind: "social", id: social.id }),
      ]),
      eventPhoto("social", social),
      chatRow("social", social),
      ended ? null : cardActions("social", social, { locked: mine, share: false }),
    ]),
  ]);
}

/** A plan card. `ended` works like it does for socialCard. */
export function planCard(plan, { ended = false } = {}) {
  const mine = plan.creator.id === state.me.user.id;
  const menuOpen = state.cardMenu === `plan:${plan.id}`;
  const happening = !ended && eventIsNow("plan", plan, Date.now(), appTz());
  const open = () => openEventDetail("plan", plan, ended ? "ended" : undefined);
  return el("article", {
    class: [
      state.focusPlan === plan.id ? "card card-plan focused" : "card card-plan",
      `card-grad ${planGradientClass(plan)}`,
      happening ? "happening-now" : "",
      ended ? "card-ended" : "",
      menuOpen ? "menu-open" : "",
    ].filter(Boolean).join(" "),
    "data-plan": plan.id,
    "data-happening-now": happening ? "1" : null,
  }, [
    el("div", { class: "card-bg", onclick: open }),
    el("div", { class: "card-copy" }, [
      el("div", {
        class: "card-body",
        role: "button",
        tabindex: "0",
        "aria-label": "Open details",
        onclick: open,
      }, [
        cardHeader("plan", plan, ended),
        ended ? endedLabel() : null,
        removedNote(plan),
        el("h3", { text: plan.note }),
        cardMeta(`${plan.whenLabel}${planTime(plan) ? ` · ${planTime(plan)}` : ""} · ${plan.creator.name}`, plan, true),
        momentChip(plan),
        planDescription(plan, { details: true, ended }),
        placeLine(plan.location, plan.place, { kind: "plan", id: plan.id }),
      ]),
      eventPhoto("plan", plan),
      chatRow("plan", plan),
      ended ? null : cardActions("plan", plan, { locked: mine, share: false }),
    ]),
  ]);
}

/**
 * One line for the compact Now list: the event name, a few faces with "+N", and the date.
 * The whole line is one button that opens the details with the reply and chat actions, since
 * a row has no In button of its own. Only the name and the date
 * take the ellipsis, so a long name never pushes the row wider than the screen.
 */
export function compactRow(kind, item, { ended = false } = {}) {
  const now = Date.now();
  const title = compactTitle(kind, item, now);
  const base = compactWhen(kind, item, now, appTz());
  const when = !ended ? base : ENDED_COPY.compactWhen(kind === "social" && base === "Now" ? socialEndedWhen(item) : base);
  const who = compactWho(item.creator, item.joined);
  const focused = kind === "plan" ? state.focusPlan === item.id : state.focusSocial === item.id;
  const happening = !ended && eventIsNow(kind, item, now, appTz());
  return el("button", {
    class: ["compact-row", compactTone(kind, item.id, item.cardColor), focused ? "focused" : "", happening ? "happening-now" : "", ended ? "compact-ended" : ""].filter(Boolean).join(" "),
    type: "button",
    [`data-${kind}`]: item.id,
    "data-happening-now": happening ? "1" : null,
    onclick: () => openEventDetail(kind, item, ended ? "ended" : "compact"),
  }, [
    el("strong", { class: "compact-title", text: title }),
    photoThumb(kind, item),
    item.private ? privateBadge("private-badge compact-private") : null,
    kind === "plan" ? momentChip(item) : null,
    el("span", { class: "compact-who" }, [
      el("span", { class: "compact-faces" }, [
        ...who.shown.map((person) => guestAvatar(person, 22)),
        who.more ? el("span", { class: "compact-more", "aria-hidden": "true", text: `+${who.more}` }) : null,
      ]),
      el("span", { class: "visually-hidden", text: who.text }),
      who.maybe ? el("span", { class: "compact-maybe", "aria-hidden": "true", text: MAYBE_COPY.count(who.maybe) }) : null,
    ]),
    el("span", { class: "compact-when", text: when }),
  ]);
}

export function planDescription(plan, { details = false, ended = false } = {}) {
  const text = (plan?.description || "").trim();
  if (!text) return null;
  const open = state.openDescriptions.has(plan.id);
  const toggle = (event) => {
    event.stopPropagation();
    if (event.target.closest("a")) return;
    if (details) {
      const node = event.currentTarget;
      if (node.scrollHeight > node.clientHeight + 1) openEventDetail("plan", plan, ended ? "ended" : undefined);
      return;
    }
    const next = !state.openDescriptions.has(plan.id);
    if (next) state.openDescriptions.add(plan.id);
    else state.openDescriptions.delete(plan.id);
    document.querySelectorAll(`.plan-desc[data-plan="${plan.id}"]`).forEach((node) => {
      node.classList.toggle("open", next);
      node.setAttribute("aria-expanded", String(next));
    });
  };
  return el("p", {
    class: open && !details ? "plan-desc open" : "plan-desc",
    "data-plan": plan.id,
    role: "button",
    tabindex: "0",
    "aria-expanded": details ? null : String(open),
    onclick: toggle,
    onkeydown: (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle(event);
    },
  }, linkify(text));
}

/** Plain text with http(s) links made tappable. Built as nodes, so nothing is parsed as HTML. */
export function linkify(text) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const url = match[0].replace(/[.,!?;:)\]]+$/, "");
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(el("a", { href: url, target: "_blank", rel: "noopener noreferrer", text: url }));
    last = match.index + url.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function canManageEvent(item) {
  return Boolean(item?.creator) && (item.creator.id === state.me.user.id || adminOver(item));
}

/** Opens a small host-picker sheet for people who are joining this event. */
export function openHostTransfer(kind, item) {
  const people = (item.joined || []).filter((person) => (
    person.id !== state.me.user.id &&
    ["coming", "join", "in"].includes(person.reply)
  ));
  state.confirm = {
    title: HOST_TRANSFER_COPY.transfer,
    body: "Choose who becomes host:",
    extra: el("div", { class: "list" }, people.map((person) => el("button", {
      id: `host-transfer-${kind}-${person.id}`,
      class: "action",
      type: "button",
      text: person.name,
      onclick: () => {
        state.confirm = null;
        void run(async () => {
          await api(`/api/${kind}s/${item.id}/host`, { method: "POST", body: { userId: person.id } });
          await refresh({ initial: true });
          render();
        });
      },
    }))),
  };
  render();
}

/** Requests or cancels a request for this member to become host. */
export async function toggleHostRequest(kind, item) {
  await run(async () => {
    await api(`/api/${kind}s/${item.id}/host-request`, {
      method: item.hostRequestPending ? "DELETE" : "POST",
      body: {},
    });
    await refresh({ initial: true });
  });
}

/** Admins manage events of their own circle. A shared plan belongs to its home circle (circles[0]). */
export function adminOver(item) {
  const home = item?.circles?.[0]?.id;
  return youAreAdmin() && (!home || home === state.me?.circle?.id);
}

function cardMenuKey(kind, item) {
  return `${kind}:${item.id}`;
}

export function placeOpenCardMenus() {
  const gap = 8;
  const tabbar = document.querySelector(".tabbar");
  const tabTop = tabbar ? tabbar.getBoundingClientRect().top : window.innerHeight;
  const floor = Math.min(window.innerHeight, tabTop > 0 ? tabTop : window.innerHeight) - gap;
  // The sticky top bar covers the top of the viewport like the tabbar covers the bottom.
  const ceiling = Math.max(0, document.querySelector(".ak-navbar")?.getBoundingClientRect().bottom || 0);
  document.querySelectorAll(".card-menu").forEach((menu) => {
    const more = menu.parentElement?.querySelector(".card-more");
    if (!more) return;
    menu.classList.remove("drop-up");
    menu.style.maxHeight = "";
    menu.style.right = "";
    const btn = more.getBoundingClientRect();
    const natural = menu.scrollHeight;
    const below = floor - btn.bottom - 4;
    const above = btn.top - 4 - ceiling - gap;
    let room = below;
    if (natural > below && above > below) {
      menu.classList.add("drop-up");
      room = above;
    }
    if (natural > room) menu.style.maxHeight = `${Math.max(88, Math.floor(room))}px`;
    // The open animation scales from the right edge, so measure the left from there at full width.
    const left = menu.getBoundingClientRect().right - menu.offsetWidth;
    if (left < gap) menu.style.right = `${Math.floor(left - gap)}px`;
  });
}

export function cardOverflow(kind, item, { onMap = false } = {}) {
  if (!item?.id) return null;
  const key = cardMenuKey(kind, item);
  const open = state.cardMenu === key;
  const hostish = canManageEvent(item);
  const mine = item.joined?.find((person) => person.id === state.me.user.id);
  const maybe = mine?.reply === "maybe";
  const isHost = item.creator?.id === state.me.user.id;
  const chosen = arriveClock(mine);
  const preset = arrivalDefault(kind, item);
  const label = item.note || (kind === "plan" ? "plan" : "free post");
  const items = [];
  if (kind === "plan") {
    // The map card keeps its own Share button.
    const share = onMap ? null : shareMenuItem(kind, item);
    if (share) items.push(share);
    if (canShareCircles(item)) {
      items.push({
        text: "Share with other circles",
        action: () => { state.cardMenu = null; openShareCircles(item); },
      });
    }
    if (!item.removedBy && planOpen(item)) {
      items.push({
        text: "Remind friends",
        muted: remindCooling(item),
        action: () => { state.cardMenu = null; void remindFriends(item); },
      });
      items.push({
        text: calendarSavedState(item, readSaved()) === "stale" ? CALENDAR_UPDATE : CALENDAR_ADD,
        action: () => { state.cardMenu = null; void addPlanToCalendar(item); },
      });
    }
  }
  if (!isHost && !item.removedBy) {
    items.push({
      text: chosen ? `Arriving ${chosen}` : "Pick arrival time",
      action: () => {
        state.cardMenu = null;
        openArrivalPicker(kind, item, chosen || preset);
      },
    });
    if (mine && ["coming", "join", "in"].includes(mine.reply)) {
      items.push({
        text: item.hostRequestPending ? HOST_TRANSFER_COPY.cancelRequest : HOST_TRANSFER_COPY.request,
        action: () => { state.cardMenu = null; void toggleHostRequest(kind, item); },
      });
    }
    items.push({
      text: "Maybe",
      action: () => {
        state.cardMenu = null;
        pendingMaybe.add(key);
        render();
        void sendReply(kind, item, "maybe").finally(() => {
          pendingMaybe.delete(key);
          render();
        });
      },
      on: maybe,
    });
  }
  if (kind === "plan" && canProposeDate(item)) {
    items.push({ text: PROPOSE_COPY.menu, action: () => openProposeDate(item) });
  }
  if (!item.removedBy && (kind === "social" || planOpen(item))) items.push(muteRow(kind, item));
  /* Map card already has a quiet Open in Maps link; keep the menu item on plan cards only. */
  if (!onMap && kind === "plan" && item.location) {
    items.push({
      text: "Open in Maps",
      action: () => {
        state.cardMenu = null;
        const url = mapsUrl(item.location.lat, item.location.lng, item.place || item.note);
        if (url) window.open(url, "_blank", "noopener");
      },
    });
  }
  if (hostish) {
    items.push({
      text: "Edit",
      action: () => { state.cardMenu = null; openAdminEdit(kind, item); },
    });
    if (isHost) {
      items.push({
        text: HOST_TRANSFER_COPY.transfer,
        action: () => { state.cardMenu = null; openHostTransfer(kind, item); },
      });
    }
    items.push({
      text: kind === "plan" ? "End plan" : "End",
      danger: true,
      action: () => { state.cardMenu = null; endManaged(kind, item); },
    });
  }
  return el("div", { class: "card-overflow" }, [
    el("button", {
      class: "card-more",
      type: "button",
      "data-menu": key,
      "aria-label": `More for ${label}`,
      "aria-expanded": String(open),
      "aria-haspopup": "menu",
      disabled: pendingMaybe.has(key),
      onclick: (event) => {
        event.stopPropagation();
        state.cardMenu = open ? null : key;
        menuJustOpened = state.cardMenu;
        render();
      },
    }, [icon("more")]),
    open ? el("div", {
      class: "card-menu",
      role: "menu",
      onclick: (event) => event.stopPropagation(),
    }, items.map((row) => el("button", {
      type: "button",
      role: "menuitem",
      class: [row.danger ? "danger" : "", row.on ? "on" : "", row.muted ? "muted" : ""].filter(Boolean).join(" "),
      // Still tappable while muted, so a tap can say when it works again.
      "aria-disabled": row.muted ? "true" : null,
      text: row.text,
      onclick: (event) => {
        event.stopPropagation();
        row.action(event);
      },
    }))) : null,
  ]);
}
