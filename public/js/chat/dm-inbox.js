import { state } from "../state.js";
import { api } from "../session.js";
import { render } from "../render.js";
import { navigate } from "../native.js";
import { avatar } from "../avatars.js";
import { el, run } from "../lib.js";
import { openChat } from "../chat.js";
import { DM_COPY } from "./dm-copy.js";
import { badgeText, shortAgo } from "./dm-logic.js";

/** Unread private messages in total, from the poll. The Chat tab and the chat header add it to what they show. */
export function dmUnread() {
  return state.chatSummary?.dmUnread || 0;
}

/** Opens the conversation with one person from outside the inbox (member sheet, alert, push). Back leaves chat. */
export function openDm(userId, name = "") {
  state.dmInbox = false;
  return openChat({ kind: "dm", id: userId, name });
}

/** History entries the inbox adds: itself, plus the conversation open over it. */
export function dmLayers() {
  if (!state.dmInbox || !state.chat) return 0;
  return state.chat.kind === "dm" ? 2 : 1;
}

/** True when the inbox is the screen showing: it sits over the circle chat. */
export function inboxShown() {
  return Boolean(state.dmInbox && state.chat?.kind === "circle");
}

/** Reading a conversation clears its unread from the inbox row and the totals now, without waiting for the poll. */
export function forgetOpenDm(userId) {
  const summary = state.chatSummary;
  if (summary) {
    const cleared = summary.dmUnreadBy?.[userId] || 0;
    summary.dmUnread = Math.max(0, (summary.dmUnread || 0) - cleared);
    if (summary.dmUnreadBy) delete summary.dmUnreadBy[userId];
  }
  const row = state.dmList?.conversations?.find((item) => item.userId === userId);
  if (row) row.unread = 0;
}

/** The poll keeps an open inbox fresh. A failure leaves the list as it was. */
export async function refreshInbox() {
  if (!state.dmInbox) return;
  try {
    state.dmList = await api("/api/dms");
  } catch {
    /* the next poll tries again */
  }
}

/** Opens the Messages inbox over the circle chat. */
export async function openInbox() {
  state.dmInbox = true;
  await navigate(render, "push");
  await run(async () => {
    state.dmList = await api("/api/dms");
  });
}

/** Back from the inbox shows the circle chat again, fetching its thread if the conversation had cleared it. */
export function closeInbox() {
  state.dmInbox = false;
  void navigate(render, "pop");
  if (!state.chatThread) void openChat({ kind: "circle" });
}

function row(conversation) {
  const unread = conversation.unread > 0;
  const person = { id: conversation.userId, name: conversation.name, color: conversation.color, avatarRev: conversation.avatarRev };
  return el("button", {
    class: unread ? "row dm-row dm-unread" : "row dm-row",
    type: "button",
    onclick: () => { void openChat({ kind: "dm", id: conversation.userId, name: conversation.name }); },
  }, [
    avatar(person, 40),
    el("div", { class: "grow" }, [
      el("div", { class: "dm-top" }, [
        el("h3", { text: conversation.name }),
        el("span", { class: "time", text: shortAgo(conversation.lastAt, Date.now(), DM_COPY.now) }),
      ]),
      el("p", { class: "dm-preview", text: conversation.preview }),
    ]),
    unread ? el("span", { class: "badge", role: "img", "aria-label": DM_COPY.unread(conversation.unread), text: badgeText(conversation.unread) }) : null,
  ]);
}

function body() {
  const list = state.dmList;
  if (!list) return [el("p", { class: "help", text: DM_COPY.loading })];
  if (!list.conversations.length) return [el("p", { class: "help dm-empty", text: DM_COPY.empty })];
  return list.conversations.map(row);
}

/** The Messages inbox: the chat header, then one row per conversation, newest first. Message text only goes through textContent. */
export function dmInboxScreen() {
  return el("section", { class: "chat-screen dm-inbox", "aria-label": DM_COPY.messages }, [
    el("header", { class: "chat-head" }, [
      el("button", { class: "text-btn chat-back", type: "button", text: "Back", onclick: closeInbox }),
      el("h1", { text: DM_COPY.messages }),
      el("span"),
    ]),
    el("div", { class: "dm-list" }, body()),
  ]);
}
