/** Copy for the WhatsApp sync of an event chat. */

export const WA_BUTTON_LABEL = "WhatsApp sync";
export const WA_SHEET_TITLE = "Sync with WhatsApp";
export const WA_SHEET_HELP = "Pick a WhatsApp group. Everyone in this chat will see that it is mirrored, and every message is sent.";
export const WA_CANCEL = "Cancel";
export const WA_STOP = "Stop sync";
export const WA_FAILED = "Couldn't update WhatsApp sync. Try again.";

/** The permanent banner text above the thread. */
export function waBannerText(group) {
  return `dieser chat wird in die whatsapp-gruppe ${group} gespiegelt`;
}
