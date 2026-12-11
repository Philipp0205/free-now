// What the mascot remembers between renders: the last snapshot, which events already got a dance, and the sad spell.
import { state } from "../state.js";
import { playRsvpTaco } from "../plans/rsvp-taco.js";
import { celebrateKeys, lostKeys } from "./mascot-events.js";
import { heatReason, moodOfReason, moodReason } from "./mascot-mood.js";
import { tacoLevel } from "./taco-gear.js";
import { MOOD_TEXT } from "./mascot-copy.js";
import { nowButton, pulse } from "./mascot-fx.js";

const SAD_MS = 90_000;
const DANCE_MS = 2000;
const MOODS = Object.keys(MOOD_TEXT);
let previous = null;
let sadUntil = 0;
const celebrated = new Set();

/** The reason behind the mood right now: "sad" while its spell lasts, else from the data on screen. */
export function currentReason(now = Date.now()) {
  if (now < sadUntil) return "sad";
  return heatReason(moodReason({ me: state.me, plans: state.plans, socials: state.socials, now }), tacoLevel(state.me?.circle?.heat));
}

/** The mood right now: sad while its spell lasts, else from the data on screen. */
export const currentMood = (now = Date.now()) => moodOfReason(currentReason(now));

/** Set the mood-* class and the spoken description on a button. */
export function applyMood(btn) {
  const mood = currentMood();
  btn.classList.remove(...MOODS.map((name) => `mood-${name}`));
  btn.classList.add(`mood-${mood}`);
  btn.setAttribute("aria-description", MOOD_TEXT[mood]);
}

/** Dance and confetti for an event that just became fully answered. */
function celebrate() {
  pulse("dance", DANCE_MS);
  const btn = nowButton();
  if (btn) playRsvpTaco(btn.getBoundingClientRect(), "in");
}

/** Called when fresh plans and socials were applied: look for a celebration or a loss against the last snapshot. */
export function noteMascot() {
  const uid = state.me?.user?.id;
  if (!uid) return;
  const next = { circleId: state.circleId, plans: state.plans, socials: state.socials, recentPlans: state.recentPlans, recentSocials: state.recentSocials };
  const now = Date.now();
  if (lostKeys(previous, next, uid, now).length) {
    sadUntil = now + SAD_MS;
    setTimeout(() => { const btn = nowButton(); if (btn) applyMood(btn); }, SAD_MS + 50);
  }
  const fresh = celebrateKeys(previous, next, uid).filter((key) => !celebrated.has(key));
  fresh.forEach((key) => celebrated.add(key));
  if (fresh.length) celebrate();
  previous = next;
}
