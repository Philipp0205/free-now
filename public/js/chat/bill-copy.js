/** Copy for splitting a bill in event chats. The bill logic and views read these lines and never spell them out. */

export const BILL_START_LABEL = "Split bill";
export const BILL_SHEET_TITLE = "Split bill";
export const BILL_HELP_START = "Post a bill and split it, or let everyone pick their own items.";
export const BILL_SCAN_LABEL = "Take or choose a photo";
export const BILL_MANUAL_LABEL = "Enter by hand";
export const BILL_SCANNING = "Reading the bill...";
export const BILL_SCAN_PREPARING = "Preparing the photo...";
export const BILL_REVIEW_HELP = "Check each line. Amounts are in euros.";
export const BILL_ITEM_NAME = "name";
export const BILL_ITEM_AMOUNT = "amount";
export const BILL_NAME_PLACEHOLDER = "Item";
export const BILL_AMOUNT_PLACEHOLDER = "0,00";
export const BILL_ITEM_WORD = "Item";
export const BILL_ADD_ITEM = "Add item";
export const BILL_REMOVE_ITEM = "Remove item";
export const BILL_TIP_LABEL = "Tip";
export const BILL_TOTAL_LABEL = "Total";
/** "The receipt says €67.20, these lines add up to €72.20. Check the amounts." */
export const billMismatchText = (receipt, lines) => `The receipt says ${receipt}, these lines add up to ${lines}. Check the amounts.`;
export const BILL_MODE_EVEN = "Split evenly";
export const BILL_MODE_ITEMS = "Assign items";
export const BILL_MODE_LABEL = "How to split";
export const BILL_MODE_ITEMS_HELP = "Everyone going picks what they had.";
export const BILL_WHO_LABEL = "Split between";
export const BILL_CANCEL = "Cancel";
export const BILL_POST = "Post bill";
export const BILL_POSTING = "Posting...";
export const BILL_POST_FAILED = "Couldn't post that bill. Try again.";
export const BILL_OFFLINE = "You're offline. Try again in a moment.";
export const BILL_SCAN_FAILED = "Could not read that bill. Enter it by hand.";
export const BILL_ACT_FAILED = "Couldn't save that. Try again.";
export const BILL_ACT_GONE = "You can't change this bill anymore.";

export const BILL_TITLE_WORD = "Bill";
export const BILL_TIP_ROW = "Tip";
export const BILL_UNASSIGNED = "Not assigned yet";
export const BILL_PAID = "Paid";
export const BILL_MARK_PAID = "Mark paid";
export const BILL_ASSIGN_PLACEHOLDER = "Assign...";
export const BILL_OWED_TO_YOU = "Still owed to you";

/** "Bill · €84.50". */
export const billTitleText = (amount) => `${BILL_TITLE_WORD} · ${amount}`;
/** "You owe Alex €21.30". */
export const billOweText = (name, amount) => `You owe ${name} ${amount}`;
export const billPayPalText = (amount) => `Pay ${amount} with PayPal`;
export const billWeroText = (amount, name) => `Send ${amount} to ${name} with Wero.`;
export const billAssignLabel = (item) => `Assign ${item} to`;
export const billPaidLabel = (name) => `${BILL_MARK_PAID}: ${name}`;
