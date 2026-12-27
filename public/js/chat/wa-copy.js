/** Copy for the WhatsApp sync of an event chat. */

export const WA_BUTTON_LABEL = "WhatsApp sync";
export const WA_SHEET_TITLE = "Sync with WhatsApp";
export const WA_SHEET_HELP = "Pick a WhatsApp group. Messages are only sent for people who approve.";
export const WA_CANCEL = "Cancel";
export const WA_APPROVE = "Approve";
export const WA_DECLINE = "Decline";
export const WA_REVOKE = "Revoke";
export const WA_STOP = "Stop sync";
export const WA_APPROVED_BADGE = "You approved";
export const WA_DECLINED_BADGE = "You declined";
export const WA_REVOKED_BADGE = "You revoked";
export const WA_APPROVED_BY = "Approved by";
export const WA_NOBODY = "Nobody yet";
export const WA_FAILED = "Couldn't update WhatsApp sync. Try again.";

/** The consent card's lead line. */
export function waCardText(proposer, group) {
  return `${proposer} wants to sync this chat with the WhatsApp group '${group}'. Your messages are only sent if you approve.`;
}

/** The viewer's own status badge, or "" before they decide. */
export function waBadge(consent) {
  return consent === "approved" ? WA_APPROVED_BADGE : consent === "declined" ? WA_DECLINED_BADGE : consent === "revoked" ? WA_REVOKED_BADGE : "";
}
