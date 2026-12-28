import { waSheet, closeWaSheet, openWaSheet, proposeWa, stopWa } from "./wa-actions.js";
import { WA_BUTTON_LABEL, WA_CANCEL, WA_SHEET_HELP, WA_SHEET_TITLE, WA_STOP, waBannerText } from "./wa-copy.js";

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

/** The permanent banner pinned above the thread while a link is active. */
export function WaCard({ thread }) {
  const link = thread?.waSync?.link;
  if (!link) return null;
  return (
    <section class="wa-card" aria-label={WA_BUTTON_LABEL}>
      <p class="wa-card-text">{waBannerText(link.waGroupName)}</p>
      <button class="text-btn wa-stop" type="button" onClick={() => { void stopWa(link.id); }}>{WA_STOP}</button>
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
