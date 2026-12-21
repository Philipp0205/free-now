import { state } from "../state.js";
import { api } from "../session.js";
import { el } from "../lib.js";
import { CALENDAR_SHARE_COPY as copy } from "./share-copy.js";

/** Renders recipient-specific calendar sharing and revocation. */
export function calendarSharePanel() {
  if (!state.calendarShares) void loadShares();
  const data = state.calendarShares || {};
  return el("section", { class: "panel calendar-shares", "aria-label": copy.title }, [
    el("h3", { text: copy.title }),
    el("p", { text: copy.intro }),
    !data.loaded ? el("p", { class: "help", text: copy.loading }) : null,
    data.failed ? el("button", { class: "text-btn", type: "button", text: copy.retry, onclick: () => { void loadShares(); } }) : null,
    data.error ? el("p", { class: "time-error", role: "alert", text: data.error }) : null,
    data.message ? el("p", { class: "help", role: "status", text: data.message }) : null,
    data.loaded && !data.failed ? shareForm(data) : null,
    data.loaded && !data.failed ? recipientList(data) : null,
  ]);
}

function shareForm(data) {
  return el("form", { class: "stack", onsubmit: (event) => { event.preventDefault(); void sendShare(); } }, [
    el("label", { class: "field" }, [
      el("span", { text: copy.email }),
      el("input", { type: "email", required: "", maxlength: "254", autocomplete: "email", value: data.draft || "", disabled: data.busy, oninput: (event) => { state.calendarShares.draft = event.target.value; } }),
    ]),
    el("button", { class: "btn secondary", type: "submit", text: copy.send, disabled: data.busy }),
  ]);
}

function recipientList(data) {
  if (!data.shares.length) return el("p", { class: "help", text: copy.empty });
  return el("ul", { class: "feed-steps" }, data.shares.map((share) => el("li", {}, [
    el("span", { text: share.email }),
    " ",
    el("button", { class: "text-btn danger", type: "button", text: copy.revoke, "aria-label": `${copy.revoke} ${share.email}`, disabled: data.busy, onclick: () => { void revokeShare(share.id); } }),
  ])));
}

function paint() {
  document.querySelector(".calendar-shares")?.replaceWith(calendarSharePanel());
}

async function loadShares() {
  const current = state.calendarShares = { loaded: false };
  paint();
  try {
    const data = await api("/api/me/calendar-shares", { circle: null });
    if (state.calendarShares !== current) return;
    state.calendarShares = { loaded: true, shares: data.shares };
  } catch {
    if (state.calendarShares !== current) return;
    state.calendarShares = { loaded: true, failed: true, error: copy.failed };
  }
  paint();
}

async function changeShares(path, options, success) {
  const current = state.calendarShares;
  if (!current || current.busy) return;
  current.busy = true;
  current.error = "";
  current.message = "";
  paint();
  try {
    const data = await api(path, { ...options, circle: null });
    if (state.calendarShares !== current) return;
    success(current, data);
  } catch (error) {
    if (state.calendarShares !== current) return;
    current.error = error?.data?.error || copy.error;
  } finally {
    if (state.calendarShares === current) {
      current.busy = false;
      paint();
    }
  }
}

async function sendShare() {
  const email = state.calendarShares?.draft || "";
  await changeShares("/api/me/calendar-shares", { method: "POST", body: { email } }, (current, data) => {
    current.shares = data.shares;
    current.draft = "";
    current.message = copy.sent;
  });
}

async function revokeShare(id) {
  await changeShares(`/api/me/calendar-shares/${encodeURIComponent(id)}`, { method: "DELETE" }, (current) => {
    current.shares = current.shares.filter((share) => share.id !== id);
  });
}
