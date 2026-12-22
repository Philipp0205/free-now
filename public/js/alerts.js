import { state } from "./state.js";
import { api, persistCachedState } from "./session.js";
import { ago, el, icon, isTyping, run } from "./lib.js";
import { render } from "./render.js";
import { writeHomeFilter } from "./plans/home-filter.js";
import { screenHeader } from "./circles.js";
import { openChat } from "./chat.js";
import { forgetOpenDm, openDm } from "./chat/dm-inbox.js";
import { openWhatsNewList } from "./whats-new-ui.js";
import { showOnMap } from "./map-card.js";
import { closeAlerts, onTab } from "./nav.js";
import { ALERTS_FILTER_COPY } from "./notifications/alerts-filter-copy.js";

// Alerts shown during this Alerts visit. Seen alerts leave the server list, but stay here until the visit ends.
let hold = { key: "", notes: [] };
// Read alerts fetched by "Show earlier". Null until asked; lives only for the visit.
let earlier = null;
let filter = "joining";
let extra = [];

/** Alerts is on screen: its tab is active and no chat covers it. */
function alertsOnScreen() {
  return state.tab === "alerts" && !state.chat;
}

/** What the hold is scoped to: the circle while Alerts is on screen, "personal" without a circle, else nothing. */
function holdKey() {
  if (!state.me) return "";
  if (!state.me.circle) return "personal";
  return alertsOnScreen() ? state.me.circle.id : "";
}

/** Alerts the server still lists as unseen. Seen rows can linger in state.notifications until the next poll. */
function unseenAlerts() {
  return state.notifications.filter((note) => !note.readAt);
}

/** Every render: once Alerts is off screen (another tab, the map from an alert card, a chat, Back), the visit is over. */
export function syncAlertsVisit() {
  if (!holdKey()) endAlertsVisit();
}

/** The visit is over (tab switch, Back, chat opened): the next open shows only unseen alerts. */
export function endAlertsVisit() {
  hold = { key: "", notes: [] };
  earlier = null;
  filter = "joining";
  extra = [];
}

/** Fresh server list merged with the visit's hold, deduped by id, newest first. */
function shownAlerts() {
  const key = holdKey();
  if (!key) {
    endAlertsVisit();
    return unseenAlerts();
  }
  if (hold.key !== key) hold = { key, notes: [] };
  // Rows the server no longer lists are seen. Keep them only if this visit already showed them.
  const held = new Set(hold.notes.map((note) => note.id));
  const fresh = state.notifications.filter((note) => !note.readAt || held.has(note.id));
  const ids = new Set(fresh.map((note) => note.id));
  const merged = [...fresh, ...hold.notes.filter((note) => !ids.has(note.id))];
  merged.sort((a, b) => b.createdAt - a.createdAt);
  hold.notes = merged;
  return merged;
}

function withReadAt(list, readAt) {
  return list.map((note) => ({ ...note, readAt: note.readAt ?? readAt }));
}

/** After a poll: drop the hold once Alerts is off screen. Showing alerts marks nothing read. */
export function afterAlertsLoaded() {
  if (!holdKey()) endAlertsVisit();
}

/** Without a circle there is no Alerts tab, so the person's own alerts sit under the setup forms. */
export function personalAlerts() {
  const notes = shownAlerts();
  if (!notes.length) return null;
  const unread = notes.filter((note) => !note.readAt).length;
  return el("section", { class: "personal-alerts", "aria-label": unread ? `Your alerts, ${unread} unread` : "Your alerts" }, [
    el("h2", { class: "personal-alerts-title", text: "Your alerts" }),
    el("div", { class: "list" }, notes.map(alertCard)),
  ]);
}

export function alertsBell() {
  const unread = state.notifications.filter((note) => !note.readAt).length;
  return el("button", {
    // On the Alerts screen the bell has an id, so a keyboard dismiss of the last alert can land on it and keep it across the repaint.
    id: state.tab === "alerts" ? "alerts-bell" : null,
    class: state.tab === "alerts" ? "icon-btn on" : "icon-btn",
    type: "button",
    "aria-label": unread ? `Alerts, ${unread} unread` : "Alerts",
    "aria-expanded": state.tab === "alerts" ? "true" : "false",
    onclick: () => {
      if (state.tab === "alerts") closeAlerts();
      else void onTab("alerts");
    },
  }, [
    icon("bell"),
    unread ? el("span", { class: "badge", text: unread > 9 ? "9+" : String(unread) }) : null,
  ]);
}

export function homeChatBanner() {
  const n = circleUnread();
  if (!n || state.chat) return null;
  const name = state.me?.circle?.name || "your circle";
  const messages = n === 1 ? "1 new message" : `${n} new messages`;
  return el("button", {
    class: "chat-banner",
    type: "button",
    text: `${messages} in ${name}`,
    onclick: () => { void openChat({ kind: "circle" }); },
  });
}

export function circleUnread() {
  return state.chatSummary?.circle?.unread || 0;
}

/** A circle dot means unread Alerts in that circle. Chat unread has its own badges. */
export function circleHasUnread(id) {
  return (state.me?.circles?.find((circle) => circle.id === id)?.alertUnread || 0) > 0;
}

export function anyCircleUnread() {
  return (state.me?.circles || []).some((circle) => circleHasUnread(circle.id));
}

/** Copies fresh per-circle alert counts from /api/notifications onto the circle list. */
/** Shows the banner once for an alert newer than the last one seen. The first load only remembers it. */
export function noteNewestAlert() {
  const newest = state.notifications[0];
  if (!state.bootstrappedNotifs) {
    state.latestNotifAt = newest?.createdAt ?? 0;
    state.bootstrappedNotifs = true;
  } else if (newest && newest.createdAt > state.latestNotifAt) {
    state.banner = newest;
    state.latestNotifAt = newest.createdAt;
    clearTimeout(state.bannerTimer);
    state.bannerTimer = setTimeout(() => {
      state.banner = null;
      state.signature = "";
      render();
    }, 6500);
  }
}

export function applyAlertUnread(totals) {
  if (!totals || !state.me?.circles) return;
  for (const circle of state.me.circles) circle.alertUnread = totals[circle.id] || 0;
}

/** Marks the alerts read (this circle's, or personal ones without a circle), then clears the bell badge and the circle dot together. */
export async function markAlertsRead() {
  await api(`/api/notifications/read${filter === "all" ? "?all=1" : ""}`, { method: "POST", body: {} });
  const readAt = Date.now();
  state.notifications = withReadAt(state.notifications, readAt);
  hold.notes = withReadAt(hold.notes, readAt);
  if (filter === "all") extra = withReadAt(extra, readAt);
  const current = state.me?.circles?.find((circle) => circle.id === state.me?.circle?.id);
  if (current) current.alertUnread = 0;
  persistCachedState();
}

/** Marks one alert read on the server, then lowers the bell badge and its circle dot by one if it was unread. */
async function markOneRead(note) {
  await api(`/api/notifications/${encodeURIComponent(note.id)}/read`, { method: "POST", body: {} });
  const now = [...state.notifications, ...hold.notes, ...extra].find((item) => item.id === note.id);
  if (!now || now.readAt) return;
  const readAt = Date.now();
  const mark = (list) => list.map((item) => (item.id === note.id ? { ...item, readAt } : item));
  state.notifications = mark(state.notifications);
  hold.notes = mark(hold.notes);
  extra = mark(extra);
  const circle = note.circleId && state.me?.circles?.find((item) => item.id === note.circleId);
  if (circle && note.joining !== false) circle.alertUnread = Math.max(0, (circle.alertUnread || 0) - 1);
  persistCachedState();
}

/** Opening an alert reads just that one. The row stays on screen for this visit. */
function readOpened(note) {
  markOneRead(note)
    .then(() => {
      state.signature = "";
      if (!state.sheet && !isTyping()) render();
    })
    .catch(() => {});
}

/** Tapping a row opens it and reads just that one. Chat alerts are cleared by opening the chat itself. */
function openAlertRow(note) {
  if (note.kind !== "chat") readOpened(note);
  openNotification(note);
}

/**
 * Swiping or tapping X: read it on the server, then drop it from state. The kit removes the row and moves
 * keyboard focus to a neighbouring X; the repaint comes after that, and render() keeps focus by id.
 */
async function dismissAlert(note) {
  await markOneRead(note);
  state.notifications = state.notifications.filter((item) => item.id !== note.id);
  hold.notes = hold.notes.filter((item) => item.id !== note.id);
  extra = extra.filter((item) => item.id !== note.id);
  state.signature = "";
  setTimeout(() => {
    if (!state.sheet && !isTyping()) render();
  }, 0);
}

/** A dismiss that failed: the kit has put the row back, so show the app's usual error. */
function dismissFailed(error) {
  void run(() => {
    throw error;
  });
}

/** The alert ref a chat target uses, matching chatRef on the server. */
function chatAlertRef(target) {
  return target.kind === "circle" ? "circle" : `${target.kind}:${target.id}`;
}

/**
 * Reading a chat reads that chat's Alerts on the server. Mirror it here so the bell badge and circle dots
 * drop now, without POST /api/notifications/read (that would clear unrelated alerts too).
 */
export function markChatAlertsRead(target) {
  const circleId = state.me?.circle?.id;
  const ref = chatAlertRef(target);
  let cleared = 0;
  let removed = 0;
  state.notifications = state.notifications.filter((note) => {
    if (note.kind !== "chat" || note.refId !== ref) return true;
    if (target.kind === "circle" && note.circleId !== circleId) return true;
    removed += 1;
    if (!note.readAt) cleared += 1;
    return false;
  });
  const current = state.me?.circles?.find((circle) => circle.id === circleId);
  if (current && cleared) current.alertUnread = Math.max(0, (current.alertUnread || 0) - cleared);
  if (removed) {
    state.signature = "";
    persistCachedState();
  }
}

/** After a chat call succeeded: clear its alerts here, then take the server's per-circle totals (a GET marks nothing). */
export async function syncChatAlerts(target) {
  markChatAlertsRead(target);
  try {
    const data = await api("/api/notifications");
    applyAlertUnread(data.unreadByCircle);
    state.signature = "";
    persistCachedState();
    if (!state.sheet && !isTyping()) render();
  } catch {
    /* the next poll brings the totals */
  }
}

export function forgetOpenUnread(target) {
  const summary = state.chatSummary;
  if (!summary || !target) return;
  if (target.kind === "dm") {
    forgetOpenDm(target.id);
    return;
  }
  const circleId = state.me?.circle?.id;
  let cleared = 0;
  if (target.kind === "circle") {
    cleared = summary.circle?.unread || 0;
    if (summary.circle) summary.circle.unread = 0;
  } else {
    const row = summary.events?.find((item) => item.kind === target.kind && item.id === target.id);
    cleared = row?.unread || 0;
    if (row) row.unread = 0;
  }
  if (circleId && summary.unreadByCircle && cleared) {
    summary.unreadByCircle[circleId] = Math.max(0, (summary.unreadByCircle[circleId] || 0) - cleared);
  }
}

export function eventUnread(kind, id) {
  return state.chatSummary?.events?.find((row) => row.kind === kind && row.id === id)?.unread || 0;
}

export function chatTargetUrl(target) {
  if (target.kind === "circle") return "/api/circles/chat";
  if (target.kind === "topic") return `/api/topics/${encodeURIComponent(target.id)}/chat`;
  return `/api/${target.kind}s/${target.id}/chat`;
}

/** One alert row: the card that opens it and, as its sibling, the X that dismisses it. Title and body are untrusted text and only ever go through textContent. */
function alertCard(note) {
  const card = el("button", { class: "alert-card", type: "button", onclick: () => openAlertRow(note) }, [
    note.readAt ? null : el("span", { class: "unread", "aria-label": "Unread" }),
    el("div", { class: "grow" }, [
      el("div", { class: "alert-top" }, [
        el("h3", { text: note.title }),
        el("span", { class: "time", text: ago(note.createdAt) }),
      ]),
      el("p", { text: note.body }),
    ]),
  ]);
  const requestParts = note.kind === "host-request" && note.refId?.includes(":") ? note.refId.split(":") : null;
  const requestedKind = requestParts
    ? (state.plans.some((item) => item.id === requestParts[0]) ? "plan" : state.socials.some((item) => item.id === requestParts[0]) ? "social" : "")
    : "";
  const actions = requestParts && requestedKind ? el("div", { class: "alert-host-actions" }, [
    el("button", {
      class: "text-btn",
      type: "button",
      text: "Accept",
      onclick: () => {
        void run(async () => {
          await api(`/api/${requestedKind}s/${requestParts[0]}/host-request/${requestParts[1]}/accept`, { method: "POST", body: {} });
          await markOneRead(note);
          await refresh({ initial: true });
        });
      },
    }),
    el("button", {
      class: "text-btn",
      type: "button",
      text: "Decline",
      onclick: () => {
        void run(async () => {
          await api(`/api/${requestedKind}s/${requestParts[0]}/host-request/${requestParts[1]}/decline`, { method: "POST", body: {} });
          await markOneRead(note);
          await refresh({ initial: true });
        });
      },
    }),
  ]) : null;
  const row = el("div", { class: "alert-row" }, [
    card,
    actions,
    el("button", { id: `alert-x-${note.id}`, class: "alert-dismiss", type: "button", "aria-label": "Dismiss alert" }, [icon("close")]),
  ]);
  window.AppKit.swipeDismiss(row, {
    content: ".alert-card",
    button: ".alert-dismiss",
    // Mark all as read leaves with the last alert, so with no X left focus goes to the bell that closes Alerts.
    focusFallback: "#alerts-bell",
    onDismiss: () => dismissAlert(note),
    onError: dismissFailed,
  });
  return row;
}

/** The "Mark all as read" row: absent with no alerts, disabled when every shown alert is read. The rows stay on screen. */
function markAllRow(notes) {
  if (!notes.length) return null;
  const button = el("button", {
    id: "mark-all-read",
    class: "text-btn mark-all-read",
    type: "button",
    text: "Mark all as read",
    onclick: () => {
      markAlertsRead()
        .then(() => {
          state.signature = "";
          render();
        })
        .catch(() => {});
    },
  });
  button.disabled = !notes.some((note) => !note.readAt);
  return el("div", { class: "mark-all-row" }, [button]);
}

/** A read alert for the Earlier list: just the card, with no X and no swipe (the row wrapper is dropped). */
function pastCard(note) {
  return alertCard(note).querySelector(".alert-card");
}

/** "Show earlier" fetches the already-read alerts once for this visit. */
async function loadEarlier() {
  const data = await api(`/api/notifications?earlier=1${filter === "all" ? "&all=1" : ""}`);
  earlier = (data.notifications || []).map((note) => ({ ...note, readAt: note.readAt ?? 1 }));
  state.signature = "";
  render();
}

/** Fetch the additional quiet activity only when All is selected. */
async function setAlertFilter(next) {
  if (next === "all") {
    const data = await api("/api/notifications?all=1");
    extra = data.notifications.filter((note) => !note.joining);
  }
  filter = next;
  earlier = null;
  state.signature = "";
  render();
}

function alertFilters() {
  return el("div", { class: "home-chips", role: "group", "aria-label": ALERTS_FILTER_COPY.label }, ["joining", "all"].map((id) =>
    el("button", {
      class: filter === id ? "home-chip on" : "home-chip",
      type: "button",
      "aria-pressed": filter === id ? "true" : "false",
      text: ALERTS_FILTER_COPY[id],
      onclick: () => { void run(() => setAlertFilter(id)); },
    })));
}

/** Below the unread list: the Show earlier button, or the loaded read alerts (no X, no swipe). */
function earlierSection() {
  if (!earlier) {
    return el("div", { class: "show-earlier-row" }, [
      el("button", {
        id: "show-earlier",
        class: "text-btn",
        type: "button",
        text: "Show earlier",
        onclick: () => { loadEarlier().catch(() => {}); },
      }),
    ]);
  }
  return el("section", { class: "alert-earlier-section" }, [
    el("h2", { class: "alert-earlier-title", text: "Earlier" }),
    earlier.length
      ? el("div", { class: "alert-earlier" }, earlier.map(pastCard))
      : el("p", { class: "help", style: "padding: 0 20px", text: "Nothing earlier." }),
  ]);
}

export function alertsScreen() {
  const notes = [...shownAlerts(), ...(filter === "all" ? extra : [])].sort((a, b) => b.createdAt - a.createdAt);
  const items = notes.length
    ? notes.map(alertCard)
    : [el("p", { class: "help", style: "padding: 8px 20px", text: "When a friend is free, it shows up here." })];
  const dev = state.meta?.devMode
    ? el("p", {
        class: "help",
        style: "padding: 4px 20px 0",
        text: "This server has no VAPID keys, so these in-app alerts stand in for push notifications.",
      })
    : null;
  return el("div", {}, [
    screenHeader("Alerts"),
    dev,
    alertFilters(),
    markAllRow(notes),
    el("div", { class: "list" }, items),
    earlierSection(),
  ]);
}

export function banner(note) {
  return el("button", { class: "banner", type: "button", onclick: () => {
    state.banner = null;
    openNotification(note);
  } }, [
    el("img", { src: "/icons/icon-192.png", alt: "" }),
    el("span", { class: "copy" }, [el("strong", { text: note.title }), el("span", { text: note.body })]),
  ]);
}

const EVENT_CHAT_KINDS = ["plan", "plan-reply", "plan-remind", "plan-change", "social", "reply", "join", "social-start", "arrived"];

/** "plan" or "social" for alerts that open an event chat, else "". Looks the event up, then falls back to the kind. */
function eventChatKind(note) {
  if (!EVENT_CHAT_KINDS.includes(note.kind)) return "";
  if (state.socials.some((item) => item.id === note.refId)) return "social";
  if (state.plans.some((item) => item.id === note.refId)) return "plan";
  return note.kind.startsWith("plan") ? "plan" : "social";
}

function openNotification(note) {
  if (note.kind === "feedback-done") {
    // Your own shipped suggestion: the changelog is where it shows up for everyone.
    void openWhatsNewList();
    return;
  }
  if (note.kind === "host-request") return;
  if (note.kind === "chat" && note.refId) {
    endAlertsVisit();
    if (note.refId === "circle") void openChat({ kind: "circle" });
    else {
      const [kind, id] = note.refId.split(":");
      if ((kind === "social" || kind === "plan") && id) void openChat({ kind, id });
      else if (kind === "topic" && id) void openChat({ kind, id });
      else if (kind === "dm" && id) void openDm(id);
    }
    return;
  }
  const chatKind = eventChatKind(note);
  if (chatKind && note.refId) {
    endAlertsVisit();
    void openChat({ kind: chatKind, id: note.refId });
    return;
  }
  const social = note.refId ? state.socials.find((item) => item.id === note.refId) : null;
  const plan = !social && note.refId ? state.plans.find((item) => item.id === note.refId) : null;
  const kind = social ? "social" : plan ? "plan" : "";
  const item = social || plan;
  if (item) {
    state.joiningOnly = false;
    state.homeFilter = "all";
    writeHomeFilter("all");
  }
  if (item?.location) {
    showOnMap(kind, item.id);
    return;
  }
  if (plan) {
    state.tab = "home";
    state.sheet = null;
    state.focusPlan = plan.id;
    state.focusPlanScroll = true;
    render();
    return;
  }
  if (item || note.kind === "social" || note.kind === "plan" || note.kind === "plan-reply" || note.kind === "plan-remind" || note.kind === "reply" || note.kind === "join") {
    state.tab = "map";
    state.sheet = null;
    state.focusSocial = "";
  }
  render();
}
