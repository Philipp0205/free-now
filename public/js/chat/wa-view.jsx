import { waSheet, closeWaSheet, openWaSheet, proposeWa, setWaConsent, stopWa } from "./wa-actions.js";
import {
  WA_APPROVE,
  WA_APPROVED_BY,
  WA_BUTTON_LABEL,
  WA_CANCEL,
  WA_DECLINE,
  WA_NOBODY,
  WA_REVOKE,
  WA_SHEET_HELP,
  WA_SHEET_TITLE,
  WA_STOP,
  waBadge,
  waCardText,
} from "./wa-copy.js";

/** True for an event chat with WhatsApp groups to pick from and no active link. */
export function canProposeWa(thread) {
  const sync = thread?.waSync;
  return Boolean(sync && sync.hasWaGroups && !sync.link);
}

/** Header entry that opens the propose sheet. */
export function WaButton({ thread }) {
  if (!canProposeWa(thread)) return null;
  return (
    <button class="text-btn chat-wa" type="button" onClick={() => { void openWaSheet(); }}>{WA_BUTTON_LABEL}</button>
  );
}

/** The consent card pinned above the thread while a link is active. */
export function WaCard({ thread }) {
  const link = thread?.waSync?.link;
  if (!link) return null;
  const mine = link.myConsent;
  const names = link.approvedUsers.map((user) => user.name).join(", ") || WA_NOBODY;
  return (
    <section class="wa-card" aria-label={WA_BUTTON_LABEL}>
      <p class="wa-card-text">{waCardText(link.requestedByName, link.waGroupName)}</p>
      <p class="wa-card-who">{`${WA_APPROVED_BY}: ${names}`}</p>
      <div class="wa-card-actions">
        {mine ? <span class={`wa-badge wa-badge-${mine}`}>{waBadge(mine)}</span> : null}
        {mine === "approved" ? (
          <button class="btn ghost" type="button" onClick={() => { void setWaConsent(link.id, "revoked"); }}>{WA_REVOKE}</button>
        ) : (
          <button class="btn" type="button" onClick={() => { void setWaConsent(link.id, "approved"); }}>{WA_APPROVE}</button>
        )}
        {mine == null ? <button class="btn ghost" type="button" onClick={() => { void setWaConsent(link.id, "declined"); }}>{WA_DECLINE}</button> : null}
        <button class="text-btn wa-stop" type="button" onClick={() => { void stopWa(link.id); }}>{WA_STOP}</button>
      </div>
    </section>
  );
}

/** The sheet listing WhatsApp groups to propose syncing with. */
export function WaSheet() {
  const sheet = waSheet.value;
  if (!sheet) return null;
  return (
    <>
      <button class="scrim gif-scrim" type="button" aria-label={WA_CANCEL} onClick={() => closeWaSheet()} />
      <div class="sheet gif-sheet wa-sheet" role="dialog" aria-modal="true" aria-label={WA_SHEET_TITLE}>
        <div class="sheet-head">
          <div class="grabber" />
          <div class="sheet-intro">
            <h2>{WA_SHEET_TITLE}</h2>
            <p class="help">{WA_SHEET_HELP}</p>
          </div>
        </div>
        <div class="sheet-scroll wa-groups">
          {sheet.groups.map((group) => (
            <button class="btn ghost wa-group" type="button" disabled={sheet.busy} key={group.id} onClick={() => { void proposeWa(group.id); }}>{group.name}</button>
          ))}
          {sheet.error ? <p class="help" role="alert">{sheet.error}</p> : null}
        </div>
        <div class="sheet-dock">
          <button class="btn ghost" type="button" onClick={() => closeWaSheet()}>{WA_CANCEL}</button>
        </div>
      </div>
    </>
  );
}
