import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  POPUP_MAX,
  SEEN_KEY,
  formatEntryDate,
  latestId,
  newerSeen,
  normalizeEntries,
  popupEntries,
  unseenEntries,
  validId,
} from "../public/js/whats-new.js";
import { api, withApp, testEmail } from "./http.js";
import { builtPrecache, readBuilt } from "./built.js";

const read = (file: string) => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const RAW = JSON.parse(read("../public/whats-new.json")) as Array<{
  id: string;
  date: string;
  title: string;
  bullets: string[];
}>;
const byId = (id: string) => RAW.find((e) => e.id === id)!;

const entry = (id: string) => ({ id, date: "2026-11-05", title: id, bullets: ["one", "two"] });
const LIST = [entry("c"), entry("b"), entry("a")];

test("WhatsApp banner is the newest entry", () => {
  const item = byId("2026-12-28-whatsapp-banner");
  assert.equal(item.title, "WhatsApp sync shows a banner in the chat");
  assert.match(item.bullets.join(" "), /Nobody has to approve/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), 0);
});

test("repeat year follows the WhatsApp banner", () => {
  const item = byId("2026-12-27-repeat-year");
  assert.equal(item.title, "Repeat end dates read the same everywhere");
  assert.match(item.bullets.join(" "), /shows the year/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-28-whatsapp-banner") + 1);
});

test("people joining follows repeat year", () => {
  const item = byId("2026-12-23-people-joining");
  assert.equal(item.title, "Tap a card to see who is joining");
  assert.match(item.bullets.join(" "), /People joining/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-27-repeat-year") + 1);
});

test("the mascot icon follows people joining", () => {
  const item = byId("2026-12-23-mascot-icon");
  assert.equal(item.title, "New app icon");
  assert.match(item.bullets.join(" "), /taco mascot/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-23-people-joining") + 1);
});

test("host role transfer follows the mascot icon", () => {
  const item = byId("2026-12-21-host-transfer");
  assert.equal(item.title, "Hand off or ask for the host role");
  assert.match(item.bullets.join(" "), /Ask to host/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-23-mascot-icon") + 1);
});

test("hosts can bring guests", () => {
  const item = byId("2026-12-21-host-guests");
  assert.equal(item.title, "Hosts can bring guests too");
  assert.match(item.bullets.join(" "), /guests/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-21-whats-new-every-change") + 1);
});

test("the What's new restoration entry follows host transfer and describes full per-entry details", () => {
  const item = byId("2026-12-21-whats-new-every-change");
  assert.equal(item.title, "Every change, with the details");
  assert.equal(item.bullets.length, 3);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-21-host-transfer") + 1);
});

test("the calendar email sharing entry follows host guests", () => {
  const item = byId("2026-12-20-calendar-email-share");
  assert.equal(item.title, "Share your calendar by email");
  assert.match(item.bullets.join(" "), /revoke/i);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-21-host-guests") + 1);
});

test("the home address entry follows calendar sharing", () => {
  const item = byId("2026-12-20-home-address");
  assert.equal(item.title, "Save a home address for your circle");
  assert.match(item.bullets.join(" "), /remove a home address/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-20-calendar-email-share") + 1);
});

test("the Wrapped update follows the home address entry", () => {
  const item = byId("2026-12-20-wrapped-update");
  assert.match(item.bullets.join(" "), /category/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-20-home-address") + 1);
});

test("the Amanda plan example entry follows the Wrapped update", () => {
  const item = byId("2026-12-20-amanda-taco-plan-example");
  assert.equal(item.title, "Amanda's free-taco plan example");
  assert.match(item.bullets.join(" "), /Amanda is inviting everyone for free tacos/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-20-wrapped-update") + 1);
});

test("the availability editing entry follows the plan example", () => {
  const item = byId("2026-12-20-clear-hours-status");
  assert.equal(item.title, "More control over your availability");
  assert.match(item.bullets.join(" "), /weekly hours/);
  assert.match(item.bullets.join(" "), /status/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-20-amanda-taco-plan-example") + 1);
});

test("the guest RSVP entry follows the calendar date sync entry", () => {
  const item = byId("2026-12-20-rsvp-guests");
  assert.equal(item.title, "Bring guests along");
  assert.match(item.bullets.join(" "), /guests/);
  assert.equal(RAW.findIndex((e) => e.id === item.id), RAW.findIndex((e) => e.id === "2026-12-20-calendar-date-sync") + 1);
});

test("the shipped changelog is newest first and every entry is well-formed", () => {
  assert.ok(Array.isArray(RAW) && RAW.length > 0);
  const ids = new Set<string>();
  let previous = "9999-12-31";
  for (const item of RAW) {
    assert.deepEqual(Object.keys(item).sort(), ["bullets", "date", "id", "title"], item.id);
    assert.ok(validId(item.id), `bad id ${item.id}`);
    assert.equal(ids.has(item.id), false, `duplicate id ${item.id}`);
    ids.add(item.id);
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!Number.isNaN(Date.parse(`${item.date}T00:00:00Z`)), item.date);
    assert.ok(item.date <= previous, `${item.id} is out of order`);
    previous = item.date;
    assert.ok(item.title.trim().length > 0 && item.title.length <= 60, item.id);
    assert.ok(item.bullets.length >= 2 && item.bullets.length <= 4, `${item.id} needs 2–4 bullets`);
    for (const bullet of item.bullets) assert.ok(bullet.trim().length > 0 && bullet.length <= 140, bullet);
  }
  assert.equal(normalizeEntries(RAW).length, RAW.length);
});

test("event details show who's joining and link straight to chat", () => {
  const top = byId("2026-12-20-event-joining-chat");
  assert.equal(top.date, "2026-12-20");
  assert.equal(top.title, "See who's joining your event");
  assert.equal(RAW.findIndex((item) => item.id === top.id) < RAW.findIndex((item) => item.id === "2026-12-19-lighter-photos"), true);
  assert.match(top.bullets.join(" "), /how many friends have replied/);
  assert.match(top.bullets.join(" "), /Tap Chat.*Back returns to the list/);
});

test("the busy until and weekly hours entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-busy-until")!;
  assert.ok(top, "busy until entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Busy until a time, or every week");
  assert.equal(top.bullets.length, 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /You tab/);
  assert.match(text, /clears itself/);
  assert.match(text, /weekly hours/);
  assert.match(text, /only see that you're busy or free, and until when/);
  assert.match(text, /free/);
  assert.ok(RAW.some((item) => item.id === "2026-11-11-chat-caret"), "older entries are kept");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the card Share entry is in the changelog, in plain words without an em dash", () => {
  const share = RAW.find((item) => item.id === "2026-11-07-card-share");
  assert.ok(share, "card Share entry");
  assert.equal(share.title, "Share plans anywhere");
  for (const text of [share.title, ...share.bullets]) assert.ok(!text.includes("\u2014"), text);
});

test("the Meet the Goblin entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-14-meet-the-goblin")!;
  assert.ok(top, "Meet the Goblin entry");
  assert.equal(top.date, "2026-11-14");
  assert.equal(top.title, "Meet the Goblin");
  assert.equal(top.bullets.length, 2);
  assert.match([top.title, ...top.bullets].join(" "), /@Goblin/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-14-invite-finds-account"), "invite entry is kept");
});

test("the invite links entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-14-invite-finds-account")!;
  assert.ok(top, "invite entry");
  assert.equal(top.date, "2026-11-14");
  assert.equal(top.title, "Invite links find your account");
  assert.equal(top.bullets.length, 3);
  assert.match([top.title, ...top.bullets].join(" "), /I already have an account/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-14-plan-for-day-button"), "Plan for this day entry is kept");
});

test("the Plan for this day button entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-14-plan-for-day-button")!;
  assert.ok(top, "Plan for this day entry");
  assert.equal(top.date, "2026-11-14");
  assert.equal(top.bullets.length, 2);
  assert.match([top.title, ...top.bullets].join(" "), /Plan for this day/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-13-flic-circle-per-press"), "Flic entry is kept");
});

test("the Flic circle per press entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-13-flic-circle-per-press")!;
  assert.ok(top, "Flic entry");
  assert.equal(top.date, "2026-11-13");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Flic/);
  assert.match(text, /double click/i);
  assert.match(text, /hold/i);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-13-calendar-plans-and-scroll"), "calendar plans entry is kept");
});

test("the calendar plans and scroll entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-13-calendar-plans-and-scroll")!;
  assert.ok(top, "calendar plans entry");
  assert.equal(top.date, "2026-11-13");
  assert.equal(top.title, "Plan from the calendar, and Back keeps your place");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-13-chats-open-on-bad-signal"), "weak connection entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-13-admin-end-events"), "admin end events entry is kept");
});

test("the admin end events entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-13-admin-end-events")!;
  assert.ok(top, "admin end events entry");
  assert.equal(top.date, "2026-11-13");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /admins/i);
  assert.match(text, /End/);
  assert.match(text, /disappears for everyone/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-12-install-app"), "install app entry is kept");
});

test("the install app entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-12-install-app")!;
  assert.ok(top, "install app entry");
  assert.equal(top.date, "2026-11-12");
  assert.equal(top.title, "Install Hangry from You > Account");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Install app/);
  assert.match(text, /home screen/);
  assert.match(text, /comes back/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-12-chat-read-alerts"), "chat read alerts entry is kept");
});

test("the chat read alerts entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-12-chat-read-alerts")!;
  assert.ok(top, "chat read alerts entry");
  assert.equal(top.date, "2026-11-12");
  assert.equal(top.title, "Reading a chat clears its alerts");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /marked read/);
  assert.match(text, /Alerts tab/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= 140, line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-12-chat-wrap"), "chat wrap entry is kept");
});

test("the chat wrap entry is in the changelog, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-12-chat-wrap")!;
  assert.ok(top, "chat wrap entry");
  assert.equal(top.title, "Long chat messages wrap");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= 140, line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-12-blocked-wording"), "blocked wording entry is kept");
});

test("the blocked wording entry stays in the changelog, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-12-blocked-wording");
  assert.ok(top, "blocked wording entry");
  assert.equal(top.title, "Clearer busy times");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  assert.match(top.bullets.join(" "), /Blocked from 09:00 to 10:00/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= 140, line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-12-friends-view"), "friends view entry is kept");
});

test("the friends view entry stays in the changelog, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-12-friends-view");
  assert.ok(top, "friends view entry");
  assert.equal(top.date, "2026-11-12");
  assert.equal(top.title, "See what friends see");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Availability & calendar/);
  assert.match(text, /Check now/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= 140, line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-11-settings-menu"), "settings menu entry is kept");
});

test("the settings menu entry stays in the changelog, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-settings-menu");
  assert.ok(top, "settings menu entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Settings, split into pages");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /You tab is now a short menu/);
  assert.match(text, /Back button/);
  assert.match(text, /Android back/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= 140, line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.ok(RAW.some((item) => item.id === "2026-11-11-privacy"), "privacy entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-11-google-return"), "google return entry is kept");
});

test("the Google return entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-google-return")!;
  assert.ok(top, "google return entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Google Calendar connects without a second login");
  assert.equal(top.bullets.length, 2);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /says it is connected as soon as you come back/);
  assert.match(text, /go back to Hangry/);
  assert.match(text, /not signed in/);
  for (const jargon of ["OAuth", "Custom Tab", "localStorage", "PWA"]) assert.ok(!text.includes(jargon), jargon);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the reaction notification entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-reaction-notify")!;
  assert.ok(top, "reaction notification entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Get notified when friends react");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /reacts to your chat message/);
  assert.match(text, /which emoji/);
  assert.match(text, /short bit of your message/);
  assert.match(text, /your own reactions/);
  assert.match(text, /muted the chat/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the privacy policy entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-privacy")!;
  assert.ok(top, "privacy policy entry");
  assert.equal(top.id, "2026-11-11-privacy");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "A public privacy policy");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /\/privacy/);
  assert.match(text, /calendar and assistant tokens/);
  assert.match(text, /do not sell your data/);
  assert.match(text, /Ask in the app/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014") && line.length <= 140, line);
  assert.ok(RAW.some((item) => item.id === "2026-11-11-google-return"), "google return entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-11-reaction-notify"), "older entries are kept");
});

test("the Connect Google Calendar entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-google-freebusy")!;
  assert.ok(top, "google freebusy entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Connect Google Calendar");
  assert.equal(top.bullets.length, 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /busy or free/);
  assert.match(text, /never event names/);
  assert.match(text, /how often it checks/);
  assert.match(text, /myaccount\.google\.com\/permissions/);
  assert.match(text, /private link still works/);
  assert.match(text, /only the times and your own titles/);
  assert.doesNotMatch(text, /OAuth|PKCE|FreeBusy|scope|token/i, "no jargon");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the assistant tokens entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-assistant-tokens")!;
  assert.ok(top, "assistant tokens entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Let an assistant act for you");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /named token/);
  assert.match(text, /shown only once/);
  assert.match(text, /Revoke it any time/);
  assert.match(text, /read your circles, set your status, make plans and say you are in/);
  assert.match(text, /Friends see those actions as you/);
  assert.doesNotMatch(text, /OpenAPI|Bearer|SHA|REST|OAuth|API/, "no jargon");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the chat cursor fix entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-11-chat-caret")!;
  assert.ok(top, "chat cursor entry");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Tap to move the cursor while typing in chat");
  assert.equal(top.bullets.length, 2);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /moves the cursor/);
  assert.match(text, /keyboard stays open/);
  assert.doesNotMatch(text, /touch-action|caret|iOS|CSS/i, "no jargon");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the faster map entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-faster-map")!;
  assert.ok(top, "faster map entry");
  assert.equal(top.id, "2026-11-09-faster-map");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Faster map");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /stays dark until the dark map is ready/);
  assert.doesNotMatch(text, /right away|fills in/, "no street map first");
  assert.match(text, /snappier/);
  assert.doesNotMatch(text, /PMTiles|cache|prefetch|archive/i, "no jargon");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the chat mentions, reactions and replies entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-chat-mentions-reactions")!;
  assert.ok(top, "chat mentions entry");
  assert.equal(top.id, "2026-11-09-chat-mentions-reactions");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Mentions, reactions and replies in chat");
  assert.equal(top.bullets.length, 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Type @/);
  assert.match(text, /hold a message/);
  assert.match(text, /Reaction counts/);
  assert.match(text, /Swipe a message to the right to reply/);
  assert.match(text, /tap Reply/);
  assert.match(text, /quote/);
  assert.match(text, /person you replied to gets a notification/);
  assert.equal(RAW.filter((item) => item.id.includes("repl") && item.id !== "2026-11-28-swipe-reply").length, 0, "replies ride on the same entry, not a new one");
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the Away or Busy entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-away-status")!;
  assert.ok(top, "Away or Busy entry");
  assert.equal(top.id, "2026-11-09-away-status");
  assert.equal(top.date, "2026-11-11");
  assert.equal(top.title, "Away or Busy");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /You tab/);
  assert.match(text, /badge/);
  assert.match(text, /clears itself/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the install-after-joining entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-invite-install")!;
  assert.ok(top, "invite install entry");
  assert.equal(top.id, "2026-11-10-invite-install");
  assert.equal(top.date, "2026-11-10");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /join a circle/);
  assert.match(text, /iPhone/);
  assert.match(text, /Share, then Add to Home Screen/);
  assert.match(text, /Android/);
  assert.match(text, /Install app/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the card who's in entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-card-whos-in")!;
  assert.ok(top, "card who's in entry");
  assert.equal(top.id, "2026-11-10-card-whos-in");
  assert.equal(top.date, "2026-11-10");
  assert.equal(top.title, "See who's in on the card");
  assert.equal(top.bullets.length, 2);
  assert.match(top.bullets[0], /people who are coming/);
  assert.match(top.bullets[1], /can't make it/);
  assert.match(top.bullets[1], /details/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the Zürich dark map entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-zurich-map")!;
  assert.ok(top, "Zürich dark map entry");
  assert.equal(top.id, "2026-11-10-zurich-map");
  assert.equal(top.date, "2026-11-10");
  assert.equal(top.title, "Dark map in Zürich too");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Zürich/);
  assert.match(text, /Stuttgart/);
  assert.match(text, /between the two cities/);
  assert.match(text, /regular street map/);
  assert.doesNotMatch(text, /\b(pmtiles|archive|vector|tiles?|zoom|bounds)\b/i);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the circle switch alerts entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-circle-switch-alerts")!;
  assert.ok(top, "circle switch alerts entry");
  assert.equal(top.id, "2026-11-10-circle-switch-alerts");
  assert.equal(top.date, "2026-11-10");
  assert.equal(top.title, "Alerts no longer repeat when you switch circles");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /already seen/);
  assert.match(text, /shows once/);
  for (const line of top.bullets) assert.ok(line.length <= 140, line);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the Flic button entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-flic-button")!;
  assert.ok(top, "Flic button entry");
  assert.equal(top.id, "2026-11-10-flic-button");
  assert.equal(top.date, "2026-11-10");
  assert.ok(top.title.length <= 60, top.title);
  assert.ok(top.bullets.length <= 4);
  for (const line of top.bullets) assert.ok(line.length <= 140, line);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Flic button/);
  assert.match(text, /You tab/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("calendar availability is listed, in plain words", () => {
  const top = RAW.find((entry) => entry.id === "2026-11-10-calendar-availability")!;
  assert.equal(top.id, "2026-11-10-calendar-availability");
  assert.equal(top.date, "2026-11-10");
  assert.ok(top.title.length <= 60, top.title);
  assert.ok(top.bullets.length <= 4);
  for (const line of top.bullets) assert.ok(line.length <= 140, line);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /busy or free/);
  assert.match(text, /never the names/);
  assert.match(text, /until you turn one on/);
  assert.match(text, /I'm in/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the monthly calendar entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-calendar-month")!;
  assert.ok(top, "monthly calendar entry");
  assert.equal(top.id, "2026-11-10-calendar-month");
  assert.equal(top.date, "2026-11-10");
  assert.equal(top.title, "Events: a monthly calendar and the map");
  assert.ok(top.title.length <= 60, top.title);
  assert.equal(top.bullets.length, 4);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /called Events/);
  assert.match(text, /calendar icon/);
  assert.match(text, /Map \/ Calendar/);
  assert.match(text, /Calendar is the first view/);
  assert.match(text, /remembers/);
  assert.match(text, /past days/);
  assert.match(text, /who is in/);
  assert.match(text, /This circle \/ All circles works on the calendar/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the clearer notification icon entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-10-notification-icon");
  assert.ok(top, "notification icon entry");
  assert.equal(top.id, "2026-11-10-notification-icon");
  assert.equal(top.date, "2026-11-10");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /Android/);
  assert.match(text, /solid dot/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the one map for every circle entry stays, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-map-all-circles")!;
  assert.equal(top.id, "2026-11-09-map-all-circles");
  assert.equal(top.date, "2026-11-09");
  assert.equal(top.title, "One map for every circle");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /This circle \/ All circles/);
  assert.match(text, /names the circle/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the glass map pins entry is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-glass-pins")!;
  assert.ok(top, "glass pins entry");
  assert.equal(top.title, "Nicer map pins");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /glass chip/);
  assert.match(text, /Reduce motion/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the map card close entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-map-card-close");
  assert.ok(top, "map card close entry");
  assert.equal(top.title, "Close the map card");
  assert.equal(top.bullets.length, 2);
  assert.match(top.bullets[0], /X in its corner/);
  assert.match(top.bullets[1], /empty spot on the map/);
  assert.match(top.bullets[1], /Escape/);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the dark map that sticks over the covered area is kept, in plain words", () => {
  const top = RAW.find((item) => item.id === "2026-11-09-dark-map-sticks");
  assert.ok(top, "dark map sticks entry");
  assert.equal(top.title, "The dark map stays put");
  assert.equal(top.bullets.length, 2);
  assert.equal(
    top.bullets[0],
    "Dark map sticks while you look at the covered area, even if the edges stick out a little; zoom out past it and the usual map returns.",
  );
  const text = [top.title, ...top.bullets].join(" ");
  assert.doesNotMatch(text, /\b(now live|everywhere|worldwide|all over)\b/i);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the dark map entry is kept, and it does not claim the map is live everywhere", () => {
  const top = RAW.find((item) => item.id === "2026-11-08-dark-map-ready");
  assert.ok(top, "dark map entry");
  assert.equal(top.title, "A dark map, where we have one");
  assert.equal(top.bullets.length, 3);
  const text = [top.title, ...top.bullets].join(" ");
  assert.match(text, /only for an area the server has a map file for/);
  assert.match(text, /usual map/);
  assert.doesNotMatch(text, /\b(now live|everywhere|worldwide|all over)\b/i);
  for (const line of [top.title, ...top.bullets]) assert.ok(!line.includes("\u2014"), line);
});

test("the menu and tab polish entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-08-menu-tab-polish");
  assert.ok(top, "menu and tab polish entry");
  assert.equal(top.title, "Smoother menus and tabs");
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.ok(RAW.some((item) => item.id === "2026-11-07-plan-another-day"), "older entries are kept");
});

test("Plan for another day is in the changelog, in plain words without an em dash", () => {
  const entry = RAW.find((item) => item.id === "2026-11-07-plan-another-day");
  assert.ok(entry, "Plan for another day entry");
  assert.equal(entry.title, "Now and later first");
  assert.equal(entry.bullets.length, 2);
  assert.ok(entry.bullets.some((bullet) => bullet.includes("Plan for another day")));
  for (const text of [entry.title, ...entry.bullets]) assert.ok(!text.includes("\u2014"), text);
});

test("the map pins entry is in the changelog, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-08-map-dates-buzz");
  assert.ok(top, "map pins entry");
  assert.equal(top.id, "2026-11-08-map-dates-buzz");
  assert.equal(top.title, "Livelier map pins");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.bullets.some((bullet) => bullet.includes("Later today 19:00")));
  assert.ok(top.bullets.some((bullet) => bullet.includes("buzz")));
  assert.ok(top.bullets.some((bullet) => bullet.includes("crowd")));
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.ok(RAW.some((item) => item.id === "2026-11-07-plan-another-day"), "older entries are kept");
});

test("unseen entries: nothing seen shows all, a known id shows what is newer, an unknown id shows none", () => {
  assert.deepEqual(unseenEntries(LIST, null).map((item) => item.id), ["c", "b", "a"]);
  assert.deepEqual(unseenEntries(LIST, "a").map((item) => item.id), ["c", "b"]);
  assert.deepEqual(unseenEntries(LIST, "b").map((item) => item.id), ["c"]);
  assert.deepEqual(unseenEntries(LIST, "c"), []);
  assert.deepEqual(unseenEntries(LIST, "from-a-newer-build"), []);
  assert.deepEqual(unseenEntries([], null), []);
  assert.deepEqual(unseenEntries(null, null), []);
  assert.equal(latestId(LIST), "c");
  assert.equal(latestId([]), null);
});

test("the newer of the phone's and the account's seen id wins", () => {
  assert.equal(newerSeen(LIST, null, null), null);
  assert.equal(newerSeen(LIST, "a", null), "a");
  assert.equal(newerSeen(LIST, null, "b"), "b");
  assert.equal(newerSeen(LIST, "a", "c"), "c");
  assert.equal(newerSeen(LIST, "c", "a"), "c");
  assert.equal(newerSeen(LIST, "b", "b"), "b");
  assert.equal(newerSeen(LIST, "a", "unknown"), "unknown");
  assert.equal(newerSeen(LIST, "unknown", "c"), "unknown");
});

test("a retired seen id shows what is dated on or after its day, and a future id shows nothing", () => {
  const dated = (id: string, date: string) => ({ id, date, title: id, bullets: ["one", "two"] });
  const list = [dated("n3", "2026-12-02"), dated("n2", "2026-12-01"), dated("n1b", "2026-11-30"), dated("n1a", "2026-11-30"), dated("n0", "2026-11-20")];
  const ids = (seen: string) => unseenEntries(list, seen).map((item) => item.id);
  assert.deepEqual(ids("2026-11-30-gone"), ["n3", "n2", "n1b", "n1a"]);
  assert.deepEqual(ids("2026-12-01-gone"), ["n3", "n2"]);
  assert.deepEqual(ids("2026-11-01-gone"), ["n3", "n2", "n1b", "n1a", "n0"]);
  assert.deepEqual(ids("2026-12-02-gone"), []);
  assert.deepEqual(ids("2027-01-01-gone"), []);
  assert.equal(newerSeen(list, "2026-11-30-gone", "n3"), "n3");
  assert.equal(newerSeen(list, "n3", "2026-11-30-gone"), "n3");
});

test("the auto popup shows every detail for at most the newest five unseen entries", () => {
  const many = Array.from({ length: 8 }, (_, index) => entry(`e${index}`));
  assert.equal(POPUP_MAX, 5);
  assert.deepEqual(popupEntries(many).map((item) => item.id), ["e0", "e1", "e2", "e3", "e4"]);
  assert.deepEqual(popupEntries(many.slice(0, 3)), many.slice(0, 3));
});

test("a second unseen entry the next day is included in the popup immediately", () => {
  const yesterday = { id: "2026-12-20-yesterday", date: "2026-12-20", title: "Yesterday", bullets: ["First change"] };
  const today = { id: "2026-12-21-today", date: "2026-12-21", title: "Today", bullets: ["Second change"] };
  const entries = [today, yesterday];
  const fresh = unseenEntries(entries, yesterday.id);
  assert.deepEqual(popupEntries(fresh), [today]);
});

test("the topics entry comes first and reads plainly", () => {
  const top = byId("2026-12-13-chat-topics");
  assert.ok(top, "topics entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Topics in circle chat");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-chat-bell-dms"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-circle-mascots"));
});

test("the bell and Private messages entry comes first and reads plainly", () => {
  const top = byId("2026-12-13-chat-bell-dms");
  assert.ok(top, "bell entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Bell for mute, Private messages");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-past-alerts"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-circle-mascots"));
});

test("the pet the taco entry comes first, reads plainly, and the mascot faces entry follows it", () => {
  const top = byId("2026-12-13-pet-the-taco");
  assert.ok(top, "pet the taco entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Petting the taco works on phones");
  assert.equal(top.bullets.length, 2);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-mascot-faces"));
});

test("the faster place search entry comes first and reads plainly", () => {
  const top = byId("2026-12-13-faster-place-search");
  assert.ok(top, "place search entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Faster place search");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-install-on-iphone"));
});

test("the install on iPhone entry comes first and reads plainly", () => {
  const top = byId("2026-12-13-install-on-iphone");
  assert.ok(top, "install entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Install on iPhone");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-12-notifications-open-chat"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-chat-topics"));
});

test("the plan inline edit entry sits right after the newest entry and reads plainly", () => {
  const top = byId("2026-12-15-plan-inline-edit");
  assert.ok(top, "plan inline edit entry");
  assert.equal(top.date, "2026-12-15");
  assert.equal(top.title, "New plan: edit each row right where it is");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-16-poll-multiple-answers"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-15-plan-text-places"));
});

test("the calendar date sync entry follows the emoji reaction fix and reads plainly", () => {
  const top = byId("2026-12-20-calendar-date-sync");
  assert.equal(top.date, "2026-12-20");
  assert.equal(top.title, "Plan changes update subscribed calendars");
  assert.match(top.bullets.join(" "), /calendar app.*refreshes/i);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-20-emoji-reactions") + 1);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-20-rsvp-guests"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the emoji reaction fix follows event chat and explains presentation variants", () => {
  const top = byId("2026-12-20-emoji-reactions");
  assert.ok(top);
  assert.equal(top.date, "2026-12-20");
  assert.match(top.bullets.join(" "), /check marks/);
  assert.match(top.bullets.join(" "), /presentation/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-20-event-joining-chat") + 1);
});

test("the lighter photos entry follows the guests entry and reads plainly", () => {
  const top = byId("2026-12-19-lighter-photos");
  assert.ok(top, "lighter photos entry");
  assert.equal(top.date, "2026-12-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const b of top.bullets) assert.ok(b.length <= 140 && !b.includes("\u2014"));
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-20-rsvp-guests") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-16-poll-multiple-answers"));
});

test("the layout switch entry sits right under the lighter photos entry and reads plainly", () => {
  const top = byId("2026-12-19-layout-switch");
  assert.ok(top, "layout switch entry");
  assert.equal(top.date, "2026-12-19");
  assert.equal(top.title, "A switch for the list layout");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const b of [top.title, ...top.bullets]) assert.ok(b.length <= 140 && !b.includes("\u2014"));
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-19-lighter-photos") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-16-poll-multiple-answers"));
});

test("the propose new date entry sits right under the layout switch entry and reads plainly", () => {
  const entry = byId("2026-12-19-propose-new-date");
  assert.ok(entry, "propose new date entry");
  assert.equal(entry.date, "2026-12-19");
  assert.ok(entry.title.length <= 60);
  assert.ok(entry.bullets.length >= 2 && entry.bullets.length <= 4);
  for (const b of entry.bullets) assert.ok(b.length <= 140 && !b.includes("\u2014"));
  assert.equal(RAW.findIndex((e) => e.id === entry.id), RAW.findIndex((e) => e.id === "2026-12-19-layout-switch") + 1);
});

test("the poll multiple answers entry reads plainly", () => {
  const top = byId("2026-12-16-poll-multiple-answers");
  assert.ok(top, "poll multiple answers entry");
  assert.equal(top.date, "2026-12-16");
  assert.equal(top.title, "Polls: let people pick more than one answer");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-15-plan-inline-edit"));
});

test("the no double plan entry sits right after the propose new date entry and reads plainly", () => {
  const top = byId("2026-12-18-no-double-plan");
  assert.ok(top, "no double plan entry");
  assert.equal(top.date, "2026-12-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /\u2014/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-19-propose-new-date") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-18-event-change-lines"));
});

test("the event change lines entry sits right after the no double plan entry and reads plainly", () => {
  const top = byId("2026-12-18-event-change-lines");
  assert.ok(top, "event change lines entry");
  assert.equal(top.date, "2026-12-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-18-no-double-plan") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-18-private-badge"));
});

test("the private badge entry sits right after the event change lines entry and reads plainly", () => {
  const top = byId("2026-12-18-private-badge");
  assert.ok(top, "private badge entry");
  assert.equal(top.date, "2026-12-18");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-18-event-change-lines") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-17-plan-text-markers"));
});

test("the plan text markers entry sits right after the private badge entry and reads plainly", () => {
  const top = byId("2026-12-17-plan-text-markers");
  assert.ok(top, "plan text markers entry");
  assert.equal(top.date, "2026-12-17");
  assert.equal(top.title, "New plan: in, quotes and a new line");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-18-private-badge") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-17-taco-bubble-fits"));
});

test("the taco bubble fit entry sits right after the plan text markers entry and reads plainly", () => {
  const top = byId("2026-12-17-taco-bubble-fits");
  assert.ok(top, "taco bubble fit entry");
  assert.equal(top.date, "2026-12-17");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-17-plan-text-markers") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-16-poll-multiple-answers"));
});

test("the chat threads inline entry sits after the plan inline edit entry and reads plainly", () => {
  const top = byId("2026-12-15-chat-threads-inline");
  assert.ok(top, "chat threads inline entry");
  assert.equal(top.date, "2026-12-15");
  assert.equal(top.title, "Circle chat: topics in the timeline");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-15-plan-inline-edit"));
});

test("the plan text places entry sits right after the chat threads inline entry and reads plainly", () => {
  const top = byId("2026-12-15-plan-text-places");
  assert.ok(top, "plan text places entry");
  assert.equal(top.date, "2026-12-15");
  assert.equal(top.title, "Plan text: streets and every row editable");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-15-chat-threads-inline"));
});

test("the plan rows entry sits right after the plan text places entry and reads plainly", () => {
  const top = byId("2026-12-15-plan-rows");
  assert.ok(top, "plan rows entry");
  assert.equal(top.date, "2026-12-15");
  assert.equal(top.title, "New plan: type it, see every field");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-15-plan-text-places"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-14-plan-fields"));
});

test("the plan fields entry reads plainly and sits before the older entries", () => {
  const top = byId("2026-12-14-plan-fields");
  assert.ok(top, "plan fields entry");
  assert.equal(top.date, "2026-12-14");
  assert.equal(top.title, "New plan: fields fill in as you type");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-15-plan-rows") + 1);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-14-one-plan-sheet"));
});

test("the one plan sheet entry reads plainly and sits before the older entries", () => {
  const top = byId("2026-12-14-one-plan-sheet");
  assert.ok(top, "one plan sheet entry");
  assert.equal(top.date, "2026-12-14");
  assert.equal(top.title, "One sheet to plan everything");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-14-plan-fields") + 1);
});

test("the drawn-on faces entry reads plainly", () => {
  const top = byId("2026-12-14-mascot-faces-drawn-on");
  assert.ok(top, "drawn-on faces entry");
  assert.equal(top.date, "2026-12-14");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-mascot-sleepy-face"));
});

test("the new plan sheet entry reads plainly", () => {
  const top = byId("2026-12-13-new-plan-sheet");
  assert.ok(top, "new plan sheet entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "A new way to plan");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-nl-invite-card"));
});

test("the sleepy face entry reads plainly", () => {
  const top = byId("2026-12-13-mascot-sleepy-face");
  assert.ok(top, "sleepy face entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-nl-invite-card"));
});

test("the type your plan entry reads plainly", () => {
  const top = byId("2026-12-13-nl-invite-card");
  assert.ok(top, "invite card entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Type your plan, the card fills in");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-free-now-tabs"));
});

test("the free now tabs entry follows the invite card entry, reads plainly, and the mascot faces entry follows it", () => {
  const top = byId("2026-12-13-free-now-tabs");
  assert.ok(top, "free now tabs entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Plan for later is back up front");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === "2026-12-13-nl-invite-card") < RAW.findIndex((e) => e.id === top.id));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-faster-place-search"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-mascot-faces"));
});

test("the happier taco entry comes first, reads plainly, and the notifications entry follows it", () => {
  const top = byId("2026-12-13-happier-taco");
  assert.ok(top, "happier taco entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "The circle taco gets happier as it levels up");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-13-circle-mascots"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-12-notifications-open-chat"));
});

test("the mascot faces entry comes first, reads plainly, and the circle mascots entry follows it", () => {
  const top = byId("2026-12-13-mascot-faces");
  assert.ok(top, "mascot faces entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Every circle mascot shows its stage face");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) > RAW.findIndex((e) => e.id === "2026-12-13-past-alerts"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-circle-mascots"));
});

test("the circle mascots entry reads plainly, and the happier taco entry follows it", () => {
  const top = byId("2026-12-13-circle-mascots");
  assert.ok(top, "circle mascots entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Pick a mascot for your circle");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-happier-taco"));
});

test("the past alerts entry comes first, reads plainly, and the mascot faces entry follows it", () => {
  const top = byId("2026-12-13-past-alerts");
  assert.ok(top, "past alerts entry");
  assert.equal(top.date, "2026-12-13");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-pet-the-taco"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-mascot-faces"));
});

test("the notifications entry reads plainly and comes before the plan steps entry", () => {
  const top = byId("2026-12-12-notifications-open-chat");
  assert.ok(top, "notifications entry");
  assert.equal(top.date, "2026-12-12");
  assert.equal(top.title, "Notifications open the chat");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-12-plan-steps"));
});

test("the circle-taco-only entry is plain, within limits, and above the notifications entry", () => {
  const top = byId("2026-12-13-circle-taco-only");
  assert.ok(top, "circle taco only entry");
  assert.equal(top.date, "2026-12-13");
  assert.equal(top.title, "Only the circle taco levels up now");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-12-notifications-open-chat"));
});

test("the plan steps entry comes before the other entries and reads plainly", () => {
  const top = byId("2026-12-12-plan-steps");
  assert.ok(top, "plan steps entry");
  assert.equal(top.date, "2026-12-12");
  assert.equal(top.title, "New plans in 3 short steps");
  assert.equal(top.bullets.length, 3);
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.every((bullet) => bullet.length <= 140));
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-11-plan-chips"));
});

test("the quicker plan sheet entry still follows the plan steps entry and reads plainly", () => {
  const top = byId("2026-12-11-plan-chips");
  assert.ok(top, "plan chips entry");
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "A quicker plan sheet");
  assert.equal(top.bullets.length, 3);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /—/);
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-11-taco-gear"));
});

test("every shipped id stays in the changelog, and every id in the changelog is listed", () => {
  const shipped = JSON.parse(read("./whats-new-shipped-ids.json")) as string[];
  const current = RAW.map((item) => item.id);
  // Ids are stored on accounts, so deleting a shipped entry would leave them stuck.
  const why = "Never delete a shipped What's new entry: ids stored on accounts would get stuck. Add new ids to test/whats-new-shipped-ids.json.";
  assert.deepEqual(shipped.filter((id) => !current.includes(id)), [], why);
  assert.deepEqual(current.filter((id) => !shipped.includes(id)), [], why);
});

test("broken entries are dropped instead of breaking the popup", () => {
  const kept = normalizeEntries([
    entry("ok"),
    { id: "Bad Id", date: "2026-11-05", title: "x", bullets: ["y"] },
    { id: "no-bullets", date: "2026-11-05", title: "x", bullets: [] },
    { id: "no-title", date: "2026-11-05", title: " ", bullets: ["y"] },
    { id: "blank-bullet", date: "2026-11-05", title: "x", bullets: ["y", ""] },
    null,
    "nope",
  ]);
  assert.deepEqual(kept.map((item) => item.id), ["ok"]);
  assert.deepEqual(normalizeEntries({ not: "a list" }), []);
});

test("entry dates read as a short day, month, and year", () => {
  assert.equal(formatEntryDate("2026-11-05"), "5 Nov 2026");
  assert.equal(formatEntryDate("2026-01-31"), "31 Jan 2026");
  assert.equal(formatEntryDate("soon"), "soon");
  assert.equal(SEEN_KEY, "fn_whats_new_seen");
});

test("the chat polish entry comes before the invite card entry", () => {
  const top = byId("2026-12-13-chat-polish");
  assert.equal(top.date, "2026-12-13");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const b of top.bullets) assert.ok(b.length <= 140 && !b.includes("\u2014"));
  assert.ok(RAW.findIndex((e) => e.id === top.id) < RAW.findIndex((e) => e.id === "2026-12-13-nl-invite-card"));
});

test("the build label is hangry-v316 and the built worker precaches the changelog, the bundle, the kit and the vendor files", () => {
  const app = read("../public/js/app.js");
  assert.equal(/export const APP_VERSION = "([^"]+)"/.exec(app)?.[1], "hangry-v316");
  const paths = builtPrecache();
  assert.ok(paths.includes("/whats-new.json"));
  assert.ok(paths.includes("/js/app.js"));
  assert.ok(paths.includes("/css/styles.css"));
  assert.ok(paths.includes("/app-kit/ak-donate.js"));
  assert.ok(paths.includes("/app-kit/ak-tabbar.js"));
  assert.ok(paths.includes("/app-kit/ak-native.js"));
  assert.ok(paths.includes("/app-kit/ak-native.css"));
  assert.ok(paths.includes("/app-kit/ak-transition.js"));
  assert.ok(paths.includes("/app-kit/install-prompt.js"));
  assert.ok(paths.includes("/app-kit/ak-tokens.css"));
  assert.ok(paths.includes("/vendor/leaflet/leaflet.js"));
  assert.ok(paths.includes("/vendor/leaflet/leaflet.css"));
  assert.ok(paths.includes("/vendor/protomaps-leaflet/protomaps-leaflet.js"));
  // The whats-new code is bundled into the app, and no cache name is kept by hand any more.
  assert.ok(readBuilt("js/app.js").includes("fn_whats_new_seen"));
  assert.doesNotMatch(read("../sw/sw.js"), /const (CACHE|SHELL) = /);
});

test("the circle-taco entry follows plan-chips, in plain words, and the calmer-notifications entry follows it", () => {
  const top = byId("2026-12-11-circle-taco");
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-11-plan-chips") + 1);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Your circle's taco grows with your plans");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /circle/);
  assert.match(top.bullets.join(" "), /private/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-calmer-notifications"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the calmer-notifications entry is in plain words, and the meet-sponti entry follows it", () => {
  const top = byId("2026-12-11-calmer-notifications");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Calmer chat notifications");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /new messages/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-meet-sponti"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the Meet Sponti entry follows calmer-notifications, in plain words without an em dash", () => {
  const top = byId("2026-12-11-meet-sponti");
  assert.ok(top, "Meet Sponti entry");
  assert.equal(top.title, "Meet Sponti");
  assert.equal(RAW.findIndex((item) => item.id === top.id), RAW.findIndex((e) => e.id === "2026-12-11-calmer-notifications") + 1);
  assert.equal(top.bullets.length, 3);
  assert.match(top.bullets.join(" "), /@Sponti/);
  for (const line of [top.title, ...top.bullets]) {
    assert.ok(line.length <= (line === top.title ? 60 : 140), line);
    assert.ok(!line.includes("\u2014"), line);
  }
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-taco-bubble-loud"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the taco-bubble-loud entry is in plain words, and the chat-no-avatars entry follows it", () => {
  const top = byId("2026-12-11-taco-bubble-loud");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "The taco never stops talking");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-chat-no-avatars"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the chat-no-avatars entry is in plain words, and the compact-poll entry follows it", () => {
  const top = byId("2026-12-11-chat-no-avatars");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Chat goes back to no sender avatars");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /no longer show sender avatars.*colored line.*Level rings stay/s);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-compact-poll"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the live-pin-view entry follows compact-poll, in plain words, and the fancy-rings entry follows it", () => {
  const top = byId("2026-12-11-live-pin-view");
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-11-compact-poll") + 1);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.bullets.length, 2);
  assert.ok(top.title.length <= 60);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-fancy-rings"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the fancy-rings entry is in plain words, and the taco-gear entry follows it", () => {
  const top = byId("2026-12-11-fancy-rings");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Fancier level rings on every face");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Mild.*Medium.*Spicy.*Hot.*Fuego.*Volcán/s);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-taco-gear"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the taco-gear entry is in plain words, and the mute-by-title entry follows it", () => {
  const top = byId("2026-12-11-taco-gear");
  assert.equal(RAW.findIndex((e) => e.id === top.id), RAW.findIndex((e) => e.id === "2026-12-11-fancy-rings") + 1);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Your taco earns gear and heat names");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Tortilla, Mild, Medium, Spicy, Hot, Fuego and Volcán/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-mute-by-title"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the mute-by-title entry follows taco-gear, in plain words, and the calendar-past entry follows it", () => {
  const top = byId("2026-12-11-mute-by-title");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Mute sits next to the chat title");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-calendar-past"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the calendar-past entry follows mute-by-title, in plain words, and the compact-rows entry follows it", () => {
  const top = byId("2026-12-11-calendar-past");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Past events show in the calendar");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-compact-rows"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the compact-rows entry follows calendar-past, in plain words, and the harder-top-levels entry follows it", () => {
  const top = byId("2026-12-11-compact-rows");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "One-line people lists");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-11-harder-top-levels"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the harder-top-levels entry follows compact-rows, in plain words, and the taco-activity entry follows it", () => {
  const top = byId("2026-12-11-harder-top-levels");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-11");
  assert.equal(top.title, "Top taco levels take more");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /30, 60 and 120/);
  assert.match(top.bullets.join(" "), /120 points in the last 60 days/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-taco-activity"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the taco-activity entry is in plain words, and the taco-mascot entry follows it", () => {
  const top = byId("2026-12-10-taco-activity");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Your taco follows your activity");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-taco-mascot"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the taco-mascot entry is in plain words, and the layout-toggle entry follows it", () => {
  const top = byId("2026-12-10-taco-mascot");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Your taco mascot reacts to your day");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-layout-toggle"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the layout-toggle entry is in plain words, and the chat-live-typing entry follows it", () => {
  const top = byId("2026-12-10-layout-toggle");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "One button for the list layout");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-chat-live-typing"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the chat-live-typing entry is in plain words, and the paste-image entry follows it", () => {
  const top = byId("2026-12-10-chat-live-typing");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Chat keeps up while you type");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-paste-image"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the paste-image entry is in plain words, and the alert-swipe entry follows it", () => {
  const top = byId("2026-12-10-paste-image");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Paste pictures into the chat");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-alert-swipe"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the alert-swipe entry follows paste-image, in plain words, and the no-event-hero entry follows it", () => {
  const top = byId("2026-12-10-alert-swipe");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Swipe alerts away");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-no-event-hero"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the no-event-hero entry is in plain words, and the category-search entry follows it", () => {
  const top = byId("2026-12-10-no-event-hero");
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Events open without the hero animation");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-category-search"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the category-search entry follows no-event-hero, in plain words, and the concert-category entry follows it", () => {
  const top = byId("2026-12-10-category-search");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Search when you pick a category");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-concert-category"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the concert-category entry follows category-search, in plain words, and the event-hero entry follows it", () => {
  const top = byId("2026-12-10-concert-category");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Concert category and better movie plans");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-event-hero"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the event-hero entry follows concert-category, in plain words, and the chat-reactions entry follows it", () => {
  const top = byId("2026-12-10-event-hero");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Events open with a hero animation");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-chat-reactions"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the chat-reactions entry follows event-hero, in plain words, and the bill-split entry follows it", () => {
  const top = byId("2026-12-10-chat-reactions");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Chat reactions");
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-bill-split"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the bill-split entry follows chat-reactions, in plain words, and the event-link entry follows it", () => {
  const top = byId("2026-12-10-bill-split");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Split the bill in event chats");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-event-link"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the event-link entry follows bill-split, in plain words, and the private-messages entry follows it", () => {
  const top = byId("2026-12-10-event-link");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Add a link to your plans");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-10-private-messages"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the private-messages entry follows event-link, in plain words, and the home-polish entry follows it", () => {
  const top = byId("2026-12-10-private-messages");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-10");
  assert.equal(top.title, "Private messages");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-home-polish"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the home-polish entry follows private-messages, in plain words, and the taco-noto entry follows it", () => {
  const top = byId("2026-12-09-home-polish");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-09");
  assert.equal(top.title, "Tidier Now and taco reactions");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-taco-noto"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the taco-noto entry follows home-polish, in plain words, and the home-filters entry follows it", () => {
  const top = byId("2026-12-09-taco-noto");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.title, "The taco got a new look");
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-home-filters"), RAW.findIndex((e) => e.id === top.id) + 1);
});

test("the home-filters entry follows taco-noto, in plain words, and the repeat-picker entry follows it", () => {
  const top = byId("2026-12-09-home-filters");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-09");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Repeating/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-repeat-picker"), RAW.findIndex((e) => e.id === top.id) + 1, "the repeat-picker entry follows it");
});

test("the repeat-picker entry follows home-filters, in plain words, and the taco-mascot entry follows it", () => {
  const top = byId("2026-12-09-repeat-picker");
  assert.ok(RAW.findIndex((e) => e.id === top.id) > 0);
  assert.equal(top.date, "2026-12-09");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Custom/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-taco-mascot"), RAW.findIndex((e) => e.id === top.id) + 1, "the taco-mascot entry follows it");
});

test("the taco-mascot entry follows repeat-picker, in plain words, and the chat-after-end entry follows it", () => {
  const mascot = byId("2026-12-09-taco-mascot");
  assert.equal(mascot.date, "2026-12-09");
  assert.ok(mascot.title.length <= 60);
  assert.ok(mascot.bullets.length >= 2 && mascot.bullets.length <= 4);
  for (const text of [mascot.title, ...mascot.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of mascot.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(mascot.bullets.join(" "), /sleepy taco/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-chat-after-end"), RAW.findIndex((e) => e.id === mascot.id) + 1);
});

test("the chat-after-end entry follows taco-mascot, in plain words, and the availability-poll entry follows it", () => {
  const top = byId("2026-12-09-chat-after-end");
  assert.equal(top.date, "2026-12-09");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /48 hours/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-availability-poll"), RAW.findIndex((e) => e.id === top.id) + 1, "the availability-poll entry follows it");
});

test("the availability-poll entry follows chat-after-end, in plain words, and the card-share-menu entry follows it", () => {
  const top = byId("2026-12-09-availability-poll");
  assert.equal(top.date, "2026-12-09");
  assert.equal(top.title, "Ask when people are free");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Make it a plan/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-card-share-menu"), RAW.findIndex((e) => e.id === top.id) + 1, "the card-share-menu entry follows it");
});

test("the card-share-menu entry follows availability-poll, in plain words, and the plan-sheet-head-gap entry follows it", () => {
  const top = byId("2026-12-09-card-share-menu");
  assert.equal(top.date, "2026-12-09");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /menu/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-09-plan-sheet-head-gap"), RAW.findIndex((e) => e.id === top.id) + 1, "the plan-sheet-head-gap entry follows it");
});

test("the plan-sheet-head-gap entry follows card-share-menu, in plain words, and the taco-shell-button entry follows it", () => {
  const top = byId("2026-12-09-plan-sheet-head-gap");
  assert.equal(top.date, "2026-12-09");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /help line/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-taco-shell-button"), RAW.findIndex((e) => e.id === top.id) + 1, "the taco-shell-button entry follows it");
});

test("the taco-shell-button entry follows plan-sheet-head-gap, in plain words, and the planning-sheet entry follows it", () => {
  const top = byId("2026-12-08-taco-shell-button");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /taco shell/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-planning-sheet"), RAW.findIndex((e) => e.id === top.id) + 1, "the planning-sheet entry follows it");
});

test("the planning-sheet entry follows taco-shell-button, in plain words, and the alerts-polish entry follows it", () => {
  const top = byId("2026-12-08-planning-sheet");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /summary row/);
  assert.match(top.bullets.join(" "), /Safari/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-alerts-polish"), RAW.findIndex((e) => e.id === "2026-12-08-planning-sheet") + 1, "the alerts-polish entry follows it");
});

test("the alerts-polish entry follows planning-sheet, in plain words, and the taco-moment entry follows it", () => {
  const top = byId("2026-12-08-alerts-polish");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /circle switcher/);
  assert.match(top.bullets.join(" "), /Mark all as read/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-taco-moment"), RAW.findIndex((e) => e.id === "2026-12-08-alerts-polish") + 1, "the taco-moment entry follows it");
});

test("the taco-moment entry follows alerts-polish, in plain words, and the taco-levels entry follows it", () => {
  const top = byId("2026-12-08-taco-moment");
  assert.equal(top.date, "2026-12-08");
  assert.equal(top.title, "Taco moment: one group photo per plan");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /notification/);
  assert.match(top.bullets.join(" "), /whole group/);
  assert.match(top.bullets.join(" "), /Anyone who can see the plan can see it/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-taco-levels"), RAW.findIndex((e) => e.id === "2026-12-08-taco-moment") + 1, "the taco-levels entry follows it");
});

test("the taco-levels entry follows taco-moment, in plain words, and the event-categories entry follows it", () => {
  const top = byId("2026-12-08-taco-levels");
  assert.equal(top.date, "2026-12-08");
  assert.equal(top.title, "Level up your taco");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /empty shell/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-event-categories"), RAW.findIndex((e) => e.id === "2026-12-08-taco-levels") + 1, "the event-categories entry follows it");
});

test("the event-categories entry follows taco-levels, in plain words, and the notification-tray entry follows it", () => {
  const top = byId("2026-12-08-event-categories");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /category/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-notification-tray"), RAW.findIndex((e) => e.id === "2026-12-08-event-categories") + 1, "the notification-tray entry follows it");
});

test("the notification-tray entry follows event-categories, in plain words, and the event-sheet-full entry follows it", () => {
  const top = byId("2026-12-08-notification-tray");
  assert.equal(top.date, "2026-12-08");
  assert.equal(top.title, "Cleaner notifications, fewer repeats");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-event-sheet-full"), RAW.findIndex((e) => e.id === "2026-12-08-notification-tray") + 1);
});

test("the event-sheet-full entry is kept, in plain words, and the wrapped-2026 entry follows it", () => {
  const top = byId("2026-12-08-event-sheet-full");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /full screen/);
  assert.match(top.bullets.join(" "), /Share button/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-wrapped-2026"), RAW.findIndex((e) => e.id === "2026-12-08-event-sheet-full") + 1, "the wrapped-2026 entry follows it");
});

test("the wrapped-2026 entry is kept, in plain words, and the ended-events-stay entry follows it", () => {
  const top = byId("2026-12-08-wrapped-2026");
  assert.equal(top.date, "2026-12-08");
  assert.equal(top.title, "Your Spontaco Wrapped 2026");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /year in a few cards/);
  assert.match(top.bullets.join(" "), /circle awards/);
  assert.match(top.bullets.join(" "), /kept for 90 days/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-ended-events-stay"), RAW.findIndex((e) => e.id === "2026-12-08-wrapped-2026") + 1, "the ended-events-stay entry follows it");
});

test("the ended-events-stay entry is kept, in plain words, and the buzzer-effects entry follows it", () => {
  const top = byId("2026-12-08-ended-events-stay");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Events calendar/);
  assert.match(top.bullets.join(" "), /Google Calendar/);
  assert.equal(RAW.findIndex((e) => e.id === "2026-12-08-buzzer-effects"), RAW.findIndex((e) => e.id === "2026-12-08-ended-events-stay") + 1, "the buzzer-effects entry follows it");
});

test("the buzzer-effects entry is kept, in plain words, and the alerts-seen entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-08-buzzer-effects");
  const top = byId("2026-12-08-buzzer-effects");
  assert.equal(top.id, "2026-12-08-buzzer-effects");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /shockwave, slam, flood and bell/);
  assert.equal(RAW[index + 1].id, "2026-12-08-alerts-seen", "the alerts-seen entry follows it");
});

test("the alerts-seen entry is kept, in plain words, and the install-email entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-08-alerts-seen");
  const top = byId("2026-12-08-alerts-seen");
  assert.equal(top.id, "2026-12-08-alerts-seen");
  assert.equal(top.date, "2026-12-08");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /next time you open it/);
  assert.match(top.bullets.join(" "), /bell badge/);
  assert.equal(RAW[index + 1].id, "2026-12-06-install-email", "the install-email entry follows it");
});

test("the install-email entry is kept, in plain words, and the install-dialog entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-06-install-email");
  const top = byId("2026-12-06-install-email");
  assert.equal(top.id, "2026-12-06-install-email");
  assert.equal(top.date, "2026-12-06");
  assert.ok(top.title.length <= 60);
  assert.equal(top.bullets.length, 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /email/);
  assert.match(top.bullets.join(" "), /notifications work/);
  assert.equal(RAW[index + 1].id, "2026-12-06-install-dialog", "the install-dialog entry follows it");
});

test("the install-dialog entry is kept, in plain words, and the chat-pins entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-06-install-dialog");
  const top = byId("2026-12-06-install-dialog");
  assert.equal(top.id, "2026-12-06-install-dialog");
  assert.equal(top.date, "2026-12-06");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Chrome/);
  assert.match(top.bullets.join(" "), /Android/);
  assert.equal(RAW[index + 1].id, "2026-12-06-chat-pins", "the chat-pins entry follows it");
});

test("the chat-pins entry is kept, in plain words, and the chat-alerts-clear entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-06-chat-pins");
  const top = byId("2026-12-06-chat-pins");
  assert.equal(top.id, "2026-12-06-chat-pins");
  assert.equal(top.date, "2026-12-06");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Pin messages/);
  assert.match(top.bullets.join(" "), /older pins/);
  assert.equal(RAW[index + 1].id, "2026-12-03-chat-alerts-clear", "the chat-alerts-clear entry follows it");
});

test("the chat-alerts-clear entry is kept, in plain words, and the whats-new-retired entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-03-chat-alerts-clear");
  const top = byId("2026-12-03-chat-alerts-clear");
  assert.equal(top.id, "2026-12-03-chat-alerts-clear");
  assert.equal(top.date, "2026-12-03");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /disappear from Alerts/);
  assert.match(top.bullets.join(" "), /already read/);
  assert.equal(RAW[index + 1].id, "2026-12-02-whats-new-retired", "the whats-new-retired entry follows it");
});

test("the whats-new-retired entry is kept, in plain words, and the ended cleanup entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-02-whats-new-retired");
  const top = byId("2026-12-02-whats-new-retired");
  assert.equal(top.id, "2026-12-02-whats-new-retired");
  assert.equal(top.date, "2026-12-02");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /5 newest/);
  assert.equal(RAW[index + 1].id, "2026-12-01-ended-cleanup", "the ended cleanup entry follows it");
});

test("the ended-cleanup entry is kept, in plain words, and the whats new stays entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-12-01-ended-cleanup");
  const top = byId("2026-12-01-ended-cleanup");
  assert.equal(top.id, "2026-12-01-ended-cleanup");
  assert.equal(top.date, "2026-12-01");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /calendar or in alerts/);
  assert.match(top.bullets.join(" "), /cancels before it starts/);
  assert.match(top.bullets.join(" "), /stay in Past events/);
  assert.match(top.bullets.join(" "), /over several days/);
  assert.equal(RAW[index + 1].id, "2026-11-30-whats-new-stays", "the whats new stays entry follows it");
});

test("the whats new stays entry is kept, in plain words, and the gcal delete entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-whats-new-stays");
  const top = byId("2026-11-30-whats-new-stays");
  assert.equal(top.id, "2026-11-30-whats-new-stays");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Got it/);
  assert.equal(RAW[index + 1].id, "2026-11-30-gcal-delete", "the gcal delete entry follows it");
});

test("the gcal delete entry is kept, in plain words, and the circle counts entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-gcal-delete");
  const top = byId("2026-11-30-gcal-delete");
  assert.equal(top.id, "2026-11-30-gcal-delete");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /cancelled in the calendar feed/);
  assert.match(top.bullets.join(" "), /12 to 24 hours/);
  assert.match(top.bullets.join(" "), /one-time/);
  assert.equal(RAW[index + 1].id, "2026-11-30-circle-counts", "the circle counts entry follows it");
});

test("the circle counts entry is kept, in plain words, and the multi-day entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-circle-counts");
  const top = byId("2026-11-30-circle-counts");
  assert.equal(top.id, "2026-11-30-circle-counts");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /more than one circle/);
  assert.match(top.bullets.join(" "), /counted once/);
  assert.match(top.bullets.join(" "), /grouped as others/);
  assert.equal(RAW[index + 1].id, "2026-11-30-multi-day", "the multi-day entry follows it");
});

test("the multi-day entry is kept, in plain words, and the notifications reminder entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-multi-day");
  const top = byId("2026-11-30-multi-day");
  assert.equal(top.id, "2026-11-30-multi-day");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /end date/);
  assert.match(top.bullets.join(" "), /date range/);
  assert.match(top.bullets.join(" "), /one-day event/);
  assert.equal(RAW[index + 1].id, "2026-11-30-notif-reminder", "the notifications reminder entry follows it");
});

test("the notifications reminder entry is kept, in plain words, and the recent fixes entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-notif-reminder");
  const top = byId("2026-11-30-notif-reminder");
  assert.equal(top.id, "2026-11-30-notif-reminder");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /banner on Now/);
  assert.match(top.bullets.join(" "), /about once a week/);
  assert.match(top.bullets.join(" "), /blocked notifications/);
  assert.equal(RAW[index + 1].id, "2026-11-30-recent-fixes", "the recent fixes entry follows it");
});

test("the recent fixes entry is kept, in plain words, and the photo back entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-30-recent-fixes");
  const top = byId("2026-11-30-recent-fixes");
  assert.equal(top.id, "2026-11-30-recent-fixes");
  assert.equal(top.date, "2026-11-30");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Tapping a notification/);
  assert.equal(RAW[index + 1].id, "2026-11-28-photo-back", "the photo back entry follows it");
});

test("the photo back entry is kept, in plain words, and the pull to refresh entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-28-photo-back");
  const top = byId("2026-11-28-photo-back");
  assert.equal(top.id, "2026-11-28-photo-back");
  assert.equal(top.date, "2026-11-28");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /now closes an open photo/);
  assert.equal(RAW[index + 1].id, "2026-11-28-whats-new-refresh", "the pull to refresh entry follows it");
});

test("the pull to refresh entry is kept, in plain words, and the swipe reply entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-28-whats-new-refresh");
  const top = byId("2026-11-28-whats-new-refresh");
  assert.equal(top.id, "2026-11-28-whats-new-refresh");
  assert.equal(top.date, "2026-11-28");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Pull down to refresh/);
  assert.equal(RAW[index + 1].id, "2026-11-28-swipe-reply", "the swipe reply entry follows it");
});

test("the swipe reply entry is kept, in plain words, and the joining filter reset entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-28-swipe-reply");
  const top = byId("2026-11-28-swipe-reply");
  assert.equal(top.id, "2026-11-28-swipe-reply");
  assert.equal(top.date, "2026-11-28");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /shorter swipe right/);
  assert.equal(RAW[index + 1].id, "2026-11-28-joining-filter-reset", "the joining filter reset entry follows it");
});

test("the joining filter reset entry is kept, in plain words, and the calendar copy entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-28-joining-filter-reset");
  const top = byId("2026-11-28-joining-filter-reset");
  assert.equal(top.id, "2026-11-28-joining-filter-reset");
  assert.equal(top.date, "2026-11-28");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /starts off every time/);
  assert.equal(RAW[index + 1].id, "2026-11-27-calendar-copy-update", "the calendar copy entry follows it");
});

test("the calendar copy entry is kept, in plain words, and the map card menu entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-27-calendar-copy-update");
  const top = byId("2026-11-27-calendar-copy-update");
  assert.equal(top.id, "2026-11-27-calendar-copy-update");
  assert.equal(top.date, "2026-11-27");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.match(top.bullets.join(" "), /Update calendar copy/);
  assert.equal(RAW[index + 1].id, "2026-11-27-map-card-menu", "the map card menu entry follows it");
});

test("the map card menu entry is kept, in plain words", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-27-map-card-menu");
  const top = byId("2026-11-27-map-card-menu");
  assert.equal(top.id, "2026-11-27-map-card-menu");
  assert.equal(top.date, "2026-11-27");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.equal(RAW[index + 1].id, "2026-11-26-cant-make-it-button", "the Can't make it entry follows it");
});

test("the Can't make it button entry is kept, in plain words, and the joining only entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-26-cant-make-it-button");
  const top = byId("2026-11-26-cant-make-it-button");
  assert.equal(top.id, "2026-11-26-cant-make-it-button");
  assert.equal(top.date, "2026-11-26");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.equal(RAW[index + 1].id, "2026-11-26-joining-only", "the joining only entry follows it");
});

test("the joining only entry is kept, in plain words without an em dash, and the time picker entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-26-joining-only");
  const top = byId("2026-11-26-joining-only");
  assert.equal(top.id, "2026-11-26-joining-only");
  assert.equal(top.date, "2026-11-26");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.match(top.bullets.join(" "), /Joining only/);
  assert.match(top.bullets.join(" "), /remembers that filter/);
  assert.equal(RAW[index + 1].id, "2026-11-26-time-picker", "the time picker entry follows it");
});

test("the time picker entry is kept, in plain words without an em dash, and the photo details entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-26-time-picker");
  const top = byId("2026-11-26-time-picker");
  assert.equal(top.id, "2026-11-26-time-picker");
  assert.equal(top.date, "2026-11-26");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /time picker/);
  assert.match(top.bullets.join(" "), /length buttons are gone/);
  assert.equal(RAW[index + 1].id, "2026-11-25-event-photo-fix", "the photo details entry follows it");
});


test("the photo details entry is kept, in plain words without an em dash, and the flic press entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-25-event-photo-fix");
  const top = byId("2026-11-25-event-photo-fix");
  assert.ok(top, "the photo details entry is kept");
  assert.equal(top.date, "2026-11-25");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  assert.match(top.bullets.join(" "), /Add or change/);
  assert.match(top.bullets.join(" "), /just before saving/);
  assert.equal(RAW[index + 1].id, "2026-11-24-flic-press", "the flic press entry follows it");
});

test("the flic press entry is kept, in plain words without an em dash, and the mute events entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-24-flic-press");
  const top = byId("2026-11-24-flic-press");
  assert.ok(top, "the flic press entry is kept");
  assert.equal(top.date, "2026-11-24");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /lizard/i);
  assert.match(top.bullets.join(" "), /Buzz notification/);
  assert.match(top.bullets.join(" "), /location/i);
  assert.equal(RAW[index + 1].id, "2026-11-23-mute-events", "the mute events entry follows it");
});

test("the mute events entry is kept, in plain words without an em dash, and the circle pay rows entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-23-mute-events");
  const top = byId("2026-11-23-mute-events");
  assert.ok(top, "the mute events entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-23");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /mute an event/i);
  assert.match(top.bullets.join(" "), /Unmute/);
  assert.match(top.bullets.join(" "), /chat header/i);
  assert.match(top.bullets.join(" "), /repeating plan/i);
  assert.equal(RAW[index + 1].id, "2026-11-23-circle-pay-rows", "the circle pay rows entry follows it");
});

test("the circle pay rows entry is kept, in plain words without an em dash, and the add event more options entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-23-circle-pay-rows");
  assert.ok(index >= 0, "the circle pay rows entry is still there");
  const top = byId("2026-11-23-circle-pay-rows");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-23");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /PayPal/);
  assert.match(top.bullets.join(" "), /Wero/);
  assert.match(top.bullets.join(" "), /Join with link/);
  assert.match(top.bullets.join(" "), /New circle/);
  assert.equal(RAW[index + 1].id, "2026-11-23-add-event-more-options", "the add event more options entry follows it");
});

test("the add event more options entry is kept, in plain words without an em dash, and the chat composer rows entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-23-add-event-more-options");
  assert.ok(index >= 0, "the add event more options entry is still there");
  const top = byId("2026-11-23-add-event-more-options");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-23");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /More options/);
  assert.equal(RAW[index + 1].id, "2026-11-23-chat-composer-rows", "the chat composer rows entry follows it");
});

test("the chat newest-200 entry is kept, in plain words without an em dash, and the recurring events entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-23-chat-newest-200");
  assert.ok(index >= 0, "the chat newest-200 entry is still there");
  const top = byId("2026-11-23-chat-newest-200");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-23");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /latest 200/i);
  assert.match(top.bullets.join(" "), /oldest 200/i);
  assert.match(top.bullets.join(" "), /Goblin/i);
  assert.match(top.bullets.join(" "), /Older messages/i);
  assert.equal(RAW[index + 1].id, "2026-11-22-recurring-events", "the recurring events entry follows it");
});

test("the chat composer rows entry is kept, in plain words without an em dash, and the chat newest-200 entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-23-chat-composer-rows");
  assert.ok(index >= 0, "the chat composer rows entry is still there");
  const top = byId("2026-11-23-chat-composer-rows");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-23");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length === 2);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /full width/i);
  assert.match(top.bullets.join(" "), /below it/i);
  assert.equal(RAW[index + 1].id, "2026-11-23-chat-newest-200", "the chat newest-200 entry follows it");
});

test("the recurring events entry is kept, in plain words without an em dash, and the chat photos entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-recurring-events");
  assert.ok(index >= 0, "the recurring events entry is still there");
  const top = byId("2026-11-22-recurring-events");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /weekly/i);
  assert.match(top.bullets.join(" "), /every 2 weeks/i);
  assert.match(top.bullets.join(" "), /monthly/i);
  assert.match(top.bullets.join(" "), /after the current one ends/i);
  assert.match(top.bullets.join(" "), /Stop repeating/);
  assert.equal(RAW[index + 1].id, "2026-11-22-chat-photos", "the chat photos entry follows it");
});

test("the chat photos entry is kept, in plain words without an em dash, and the no card color entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-chat-photos");
  assert.ok(index >= 0, "the chat photos entry is still there");
  const top = byId("2026-11-22-chat-photos");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /photo/i);
  assert.match(top.bullets.join(" "), /open it large/i);
  assert.match(top.bullets.join(" "), /Only people in that chat/);
  assert.equal(RAW[index + 1].id, "2026-11-22-no-card-color", "the no card color entry follows it");
});

test("the no card color entry is kept, in plain words without an em dash, and the live location entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-no-card-color");
  assert.ok(index >= 0, "the no card color entry is kept");
  const top = byId("2026-11-22-no-card-color");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 3);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /picker is gone/i);
  assert.match(top.bullets.join(" "), /automatic gradient/i);
  assert.match(top.bullets.join(" "), /keep/i);
  assert.equal(RAW[index + 1].id, "2026-11-22-live-location", "the live location entry follows it");
});

test("the live location entry is kept, in plain words without an em dash, and says it needs the app open", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-live-location");
  assert.ok(index >= 0, "the live location entry is kept");
  const top = byId("2026-11-22-live-location");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /only works while Spontaco is open/i);
  assert.equal(RAW[index + 1].id, "2026-11-22-event-photos", "the event photos entry follows it");
});

test("the event photos entry is kept, in plain words without an em dash, and the private events entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-event-photos");
  assert.ok(index >= 0, "the event photos entry is kept");
  const top = byId("2026-11-22-event-photos");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Add photo/);
  assert.match(top.bullets.join(" "), /Only friends who can see the event/);
  assert.equal(RAW[index + 1].id, "2026-11-22-private-events", "the private events entry follows it");
});

test("the private events entry is kept, in plain words without an em dash, and the end time entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-private-events");
  assert.ok(index >= 0, "the private events entry is kept");
  const top = byId("2026-11-22-private-events");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /pick the friends/);
  assert.match(top.bullets.join(" "), /Only they see it/);
  assert.match(top.bullets.join(" "), /Everyone/);
  assert.equal(RAW[index + 1].id, "2026-11-22-event-end-time", "the end time entry follows it");
});

test("the end time entry is kept, in plain words without an em dash, and the light cards entry follows it", () => {
  const index = RAW.findIndex((item) => item.id === "2026-11-22-event-end-time");
  assert.ok(index >= 0, "the end time entry is kept");
  const top = byId("2026-11-22-event-end-time");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /pick an end: 1h, 2h, 3h, or an Until time/);
  assert.match(top.bullets.join(" "), /19:00 - 22:00/);
  assert.match(top.bullets.join(" "), /happening now until its end/);
  assert.equal(RAW[index + 1].id, "2026-11-22-light-cards", "the light cards entry follows it");
});

test("the light cards entry is kept, in plain words without an em dash, and the maybe entry is kept", () => {
  const top = RAW.find((item) => item.id === "2026-11-22-light-cards")!;
  assert.ok(top, "the light cards entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /event cards and compact rows are now paper-coloured/);
  assert.match(top.bullets.join(" "), /dark text and a small colour chip/);
  assert.match(top.bullets.join(" "), /Dark looks exactly the same/);
  assert.ok(RAW.some((item) => item.id === "2026-11-22-maybe-rsvp"), "the maybe entry is kept");
});

test("the maybe entry is kept, in plain words without an em dash, and the compact open entry is kept", () => {
  const top = RAW.find((item) => item.id === "2026-11-22-maybe-rsvp")!;
  assert.ok(top, "the maybe entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-22");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /tap Maybe next to I'm in/);
  assert.match(top.bullets.join(" "), /own list/);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-compact-open"), "the compact open entry is kept");
});

test("the compact open entry is kept, in plain words without an em dash, and the reactions entry follows it", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-compact-open")!;
  assert.ok(top, "the compact open entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /row in the compact list/);
  assert.match(top.bullets.join(" "), /I'm in/);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-inout-reactions"), "the reactions entry is kept");
});

test("the in and out reactions entry is kept, in plain words without an em dash, and the lizard entry follows it", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-inout-reactions")!;
  assert.equal(top.id, "2026-11-21-inout-reactions");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /react to the "someone is in" or "someone is out" line/);
  assert.match(top.bullets.join(" "), /next time the chat refreshes/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-lizard-ios"), "the lizard entry is kept");
});

test("the lizard on iPhone entry is kept, in plain words without an em dash, and the chat polls entry follows it", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-lizard-ios")!;
  assert.ok(top, "the lizard entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /15 second lizard song/);
  assert.match(top.bullets.join(" "), /On iPhone/);
  assert.match(top.bullets.join(" "), /restarts the song/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-chat-polls"), "the chat polls entry is kept");
});

test("the chat polls entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-chat-polls")!;
  assert.ok(top, "the chat polls entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /post a poll/);
  assert.match(top.bullets.join(" "), /change your vote/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-chat-edit"), "the chat edit entry is kept");
});

test("the chat edit entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-chat-edit")!;
  assert.ok(top, "the chat edit entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /edit your own/);
  assert.match(top.bullets.join(" "), /edited/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-spontaco"), "the Spontaco entry is kept");
});

test("the Spontaco rename entry is kept, in plain words without an em dash or a birthday hint", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-spontaco")!;
  assert.ok(top, "the Spontaco entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.equal(top.title, "Hangry is now Spontaco");
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /called Spontaco/);
  assert.match(top.bullets.join(" "), /new icon/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-21-lizard-sound"), "the lizard sound entry is kept");
});

test("the lizard sound entry is kept, in plain words without an em dash or a birthday hint", () => {
  const top = RAW.find((item) => item.id === "2026-11-21-lizard-sound")!;
  assert.ok(top, "the lizard sound entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-21");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /lizard sound/);
  assert.match(top.bullets.join(" "), /Test buzzer/);
  assert.doesNotMatch([top.title, ...top.bullets].join(" "), /birthday|Amanda/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-theme-setting"), "the theme setting entry is kept");
});

test("the theme setting entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-theme-setting")!;
  assert.ok(top, "the theme setting entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /System/);
  assert.match(top.bullets.join(" "), /Dark/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-card-color"), "the card color entry is kept");
});

test("the card color entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-card-color")!;
  assert.ok(top, "the card color entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /palette/);
  assert.match(top.bullets.join(" "), /Compact/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-compact-colors"), "the compact colors entry is kept");
});

test("the compact colors entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-compact-colors")!;
  assert.ok(top, "the compact colors entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Compact/);
  assert.match(top.bullets.join(" "), /pink ring/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-ios-safari"), "the iOS Safari entry is kept");
});

test("the iOS Safari entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-ios-safari")!;
  assert.ok(top, "the iOS Safari entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.title, /Safari/);
  assert.match(top.bullets.join(" "), /font size/);
  assert.match(top.bullets.join(" "), /status bar/);
  assert.match(top.bullets.join(" "), /tap flash/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-now-card"), "the now card entry is kept");
});

test("the now card entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-now-card")!;
  assert.ok(top, "the now card entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /pink ring/);
  assert.match(top.bullets.join(" "), /Compact/);
  assert.match(top.bullets.join(" "), /reduce motion/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-taco-hurricane"), "the taco hurricane entry is kept");
});

test("the taco hurricane entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-taco-hurricane")!;
  assert.ok(top, "the taco hurricane entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Three taco messages/);
  assert.match(top.bullets.join(" "), /reduce motion/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-rain-reduced-motion"), "the reduced motion rain entry is kept");
});

test("the rain under reduced motion entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-rain-reduced-motion")!;
  assert.ok(top, "the reduced motion rain entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /reduce motion/);
  assert.match(top.bullets.join(" "), /no spin/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-compact-home"), "the compact home entry is kept");
});

test("the compact home entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-compact-home")!;
  assert.ok(top, "the compact home entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Compact/);
  assert.match(top.bullets.join(" "), /Cards/);
  assert.match(top.bullets.join(" "), /remembers/);
  assert.ok(RAW.some((item) => item.id === "2026-11-20-payment-reminder"), "the payment reminder entry is kept");
});

test("the payment reminder entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-20-payment-reminder")!;
  assert.ok(top, "the payment reminder entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-20");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /bill you have not paid/);
  assert.match(top.bullets.join(" "), /Mark paid/);
  assert.match(top.bullets.join(" "), /Later/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-update-on-refresh"), "the update on refresh entry is kept");
});

test("the update on refresh entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-update-on-refresh")!;
  assert.ok(top, "the update on refresh entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Pull to refresh/);
  assert.match(top.bullets.join(" "), /type/);
  assert.match(top.bullets.join(" "), /unsent text/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-gif-autofocus"), "the GIF autofocus entry is kept");
});

test("the GIF autofocus entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-gif-autofocus")!;
  assert.ok(top, "the GIF autofocus entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /search box/);
  assert.match(top.bullets.join(" "), /keyboard/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-pull-to-refresh-hold"), "the pull to refresh entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-emoji-rain"), "the emoji rain entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-add-description"), "the add description entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-open-bills"), "the open bills entry is kept");
});

test("the pull to refresh entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-pull-to-refresh-hold")!;
  assert.ok(top, "the pull to refresh entry is kept");
  assert.equal(top.id, "2026-11-19-pull-to-refresh-hold");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /spinner/);
  assert.match(top.bullets.join(" "), /eases out/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-emoji-rain"), "the emoji rain entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-add-description"), "the add description entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-open-bills"), "the open bills entry is kept");
});

test("the emoji rain entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-emoji-rain")!;
  assert.ok(top, "the emoji rain entry is kept");
  assert.equal(top.id, "2026-11-19-emoji-rain");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /taco/);
  assert.match(top.bullets.join(" "), /\/makeitrain/);
  assert.match(top.bullets.join(" "), /no emoji rains tacos/);
  assert.match(top.bullets.join(" "), /Missed a recent rain.*closed.*about an hour, once per device/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-add-description"), "the add description entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-19-open-bills"), "the open bills entry is kept");
});

test("the add description entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-add-description")!;
  assert.ok(top, "the add description entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Description/);
  assert.match(top.bullets.join(" "), /Plan sheet/);
  assert.ok(RAW.some((item) => item.id === "2026-11-19-open-bills"), "the open bills entry is kept");
});

test("the open bills entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-19-open-bills")!;
  assert.ok(top, "the open bills entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-19");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /Bills/);
  assert.match(top.bullets.join(" "), /owe/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-18-color-tokens"), "the colour tokens entry is kept");
});

test("the colour tokens entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-color-tokens")!;
  assert.ok(top, "the colour tokens entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /light/i);
  assert.match(top.bullets.join(" "), /dark/i);
  assert.match(top.bullets.join(" "), /emoji picker/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-18-app-kit-070"), "the app-kit entry is kept");
});

test("the app-kit 0.7.0 entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-app-kit-070")!;
  assert.ok(top, "the app-kit entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /tab/i);
  assert.match(top.bullets.join(" "), /sheet/i);
  assert.match(top.bullets.join(" "), /menu/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-18-more-goblin-lines"), "the Goblin entry is kept");
});

test("the Goblin more-lines entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-more-goblin-lines")!;
  assert.ok(top, "the Goblin entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /@Goblin in chat/);
  assert.ok(RAW.some((item) => item.id === "2026-11-18-gif-reactions"), "the GIF entry is kept");
});

test("the GIF entry is kept, in plain words without an em dash", () => {
  const gif = RAW.find((item) => item.id === "2026-11-18-gif-reactions")!;
  assert.ok(gif, "GIF entry");
  assert.equal(gif.date, "2026-11-18");
  assert.equal(gif.title, "Send GIFs in chat");
  for (const text of [gif.title, ...gif.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of gif.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(gif.bullets.join(" "), /GIF/);
  assert.match(gif.bullets.join(" "), /reaction bar/i);
  assert.match(gif.bullets.join(" "), /Giphy/);
});


test("the event payments entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-event-payments");
  assert.ok(top, "the event payments entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /price per person/i);
  assert.match(top.bullets.join(" "), /PayPal/);
  assert.match(top.bullets.join(" "), /Wero/);
  assert.match(top.bullets.join(" "), /Who paid/);
});

test("the chat event details entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-chat-event-details");
  assert.ok(top, "the chat event details entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /title/i);
  assert.match(top.bullets.join(" "), /details/i);
  assert.match(top.bullets.join(" "), /back in the chat/i);
});

test("the pull to refresh entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-pull-to-refresh");
  assert.ok(top, "the pull to refresh entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /pull/i);
  for (const tab of ["Now", "Events", "Circle", "You"]) assert.match(top.bullets.join(" "), new RegExp(`\\b${tab}\\b`));
});

test("the any emoji entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-any-emoji");
  assert.ok(top, "the any emoji entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /any emoji/i);
  assert.match(top.bullets.join(" "), /search/i);
});

test("the chat links and copy entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-18-chat-links-copy");
  assert.ok(top, "the chat links and copy entry is kept");
  assert.match(top.id, /^[a-z0-9-]{1,64}$/);
  assert.equal(top.date, "2026-11-18");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /link/i);
  assert.match(top.bullets.join(" "), /copy/i);
});

test("the always dark entry is kept, in plain words without an em dash", () => {
  const top = RAW.find((item) => item.id === "2026-11-17-always-dark");
  assert.ok(top, "the always dark entry is kept");
  assert.equal(top.date, "2026-11-17");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /dark/i);
  assert.match(top.bullets.join(" "), /desktop/i);
  assert.match(top.bullets.join(" "), /light mode/i);
});

test("the native feel part B entry is kept, in plain words without an em dash, and older entries are kept", () => {
  const top = RAW.find((item) => item.id === "2026-11-17-native-feel-2");
  assert.ok(top, "the native feel part B entry is kept");
  assert.equal(top.date, "2026-11-17");
  assert.ok(top.title.length <= 60);
  assert.ok(top.bullets.length >= 2 && top.bullets.length <= 4);
  for (const text of [top.title, ...top.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of top.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.match(top.bullets.join(" "), /sheets/i);
  assert.match(top.bullets.join(" "), /big title/i);
  assert.match(top.bullets.join(" "), /slide/i);
  const partA = RAW.find((item) => item.id === "2026-11-17-native-feel");
  assert.ok(partA, "the native feel part A entry is kept");
  assert.match(partA.bullets.join(" "), /tab bar/i);
  assert.match(partA.bullets.join(" "), /top/i);
  assert.match(partA.bullets.join(" "), /placeholder/i);
  const wero = RAW.find((item) => item.id === "2026-11-16-wero-email");
  assert.ok(wero, "the Wero email entry is kept");
  assert.match(wero.bullets.join(" "), /Wero/);
  assert.match(wero.bullets.join(" "), /copy/i);
  assert.ok(RAW.some((item) => item.id === "2026-11-15-email"), "the email entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-16-payment-link"), "the pay link entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-15-donate-accent"), "the tip entry is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-15-faster-loading"), "Faster loading is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-14-meet-the-goblin"), "Meet the Goblin is kept");
  assert.ok(RAW.some((item) => item.id === "2026-11-07-plan-another-day"), "older entries are kept");
});

test("/api/me carries whatsNewSeen and POST /api/me/whats-new stores it", async () => {
  await withApp(async ({ port, db }) => {
    const alex = await api(port, "POST", "/api/auth/start", { body: { email: testEmail(), name: "Alex" }, status: 201 });
    assert.equal(alex.user.whatsNewSeen, null);
    await api(port, "POST", "/api/circles", { token: alex.token, body: { name: "Friends" }, status: 201 });

    const fresh = await api(port, "GET", "/api/me", { token: alex.token });
    assert.equal(fresh.user.whatsNewSeen, null);

    const saved = await api(port, "POST", "/api/me/whats-new", {
      token: alex.token,
      body: { id: byId("2026-12-08-alerts-seen").id },
      status: 200,
    });
    assert.deepEqual(saved, { whatsNewSeen: byId("2026-12-08-alerts-seen").id });
    const after = await api(port, "GET", "/api/me", { token: alex.token });
    assert.equal(after.user.whatsNewSeen, byId("2026-12-08-alerts-seen").id);
    const row = db.prepare("SELECT whats_new_seen AS seen FROM users WHERE id = ?").get(alex.user.id) as { seen: string };
    assert.equal(row.seen, byId("2026-12-08-alerts-seen").id);

    // A second device of the same person signs in and already has it.
    const recovered = await api(port, "POST", "/api/auth/recover", { body: { token: alex.recoveryCode }, status: 200 });
    const other = await api(port, "GET", "/api/me", { token: recovered.token });
    assert.equal(other.user.whatsNewSeen, byId("2026-12-08-alerts-seen").id);

    for (const id of ["", "Has Caps", "a".repeat(65), "semi;colon", 42, null]) {
      const bad = await api(port, "POST", "/api/me/whats-new", { token: alex.token, body: { id }, status: 400 });
      assert.equal(bad.error, "id is required");
    }
    await api(port, "POST", "/api/me/whats-new", { body: { id: "x" }, status: 401 });
    assert.equal((await api(port, "GET", "/api/me", { token: alex.token })).user.whatsNewSeen, byId("2026-12-08-alerts-seen").id);
  });
});

test("whats-new.json is served as JSON", async () => {
  await withApp(async ({ port }) => {
    const response = await fetch(`http://127.0.0.1:${port}/whats-new.json`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    assert.deepEqual(await response.json(), RAW);
    assert.equal(response.headers.get("cache-control"), "no-cache");
  });
});

test("an older database gains the whats_new_seen column", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { openDb } = await import("../src/db.js");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hangry-wn-"));
  const file = path.join(dir, "old.db");
  try {
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      buzz_token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL
    )`);
    old.prepare("INSERT INTO users (id, name, token_hash, buzz_token, created_at) VALUES ('u1', 'Old', 'h', 'b', 1)").run();
    old.close();
    const db = openDb(file);
    const cols = (db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>).map((col) => col.name);
    assert.ok(cols.includes("whats_new_seen"));
    const row = db.prepare("SELECT whats_new_seen AS seen FROM users WHERE id = 'u1'").get() as { seen: string | null };
    assert.equal(row.seen, null);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name);
    assert.ok(tables.includes("feedback"));
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the mute by title entry is plain, within limits, and newest", () => {
  const entry = byId("2026-12-11-mute-by-title");
  assert.ok(entry, "the mute by title entry exists");
  assert.equal(entry.date, "2026-12-11");
  assert.ok(entry.title.length <= 60);
  assert.ok(entry.bullets.length >= 2 && entry.bullets.length <= 4);
  for (const text of [entry.title, ...entry.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of entry.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.ok(RAW.findIndex((item) => item.id === "2026-12-11-mute-by-title") < RAW.findIndex((item) => item.id === "2026-12-10-taco-activity"), "newest first");
});

test("the compact poll entry is plain, within limits, and above the taco gear entry", () => {
  const entry = byId("2026-12-11-compact-poll");
  assert.ok(entry, "the compact poll entry exists");
  assert.equal(entry.date, "2026-12-11");
  assert.ok(entry.title.length <= 60);
  assert.ok(entry.bullets.length >= 2 && entry.bullets.length <= 4);
  for (const text of [entry.title, ...entry.bullets]) assert.ok(!text.includes("\u2014"), text);
  for (const bullet of entry.bullets) assert.ok(bullet.length <= 140, bullet);
  assert.ok(RAW.findIndex((item) => item.id === "2026-12-11-compact-poll") < RAW.findIndex((item) => item.id === "2026-12-11-taco-gear"), "newest first");
});
