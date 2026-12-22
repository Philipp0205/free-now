import { shortDate, planDayChoice, planDayDate, planDayRange, zonedParts } from "./when.js";
import { cardCrowd } from "./map-pin.js";
import { planGradientClass } from "./card-grad.js";
import { audiencePlace } from "./place.js";
import { emptyWhereSession, state } from "./state.js";
import { api, isNetworkFailure, refresh } from "./session.js";
import { render } from "./render.js";
import { canManageEvent, linkify, openHostTransfer, toggleHostRequest } from "./cards.js";
import { chatRow } from "./chat.js";
import { deliveryLine } from "./push-install.js";
import { calPlanOver, calSocialDay, calSocialOver, calToday, mapCircleLine, mapEvents } from "./events.js";
import { appTz, clock, el, icon, mapsHref, remaining, run, scheduleErrorClear } from "./lib.js";
import { payButton } from "./plans/pay-button.js";
import { PICK_DATE_ERROR, planDayBlock, planTimeError, saveOnlyFromButton, sheetField } from "./composer.js";
import { arrivalDefault, chooseArrival, replyLine } from "./replies.js";
import { cardActions, planOpen } from "./plan-share.js";
import { whereBlock, wherePayload } from "./where.js";
import { guestDetailRow, planReplyLine } from "./map-card.js";
import { avatar } from "./avatars.js";
import { closeSheet } from "./sheets.js";
import { HOST_TRANSFER_COPY } from "./plans/host-transfer-copy.js";
import { canProposeDate } from "./plans/propose-date.js";
import { openProposeDate, proposalsBlock } from "./plans/propose-date-ui.js";
import { PROPOSE_COPY } from "./plans/propose-date-copy.js";
import { euro, paidList, paySection, paymentBody, paymentEditState, paymentFields } from "./event-pay.js";
import { MAYBE_COPY } from "./plans/maybe-copy.js";
import { circleCountsLine } from "./plans/circle-counts.js";
import { endFromItem, endError, endPayload, eventRange } from "./plans/event-end.js";
import { endField } from "./plans/event-end-ui.js";
import { REPEAT_COPY } from "./plans/repeat-copy.js";
import { emptyRepeat, repeatFromRule, repeatRule, sameRule } from "./plans/repeat-rule.js";
import { repeatField, repeatMarker, stopRepeatButton } from "./plans/repeat-ui.js";
import { invitePeople, invitesFromItem, inviteBody } from "./plans/private-event.js";
import { inviteField, privateMarker } from "./plans/private-event-ui.js";
import { categoryBody, categoryChip, categoryField } from "./plans/category-ui.js";
import { emptyPhotoDraft } from "./plans/event-photo-draft.js";
import { savePhotoDraft } from "./plans/event-photo.js";
import { eventPhoto, hostPhotoRow, photoField } from "./plans/event-photo-ui.js";
import { momentBlock } from "./plans/moment-ui.js";
import { liveToggle } from "./map-places/live-ui.js";
import { calendarSavedState, planWhenWhere, readSaved } from "./calendar-saved.js";
import { CALENDAR_OLD_TIME } from "./calendar-copy.js";
import { guestSelect } from "./plans/guest-ui.js";
import { attendanceText, GUEST_COPY } from "./plans/guest-copy.js";

export function openEventDetail(kind, item, from = "") {
  if (!item?.id) return;
  state.cardMenu = null;
  // Bills can show an event no list holds (over and settled), so that sheet keeps its own copy.
  state.eventDetail = { kind, id: item.id, from, ...(from === "bills" ? { item } : {}) };
  state.sheet = "event-detail";
  render();
}

/** Opens the attendee list without leaving the card. */
export function openPeopleSheet(kind, item, ended = false) {
  if (!item?.id) return;
  state.cardMenu = null;
  state.eventDetail = { kind, id: item.id, from: ended ? "ended" : "" };
  state.sheet = "event-people";
  render();
}

function eventDetailItem() {
  const detail = state.eventDetail;
  if (!detail) return null;
  return findEvent(detail.kind, detail.id) || detail.item || null;
}

/** An event by id from Home, then the map, then the calendar month. */
function findEvent(kind, id) {
  const lists = kind === "plan"
    ? [state.plans, mapEvents().plans, state.calendarPlans, state.recentPlans]
    : [state.socials, mapEvents().socials, state.calendarSocials, state.recentSocials];
  for (const list of lists) {
    const found = list.find((row) => row.id === id);
    if (found) return found;
  }
  return null;
}

/**
 * The sheet's reply buttons (In and Maybe). The calendar and the compact list also get the chat row
 * and Share, as before; a card already has those behind the sheet. None on an ended event or in Bills.
 */
function detailActions(kind, item, { calendar, compact, over, mine, bills }) {
  const full = calendar || compact;
  const chat = full ? chatRow(kind, item) : null;
  const skip = over || bills || (mine && !full);
  const reply = skip ? null : cardActions(kind, item, { locked: mine, maybe: true, share: full });
  if (!chat && !reply) return null;
  return el("div", { class: "detail-actions" }, [chat, reply]);
}

/** The sheet's when line. An event with an end shows its range ("19:00 - 22:00"). */
function detailWhen(kind, item, over) {
  const range = eventRange(kind, item, Date.now(), appTz());
  if (kind === "plan") {
    const time = range || item.time;
    return `${item.whenLabel}${time ? ` · ${time}` : ""}${over ? " · Ended" : ""}`;
  }
  if (over) return `${shortDate(calSocialDay(item), calToday())} · ${range || clock(item.startsAt ?? item.createdAt)} · Ended`;
  if (range) return range;
  return item.startsAt && item.startsAt > Date.now() ? `from ${clock(item.startsAt)}` : remaining(item.expiresAt);
}

/** The host's Edit button in the Details sheet: closes the sheet, then opens the Edit sheet. */
function editButton(kind, item) {
  return el("button", { class: "text-btn", type: "button", text: "Edit", onclick: () => { closeSheet(); openAdminEdit(kind, item); } });
}

/** The host's link under the description: domain plus a short path, one line, opens in a new tab. */
function detailLink(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  // Only web links are shown, even if something else got stored.
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const path = url.pathname + url.search;
  const text = url.hostname.replace(/^www\./, "") + (path === "/" ? "" : path);
  return el("p", { class: "detail-link-row" }, [
    el("a", { class: "detail-link", href: url.href, target: "_blank", rel: "noopener noreferrer", text }),
  ]);
}

/** The round close (x) in the top right of the details head. */
function detailClose() {
  return el("button", { class: "sheet-close", type: "button", "aria-label": "Close", onclick: closeSheet }, [icon("close")]);
}

/** The shared attendee groups, with guest counts in the people sheet. */
export function peopleLists(kind, item, over, showGuests = false) {
  const crowd = cardCrowd(item.creator, item.joined);
  const line = (person) => (kind === "plan" ? planReplyLine(person) : replyLine(person, item));
  const personRow = (text, person) => {
    const label = showGuests && person.guests ? `${text} · ${GUEST_COPY.bubble(person.guests)}` : text;
    return over
      ? el("div", { class: "guest-row" }, [avatar(person), el("p", { class: "reply-line guest-line", text: label }), payButton(person, item.payment)])
      : guestDetailRow(label, person, kind, item);
  };
  return [
    el("div", { class: "members-heading" }, [
      el("h3", { class: "members-title", text: "Who's in" }),
      el("span", { class: "members-count", text: attendanceText(crowd) }),
    ]),
    kind === "plan" ? circleCountsLine(item) : null,
    el("div", { class: "list" }, crowd.people.map((person) => personRow(
      person.id === item.creator.id ? `${person.name} · host` : line(person), person,
    ))),
    crowd.maybe.length ? el("h3", { class: "members-title", text: MAYBE_COPY.group }) : null,
    crowd.maybe.length ? el("div", { class: "list maybe-list" }, crowd.maybe.map((person) => personRow(line(person), person))) : null,
    crowd.cant.length ? el("h3", { class: "members-title", text: "Can't make it" }) : null,
    crowd.cant.length ? el("div", { class: "list cant-list" }, crowd.cant.map((person) => personRow(line(person), person))) : null,
  ];
}

/** A bottom sheet containing the event's full attendee list. */
export function peopleSheet() {
  const detail = state.eventDetail;
  const item = eventDetailItem();
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("div", { class: "sheet", role: "dialog", "aria-label": "People", "data-snap": `event-people:${detail?.kind}:${detail?.id}` }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        detailClose(),
        el("h2", { text: "People" }),
      ]),
      el("div", { class: "sheet-scroll" }, item && detail
        ? peopleLists(detail.kind, item, detail.from === "ended", true)
        : [el("p", { class: "help", text: "This hangout is gone." })]),
    ]),
  ]);
}

export function eventDetailSheet() {
  const detail = state.eventDetail;
  const item = eventDetailItem();
  if (!detail || !item) {
    return el("div", {}, [
      el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
      el("div", { class: "sheet sheet-full", role: "dialog", "aria-label": "Details" }, [
        el("div", { class: "sheet-head" }, [
          detailClose(),
          el("h2", { text: "Details" }),
          el("p", { class: "help", text: "This hangout is gone." }),
        ]),
      ]),
    ]);
  }
  const kind = detail.kind;
  const title = item.note || (kind === "plan" ? "Plan" : "Free now");
  const calendar = detail.from === "calendar";
  const over = detail.from === "ended" || ((calendar || detail.from === "bills") && (kind === "plan" ? calPlanOver(item) : calSocialOver(item)));
  const mine = item.creator?.id === state.me.user.id;
  const myJoin = (item.joined || []).find((person) => person.id === state.me.user.id);
  const isJoining = Boolean(myJoin && ["coming", "join", "in"].includes(myJoin.reply));
  const when = detailWhen(kind, item, over);
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("div", { class: "sheet sheet-full", role: "dialog", "aria-label": "Details", "data-snap": `event-detail:${kind}:${item.id}` }, [
      el("div", { class: kind === "plan" ? `sheet-head card-grad ${planGradientClass(item)}` : "sheet-head" }, [
        detailClose(),
        el("h2", { text: title }),
        el("p", { class: "help", text: `${when} · ${item.creator.name}` }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        kind === "plan" ? momentBlock(item, over) : null,
        calendar ? mapCircleLine(item) : null,
        kind === "plan" ? planCirclesLine(item) : null,
        privateMarker(item, "detail-private"),
        kind === "plan" ? categoryChip(item, "category-chip detail-category") : null,
        kind === "plan" ? repeatMarker(item, "detail-private repeat-line") : null,
        eventPhoto(kind, item, "event-photo detail-photo"),
        mine && !over ? hostPhotoRow(kind, item, [
          editButton(kind, item),
          el("button", { class: "text-btn", type: "button", text: HOST_TRANSFER_COPY.transfer, onclick: () => openHostTransfer(kind, item) }),
        ]) : null,
        !mine && isJoining && !over ? el("button", {
          class: "text-btn",
          type: "button",
          text: item.hostRequestPending ? HOST_TRANSFER_COPY.cancelRequest : HOST_TRANSFER_COPY.request,
          onclick: () => { void toggleHostRequest(kind, item); },
        }) : null,
        kind === "plan" && item.description ? el("p", { class: "detail-desc" }, linkify(item.description)) : null,
        kind === "plan" && item.link ? detailLink(item.link) : null,
        item.place || item.location ? el("p", { class: "detail-place", text: audiencePlace(item.place) || "nearby" }) : null,
        item.payment ? el("p", { class: "detail-price", text: `${euro(item.payment.amount)} per person · ${item.payment.collector.name} collects` }) : null,
        deliveryLine(kind, item),
        over ? null : liveToggle(kind, item),
        detailActions(kind, item, { calendar, compact: detail.from === "compact" || detail.from === "ended", over, mine, bills: detail.from === "bills" }),
        guestSelect(kind, item, over || detail.from === "bills"),
        kind === "plan" && !over ? proposalsBlock(item) : null,
        kind === "plan" && !over && canProposeDate(item)
          ? el("button", { class: "btn secondary propose-btn", type: "button", text: PROPOSE_COPY.menu, onclick: () => openProposeDate(item) })
          : null,
        ...peopleLists(kind, item, over),
        paySection(item),
        paidList(kind, item),
      ]),
      !over && canManageEvent(item) ? el("div", { class: "sheet-dock" }, [
        el("button", {
          class: "btn danger",
          type: "button",
          text: kind === "plan" ? "End plan" : "End",
          onclick: () => endManaged(kind, item),
        }),
      ]) : null,
    ]),
  ]);
}

export function openArrivalPicker(kind, item, value) {
  state.arrivalPick = {
    kind,
    id: item.id,
    value: /^\d{2}:\d{2}$/.test(value) ? value : (arrivalDefault(kind, item) || ""),
  };
  state.sheet = "arrival";
  render();
}

export function arrivalSheet() {
  const pick = state.arrivalPick;
  if (!pick) return el("div");
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", {
      class: "sheet",
      role: "dialog",
      "aria-label": "Pick arrival",
      onsubmit: (event) => {
        event.preventDefault();
        const value = document.getElementById("arrival-time")?.value || pick.value;
        const kind = pick.kind;
        const item = findEvent(kind, pick.id);
        state.arrivalPick = null;
        state.sheet = null;
        if (item && value) chooseArrival(kind, item, value);
        else render();
      },
    }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: "Pick arrival" }),
        el("p", { class: "help", text: "When do you think you'll get there?" }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("label", { class: "sheet-group" }, [
          el("span", { class: "sheet-label", text: "Time" }),
          el("input", {
            id: "arrival-time",
            class: "sheet-control",
            type: "time",
            step: "60",
            value: pick.value,
            "aria-label": "Pick time",
            oninput: (event) => { pick.value = event.target.value; },
          }),
        ]),
      ]),
      el("div", { class: "sheet-dock" }, [
        el("button", { class: "btn", type: "submit", text: "Save" }),
      ]),
    ]),
  ]);
}

export function mapsUrl(lat, lng, label) {
  if (lat == null || lng == null) return "";
  return mapsHref(lat, lng, label);
}

export function openAdminEdit(kind, item) {
  const time = kind === "social" ? (item.startsAt ? clock(item.startsAt) : "") : (item.time || "");
  const session = emptyWhereSession();
  const place = item.place || "";
  const lat = item.location?.lat ?? null;
  const lng = item.location?.lng ?? null;
  if (place || lat != null || lng != null) {
    session.where = { mode: "place", place, lat, lng, precise: lat != null && lng != null };
    session.whereQuery = place;
  }
  const day = kind === "plan" ? planDayChoice(item.forDate, Date.now(), appTz()) : "";
  state.adminEdit = {
    kind,
    id: item.id,
    note: item.note || "",
    description: item.description || "",
    link: item.link || "",
    category: item.categoryManual ? item.category : "auto",
    time,
    startTime: time,
    end: endFromItem(item, appTz()),
    startDay: kind === "social" ? socialStartDay(item) : "",
    day,
    date: item.forDate || "",
    shared: kind === "plan" && Boolean(item.shareId) && item.creator?.id === state.me.user.id,
    invites: invitesFromItem(item),
    repeat: repeatFromRule(item.recurrence, item.forDate),
    repeatWas: item.recurrence || null,
    photo: emptyPhotoDraft(),
    ...paymentEditState(item),
    ...session,
  };
  state.sheet = "admin-edit";
  render();
}

/** The day a social's end date counts from: its start day, or today once it has started. */
function socialStartDay(item) {
  const today = planDayRange(Date.now(), appTz()).today;
  return item.startsAt && item.startsAt > Date.now() ? zonedParts(item.startsAt, appTz()).day : today;
}

/** The start date the end date input counts from: a plan's picked day, a social's start day. */
function editStartDay(edit) {
  if (edit.kind === "plan") return planDayDate(edit.day, edit.date, Date.now(), appTz());
  return edit.startDay;
}

export function adminEditSheet() {
  const edit = state.adminEdit;
  if (!edit) return el("div");
  const paymentItem = findEvent(edit.kind, edit.id);
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", { class: "sheet", role: "dialog", "aria-label": "Edit", novalidate: edit.kind === "plan" ? "" : null, ...saveOnlyFromButton(saveAdminEdit) }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: "Edit" }),
        el("p", { class: "help", text: "This updates it for everyone in the circle." }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("div", { class: "sheet-form" }, [
          sheetField("Note", "admin-note", edit.note, (value) => { edit.note = value; }, { maxlength: "80" }),
          edit.kind === "plan" ? descriptionField(edit) : null,
          edit.kind === "plan" ? linkField(edit) : null,
          edit.kind === "plan" ? categoryField(edit, "admin-category") : null,
          edit.kind === "plan" ? planDayBlock(edit, "admin") : null,
          el("label", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", text: edit.kind === "plan" ? "Time" : "Time (empty means now)" }),
            el("input", {
              id: "admin-time",
              class: "sheet-control",
              type: "time",
              value: edit.time,
              oninput: (event) => { edit.time = event.target.value; },
            }),
            edit.kind === "plan" ? planTimeError() : null,
          ]),
          endField(edit.end, "admin-end", editStartDay(edit)),
          repeatEditField(edit, paymentItem),
          paymentItem && paymentItem.creator?.id === state.me.user.id ? photoField(edit.photo, paymentItem, edit.kind) : null,
          paymentItem && paymentItem.creator?.id === state.me.user.id
            ? inviteField(edit.invites, invitePeople(state.me?.circle?.members, paymentItem, state.me.user.id))
            : null,
          whereBlock(edit),
          paymentItem && paymentItem.creator?.id === state.me.user.id ? paymentFields(edit, paymentItem) : null,
          edit.shared ? el("button", { class: "btn ghost stop-sharing", type: "button", text: "Stop sharing", onclick: () => { void stopSharing(edit); } }) : null,
        ]),
      ]),
      el("div", { class: "sheet-dock" }, [
        el("button", { class: "btn", type: "submit", text: "Save" }),
      ]),
    ]),
  ]);
}

/** Host of an open plan, in more than one circle. Same rule the server checks in readPlanCircles. */
export function canShareCircles(plan) {
  return Boolean(plan?.creator?.id) && plan.creator.id === state.me?.user?.id
    && (state.me.circles || []).length > 1
    && Boolean(plan.circles?.length)
    && !plan.removedBy
    && planOpen(plan);
}

export function openShareCircles(plan) {
  const mine = new Set((state.me.circles || []).map((circle) => circle.id));
  state.shareCircles = {
    id: plan.id,
    home: plan.circles[0],
    picked: new Set(plan.circles.slice(1).map((circle) => circle.id).filter((id) => mine.has(id))),
    busy: false,
    error: "",
  };
  state.sheet = "share-circles";
  render();
}

/** Home circle fixed, toggle chips for the host's other circles. Saves only the circle set. */
export function shareCirclesSheet() {
  const share = state.shareCircles;
  if (!share) return el("div");
  const others = (state.me.circles || []).filter((circle) => circle.id !== share.home.id);
  return el("div", {}, [
    el("button", { class: "scrim", type: "button", "aria-label": "Close", onclick: closeSheet }),
    el("form", { class: "sheet", role: "dialog", "aria-label": "Share with other circles", ...saveOnlyFromButton(saveShareCircles) }, [
      el("div", { class: "sheet-head" }, [
        el("div", { class: "grabber" }),
        el("h2", { text: "Share with other circles" }),
        el("p", { class: "help", text: "Same plan, same chat and guest list. New circles get one notification." }),
      ]),
      el("div", { class: "sheet-scroll" }, [
        el("div", { class: "sheet-form" }, [
          el("div", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", text: "Always in" }),
            el("div", { class: "also-circles" }, [
              el("span", { class: "chip chip-fixed", text: share.home.name }),
            ]),
          ]),
          el("div", { class: "sheet-group" }, [
            el("span", { class: "sheet-label", id: "share-circles-label", text: "Your other circles" }),
            el("div", { class: "also-circles", role: "group", "aria-labelledby": "share-circles-label" }, others.map((circle) => {
              const on = share.picked.has(circle.id);
              return el("button", {
                type: "button",
                class: on ? "chip on" : "chip",
                "aria-pressed": on ? "true" : "false",
                text: circle.name,
                onclick: () => {
                  if (share.picked.has(circle.id)) share.picked.delete(circle.id);
                  else share.picked.add(circle.id);
                  share.error = "";
                  render();
                },
              });
            })),
          ]),
          share.error ? el("p", { class: "time-error", role: "alert", text: share.error }) : null,
        ]),
      ]),
      el("div", { class: "sheet-dock stack" }, [
        el("button", { class: "btn", type: "submit", text: share.busy ? "Saving…" : "Save", disabled: share.busy }),
        el("button", { class: "btn ghost", type: "button", text: "Cancel", onclick: closeSheet }),
      ]),
    ]),
  ]);
}

async function saveShareCircles(event) {
  event.preventDefault();
  const share = state.shareCircles;
  if (!share || share.busy) return;
  const circleIds = [share.home.id, ...share.picked];
  share.busy = true;
  share.error = "";
  render();
  try {
    // Circles only: the server keeps every other field, so this is never a move.
    await api(`/api/plans/${share.id}`, { method: "PATCH", body: { circleIds } });
  } catch (error) {
    share.busy = false;
    share.error = isNetworkFailure(error)
      ? "You're offline. Try again."
      : error.status >= 500 ? "Something went wrong. Try again." : (error.message || "Something went wrong. Try again.");
    if (state.shareCircles === share) render();
    return;
  }
  state.shareCircles = null;
  state.sheet = null;
  await refresh({ initial: true });
  state.error = circleIds.length > 1 ? `Shared with ${circleIds.length} circles` : `Now only in ${share.home.name}`;
  render();
  scheduleErrorClear();
}

/** "Friends + Climbing" when a plan is in more than one circle. */
export function planCirclesLine(plan) {
  if (!plan?.circles || plan.circles.length < 2) return null;
  return el("p", { class: "plan-circles", text: plan.circles.map((circle) => circle.name).join(" + ") });
}

/** The Repeats picker and, when the plan already repeats, a Stop repeating button. Plans and their host only. */
function repeatEditField(edit, item) {
  if (edit.kind !== "plan" || !item || item.creator?.id !== state.me.user.id) return null;
  const date = editStartDay(edit) || item.forDate;
  return el("div", { class: "sheet-group repeat-edit" }, [
    repeatField(edit.repeat, date, render, "admin-repeat"),
    edit.repeatWas ? stopRepeatButton(() => { void stopRepeating(edit); }) : null,
  ]);
}

/** Clears the rule on this plan now, without a Save. The next one is never made. */
async function stopRepeating(edit) {
  await run(async () => {
    await api(`/api/plans/${edit.id}`, { method: "PATCH", body: { recurrence: null } });
    edit.repeat = emptyRepeat();
    edit.repeatWas = null;
    await refresh({ initial: true });
    state.error = REPEAT_COPY.stopped;
    render();
    scheduleErrorClear();
  });
}

async function stopSharing(edit) {
  await run(async () => {
    await api(`/api/plans/${edit.id}/share`, { method: "DELETE" });
    edit.shared = false;
    await refresh({ initial: true });
    state.error = "Link stopped. Old links no longer work.";
    render();
    scheduleErrorClear();
  });
}

export function descriptionField(edit, id = "admin-description") {
  const area = el("textarea", {
    id,
    class: "sheet-control sheet-textarea",
    rows: "3",
    maxlength: "280",
    placeholder: "Optional",
    oninput: (event) => { edit.description = event.target.value; },
  });
  area.value = edit.description;
  return el("label", { class: "sheet-group" }, [
    el("span", { class: "sheet-label", text: "Description" }),
    area,
  ]);
}

/** Optional link input for plans. A bare domain is fine: the server adds https:// and checks it. */
export function linkField(edit, id = "admin-link") {
  return sheetField("Link", id, edit.link || "", (value) => { edit.link = value; }, {
    type: "url",
    inputmode: "url",
    autocapitalize: "off",
    autocorrect: "off",
    spellcheck: "false",
    maxlength: "500",
    placeholder: "Tickets, menu, trailer…",
  });
}

async function saveAdminEdit(event) {
  event.preventDefault();
  const edit = state.adminEdit;
  if (!edit) return;
  const note = document.getElementById("admin-note")?.value ?? edit.note;
  const description = document.getElementById("admin-description")?.value ?? edit.description;
  const link = document.getElementById("admin-link")?.value ?? edit.link;
  const picked = wherePayload(edit);
  const time = document.getElementById("admin-time")?.value || null;
  const date = edit.kind === "plan" ? planDayDate(edit.day, edit.date, Date.now(), appTz()) : "";
  if (edit.kind === "plan" && !date) {
    state.error = PICK_DATE_ERROR;
    render();
    return;
  }
  const endProblem = endError(edit.end, time || "", edit.kind === "plan");
  if (endProblem) {
    edit.end.error = endProblem;
    render();
    return;
  }
  await run(async () => {
    const body = edit.kind === "social"
      ? { note, place: picked.place, lat: picked.lat, lng: picked.lng }
      : { note, description, link, category: categoryBody(edit), place: picked.place, time, date, lat: picked.lat, lng: picked.lng };
    // A start that has not moved is not resent: once it has passed, the server would refuse it as "not later today".
    if (edit.kind === "social" && time !== edit.startTime) body.startsAt = time;
    Object.assign(body, endPayload(edit.end));
    if (picked.lat != null && picked.lng != null) body.precise = Boolean(picked.precise);
    const paymentItem = findEvent(edit.kind, edit.id);
    const whenBefore = planWhenWhere(paymentItem);
    // Only the host may change who it is for; the server refuses anyone else.
    if (paymentItem?.creator?.id === state.me.user.id) body.invitees = inviteBody(edit.invites);
    const wanted = repeatRule(edit.repeat, date);
    if (edit.kind === "plan" && paymentItem?.creator?.id === state.me.user.id && !sameRule(wanted, edit.repeatWas)) {
      body.recurrence = wanted;
    }
    if (paymentItem) Object.assign(body, paymentBody(edit, paymentItem));
    await api(`/api/${edit.kind}s/${edit.id}`, { method: "PATCH", body });
    const photoNote = paymentItem?.creator?.id === state.me.user.id ? await savePhotoDraft(edit.kind, edit.id, edit.photo) : "";
    state.sheet = null;
    await refresh({ initial: true });
    state.error = photoNote || (edit.kind === "plan" ? staleCalendarNotice(edit.id, whenBefore) : "") || state.error;
  });
}

/** After a plan edit: the old-time notice, only when the when or where changed and a saved file is now stale. */
function staleCalendarNotice(id, whenBefore) {
  const plan = findEvent("plan", id);
  if (!plan || planWhenWhere(plan) === whenBefore) return "";
  return calendarSavedState(plan, readSaved()) === "stale" ? CALENDAR_OLD_TIME : "";
}

export function endManaged(kind, item) {
  const own = item.creator?.id === state.me.user.id;
  const who = item.creator?.name || "They";
  state.confirm = {
    title: "End this?",
    body: own ? (kind === "plan" ? "It stays in the Events calendar as ended and is removed from calendars you added it to." : "Friends will no longer see it.") : `${who} will be told this ended.`,
    confirmLabel: "End",
    action: async () => {
      await run(async () => {
        await api(`/api/${kind}s/${item.id}`, { method: "DELETE" });
        if (state.sheet === "event-detail") closeSheet();
        await refresh({ initial: true });
      });
    },
  };
  render();
}
