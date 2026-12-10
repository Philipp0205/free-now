import { state } from "./state.js";
import { api } from "./session.js";
import { render } from "./render.js";
import { screenHeader } from "./circles.js";
import { compactRow, planCard, socialCard } from "./cards.js";
import { writeCompactHome } from "./compact-home.js";
import { filterHomeEvents } from "./plans/home-filter.js";
import { HOME_FILTER_COPY } from "./plans/home-filter-copy.js";
import { ensureHomePast, homeFilterChips } from "./plans/home-filter-ui.js";
import { awayLine } from "./members.js";
import { homeChatBanner } from "./alerts.js";
import { chatChip } from "./chat.js";
import { clock, el, icon, isLiveSocial, mySocial, run, skeletonList } from "./lib.js";
import { openSheet } from "./sheets.js";
import { navigate } from "./native.js";
import { tacoShell } from "./home/taco-shell.js";
import { pushReminderBanner } from "./notifications/push-reminder-ui.js";
import { momentBlock } from "./plans/moment-ui.js";
import { pollCards } from "./plans/availability-poll-ui.js";
import { wrappedHomeCard } from "./wrapped/wrapped-ui.js";

export function home() {
  const mine = mySocial();
  const parts = [homeChatBanner(), pushReminderBanner(), screenHeader("Now"), wrappedHomeCard()];
  parts.push(
    el("div", { class: "now-row" }, [
      tacoShell(
        el("button", {
          class: mine && isLiveSocial(mine) ? "orb live" : "orb",
          type: "button",
          "aria-label": "Let friends know you're free now",
          "aria-pressed": mine ? "true" : "false",
          onclick: () => openSheet("free"),
        }),
      ),
      mine
        ? el("p", { class: "hint" }, [
            el("strong", { text: mine.startsAt && mine.startsAt > Date.now() ? `Free from ${clock(mine.startsAt)}` : "You're free now" }),
            document.createTextNode(mine.note || "Friends have been told"),
          ])
        : el("p", { class: "hint" }, [
            document.createTextNode("Tap to let friends"),
            el("br"),
            document.createTextNode("know you're free now"),
          ]),
    ]),
  );
  const away = awayLine();
  if (away) parts.push(away);
  if (state.homeFilter === "all") parts.push(pollCards());
  parts.push(eventsSection(homeEvents(), endedEvents()));
  parts.push(el("div", { class: "past-entry" }, [
    el("button", { class: "text-btn", type: "button", text: "Past events", onclick: () => { void openPast(); } }),
  ]));
  return el("div", {}, parts);
}

/** Upcoming events as [kind, item]: live and own free posts, later ones, then plans by day. */
function homeEvents() {
  const live = state.socials.filter((social) => isLiveSocial(social) || social.creator.id === state.me.user.id);
  const later = state.socials.filter((social) => !isLiveSocial(social) && social.creator.id !== state.me.user.id);
  return [
    ...live.map((social) => ["social", social]),
    ...later.map((social) => ["social", social]),
    ...sortedPlans(state.plans).map((plan) => ["plan", plan]),
  ];
}

/** Events that ended in the last 48h as [kind, item], newest end first. They show muted below the live ones. */
function endedEvents() {
  return [
    ...state.recentSocials.map((social) => ["social", social]),
    ...state.recentPlans.map((plan) => ["plan", plan]),
  ].sort((a, b) => b[1].endTime - a[1].endTime);
}

/** The chips row and tools, then the list of the chosen chip, or its empty note. */
function eventsSection(events, ended) {
  ensureHomePast();
  const past = state.homeFilter === "past";
  const userId = state.me.user.id;
  const shown = past ? [] : filterHomeEvents(events, state.homeFilter, userId);
  const muted = past ? [] : filterHomeEvents(ended, state.homeFilter, userId);
  const tools = [homeFilterChips(), past || !(events.length || ended.length) ? null : layoutToggle()];
  return el("div", { class: "section" }, [
    el("div", { class: "list-tools" }, tools),
    past ? homePastList() : upcomingList(shown, muted),
  ]);
}

function upcomingList(shown, muted) {
  if (!shown.length && !muted.length) {
    const text = HOME_FILTER_COPY.empty[state.homeFilter];
    return text ? el("p", { class: "joining-empty", text }) : null;
  }
  const card = ([kind, item], opts) => (kind === "plan" ? planCard(item, opts) : socialCard(item, opts));
  return state.compactHome
    ? el("div", { class: "compact-list" }, [
        ...shown.map(([kind, item]) => compactRow(kind, item)),
        ...muted.map(([kind, item]) => compactRow(kind, item, { ended: true })),
      ])
    : el("div", { class: "cards" }, [...shown.map((row) => card(row)), ...muted.map((row) => card(row, { ended: true }))]);
}

/** The Past chip: ended events newest first, grouped by day, as the same ended cards the other chips show. */
function homePastList() {
  const { status, days } = state.homePast;
  if (status === "failed") return el("p", { class: "joining-empty", text: HOME_FILTER_COPY.pastFailed });
  if (days == null) return skeletonList(4, "past-skel");
  return days.length
    ? el("div", { class: "past-list" }, days.map(pastCardsDay))
    : el("p", { class: "joining-empty", text: HOME_FILTER_COPY.empty.past });
}

/** One day heading with that day's ended cards. */
function pastCardsDay(day) {
  const card = (event) => (event.kind === "plan" ? planCard(event.item, { ended: true }) : socialCard(event.item, { ended: true }));
  return el("section", { class: "past-day" }, [
    el("h2", { text: day.label }),
    el("div", { class: "cards" }, day.events.map(card)),
  ]);
}

function setCompactHome(on) {
  if (state.compactHome === on) return;
  state.compactHome = on;
  writeCompactHome(on);
  state.cardMenu = null;
  render();
}

// Side drawn last time, so a redraw after a change can play the slide (the page is rebuilt on every render).
let lastLayoutSide = null;

/** One side of the layout switch: a radio button with an icon. */
function layoutSide(name, compact) {
  const on = state.compactHome === compact;
  const button = el("button", {
    id: `home-layout-${name}`,
    type: "button",
    role: "radio",
    "aria-checked": on ? "true" : "false",
    "aria-label": compact ? HOME_FILTER_COPY.layoutCompact : HOME_FILTER_COPY.layoutCards,
    tabindex: on ? "0" : "-1",
    onclick: () => setCompactHome(compact),
  });
  button.append(icon(compact ? "list" : "cards"));
  return button;
}

/** Two-sided pill switch (cards | compact). The selected side sits under a thumb that slides when the side changed. */
function layoutToggle() {
  const side = state.compactHome ? "compact" : "cards";
  const slide = lastLayoutSide && lastLayoutSide !== side ? ` slide-to-${side}` : "";
  lastLayoutSide = side;
  return el("div", {
    id: "home-layout",
    class: `home-layout side-${side}${slide}`,
    role: "radiogroup",
    "aria-label": HOME_FILTER_COPY.layoutLabel,
    onkeydown: (event) => {
      const toCards = event.key === "ArrowLeft" || event.key === "ArrowUp";
      const toCompact = event.key === "ArrowRight" || event.key === "ArrowDown";
      if (!toCards && !toCompact) return;
      event.preventDefault();
      if (toCompact === state.compactHome) return;
      setCompactHome(toCompact);
      document.getElementById(toCompact ? "home-layout-compact" : "home-layout-cards")?.focus();
    },
  }, [layoutSide("cards", false), layoutSide("compact", true)]);
}

/** Plans by day, then time (no time last that day), like the server sends them. */
function sortedPlans(plans) {
  return [...plans].sort((a, b) => (
    a.forDate.localeCompare(b.forDate)
    || (a.time ? 0 : 1) - (b.time ? 0 : 1)
    || (a.time || "").localeCompare(b.time || "")
  ));
}

async function openPast() {
  state.past = true;
  state.sheet = null;
  state.pastDays = null;
  void navigate(render, "push");
  await run(async () => {
    state.pastDays = (await api("/api/past")).days;
  });
}

export function closePast() {
  state.past = false;
  state.pastDays = null;
  void navigate(render, "pop");
}

export function pastScreen() {
  const days = state.pastDays;
  return el("section", { class: "past-screen", "aria-label": "Past events" }, [
    el("header", { class: "chat-head" }, [
      el("button", { class: "text-btn chat-back", type: "button", text: "Back", onclick: closePast }),
      el("h1", { text: "Past events" }),
    ]),
    days == null
      ? skeletonList(4, "past-skel")
      : days.length
        ? el("div", { class: "past-list" }, days.map(pastDay))
        : el("p", { class: "help past-empty", text: "Nothing here yet. Ended hangouts stay for 90 days." }),
  ]);
}

function pastDay(day) {
  return el("section", { class: "past-day" }, [
    el("h2", { text: day.label }),
    ...day.events.map(pastCard),
  ]);
}

function pastCard(event) {
  const bits = [event.host.name];
  if (event.time) bits.push(event.time);
  if (event.place) bits.push(event.place);
  const people = event.people.map((person) => (
    person.arriveAt ? `${person.name}, arriving ${clock(person.arriveAt)}` : person.name
  ));
  return el("article", { class: "past-card" }, [
    el("h3", { text: event.note || (event.kind === "plan" ? "Plan" : "Free now") }),
    el("p", { text: bits.join(" · ") }),
    people.length ? el("p", { text: people.join(" · ") }) : null,
    event.kind === "plan" ? momentBlock(event, true) : null,
    chatChip(event.kind, event.id),
  ]);
}
