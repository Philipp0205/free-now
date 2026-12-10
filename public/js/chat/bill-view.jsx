import { ICONS, weroEntry } from "../lib.js";
import { chatBill, chatMeId, chatThread } from "../chat-store.js";
import {
  BILL_ADD_ITEM,
  BILL_AMOUNT_PLACEHOLDER,
  BILL_ASSIGN_PLACEHOLDER,
  BILL_CANCEL,
  BILL_HELP_START,
  BILL_ITEM_AMOUNT,
  BILL_ITEM_NAME,
  BILL_ITEM_WORD,
  BILL_MANUAL_LABEL,
  BILL_MARK_PAID,
  billMismatchText,
  BILL_MODE_EVEN,
  BILL_MODE_ITEMS,
  BILL_MODE_ITEMS_HELP,
  BILL_MODE_LABEL,
  BILL_NAME_PLACEHOLDER,
  BILL_OWED_TO_YOU,
  BILL_PAID,
  BILL_POST,
  BILL_POSTING,
  BILL_REMOVE_ITEM,
  BILL_REVIEW_HELP,
  BILL_SCAN_LABEL,
  BILL_SHEET_TITLE,
  BILL_TIP_LABEL,
  BILL_TIP_ROW,
  BILL_TOTAL_LABEL,
  BILL_UNASSIGNED,
  BILL_WHO_LABEL,
  billAssignLabel,
  billOweText,
  billPaidLabel,
  billPayPalText,
  billTitleText,
  billWeroText,
} from "./bill-copy.js";
import { billPayload, draftTotal, formatMoney, showMismatch, stillOwed } from "./bill-logic.js";

const keepFocus = (event) => event.preventDefault();

/** A DOM node from the shared Wero helper, put into the Preact tree. */
function mountNode(make) {
  return (node) => {
    if (!node) return;
    node.replaceChildren();
    const child = make();
    if (child) node.append(child);
  };
}

/** The bill as it reads in the thread: title, items, per-person totals, and what you owe or are owed. */
export function BillBody({ message, live, A }) {
  const bill = message.bill;
  const money = (cents) => formatMoney(cents, bill.currency);
  const assignMode = bill.mode === "items";
  return (
    <div class="chat-bill" role="group" aria-label={billTitleText(money(bill.totalCents))}>
      <p class="chat-bill-title">{billTitleText(money(bill.totalCents))}</p>
      <ul class="chat-bill-items">
        {bill.items.map((item) => (
          <BillItem key={item.index} message={message} item={item} money={money} assignMode={assignMode} live={live} A={A} />
        ))}
        {bill.tipCents > 0 ? (
          <li class="chat-bill-row chat-bill-tip"><span>{BILL_TIP_ROW}</span><span>{money(bill.tipCents)}</span></li>
        ) : null}
      </ul>
      <BillShares message={message} money={money} live={live} A={A} />
      {bill.unassignedCents > 0 ? <p class="chat-bill-unassigned">{BILL_UNASSIGNED}: {money(bill.unassignedCents)}</p> : null}
      <BillPay message={message} money={money} />
    </div>
  );
}

function BillItem({ message, item, money, assignMode, live, A }) {
  const poster = message.mine;
  if (!assignMode) {
    return <li class="chat-bill-row"><span class="chat-bill-name">{item.name}</span><span>{money(item.amountCents)}</span></li>;
  }
  return (
    <li class={item.mine ? "chat-bill-item mine" : "chat-bill-item"}>
      <button
        class="chat-bill-pick"
        type="button"
        aria-pressed={item.mine ? "true" : "false"}
        disabled={!live || !message.bill.mine}
        onClick={() => { if (!A.pressConsumed()) void A.claimBillItem(message, item.index); }}
      >
        <span class="chat-bill-name">{item.name}</span>
        <span class="chat-bill-amount">{money(item.amountCents)}</span>
      </button>
      {item.claimers.length || (poster && live) ? (
        <div class="chat-bill-meta">
          {item.claimers.length ? <p class="chat-bill-who">{item.claimers.map((person) => person.name).join(", ")}</p> : <span />}
          {poster && live ? <AssignPicker message={message} item={item} A={A} /> : null}
        </div>
      ) : null}
    </li>
  );
}

/** The poster's control to hand an item to someone (or take it away again): one select per item. */
function AssignPicker({ message, item, A }) {
  return (
    <select
      class="chat-bill-assign"
      aria-label={billAssignLabel(item.name)}
      value=""
      onChange={(event) => {
        const id = event.target.value;
        event.target.value = "";
        if (id) void A.claimBillItem(message, item.index, id);
      }}
    >
      <option value="">{BILL_ASSIGN_PLACEHOLDER}</option>
      {message.bill.shares.map((share) => (
        <option key={share.id} value={share.id}>{item.claimers.some((person) => person.id === share.id) ? `${share.name} (remove)` : share.name}</option>
      ))}
    </select>
  );
}

/** Each person's total. The poster gets a Mark paid toggle per person who owes. */
function BillShares({ message, money, live, A }) {
  const bill = message.bill;
  return (
    <ul class="chat-bill-shares" aria-label="Totals per person">
      {bill.shares.map((share) => {
        const owes = share.id !== bill.payer.id;
        return (
          <li class="chat-bill-row" key={share.id}>
            <span class="chat-bill-name">{share.name}</span>
            <span class="chat-bill-amount">{money(share.cents)}</span>
            {message.mine && owes ? (
              <button
                class="chat-bill-paid"
                type="button"
                aria-pressed={share.paid ? "true" : "false"}
                aria-label={billPaidLabel(share.name)}
                disabled={!live}
                onClick={() => { void A.markBillPaid(message, share.id, !share.paid); }}
              >{share.paid ? BILL_PAID : BILL_MARK_PAID}</button>
            ) : owes && share.paid ? <span class="chat-bill-state">{BILL_PAID}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** For a person in the bill: what they owe and how to pay. For the poster: what is still owed to them. */
function BillPay({ message, money }) {
  const bill = message.bill;
  if (message.mine) {
    const owed = stillOwed(bill);
    return owed > 0 ? <p class="chat-bill-owe">{BILL_OWED_TO_YOU}: {money(owed)}</p> : null;
  }
  if (!bill.mine || bill.mine.cents === 0) return null;
  const amount = money(bill.mine.cents);
  const payer = bill.payer;
  const paypal = typeof payer.paypalUrl === "string" && payer.paypalUrl.startsWith("https://www.paypal.me/");
  return (
    <div class="chat-bill-pay">
      <p class="chat-bill-owe">{billOweText(payer.name, amount)}</p>
      {bill.mine.paid ? <p class="chat-bill-state">{BILL_PAID}</p> : null}
      {!bill.mine.paid && paypal ? (
        <a class="btn pay-paypal" href={payer.paypalUrl} target="_blank" rel="noopener noreferrer" aria-label={billPayPalText(amount)}>{billPayPalText(amount)}</a>
      ) : null}
      {!bill.mine.paid && payer.weroEmail ? (
        <div class="pay-wero">
          <div ref={mountNode(() => weroEntry({ id: payer.id, name: payer.name, weroEmail: payer.weroEmail }, "wero-entry full"))} />
          <p class="help">{billWeroText(amount, payer.name)}</p>
        </div>
      ) : null}
    </div>
  );
}

/** The split-bill sheet: start (photo or by hand), then the editable review with the mode, people and Post. */
export function BillSheet({ A }) {
  const draft = chatBill.value;
  if (!draft) return null;
  const going = chatThread.value.thread?.going || [];
  const scanning = Boolean(draft.busy) && draft.busy !== "post";
  const ready = Boolean(billPayload(draft, going)) && !draft.busy;
  return (
    <>
      <button class="scrim gif-scrim" type="button" aria-label={BILL_CANCEL} onClick={() => A.closeBill()} />
      <form class="sheet gif-sheet bill-sheet" role="dialog" aria-modal="true" aria-label={BILL_SHEET_TITLE} onSubmit={(event) => A.submitBill(event)}>
        <div class="sheet-head">
          <div class="grabber" />
          <div class="sheet-intro">
            <h2>{BILL_SHEET_TITLE}</h2>
            <p class="help">{draft.step === "start" ? BILL_HELP_START : BILL_REVIEW_HELP}</p>
          </div>
        </div>
        <div class="sheet-scroll bill-scroll">
          {scanning ? <p class="help bill-busy" role="status">{draft.busy}</p> : null}
          {draft.step === "start" && !scanning ? <BillStart draft={draft} A={A} /> : null}
          {draft.step === "review" && !scanning ? <BillReview draft={draft} going={going} A={A} /> : null}
          {draft.message ? <p class="help bill-note" role="alert">{draft.message}</p> : null}
        </div>
        <div class="sheet-dock bill-dock">
          <button class="btn ghost" type="button" onMouseDown={keepFocus} onClick={() => A.closeBill()}>{BILL_CANCEL}</button>
          {draft.step === "review" ? (
            <button class="btn bill-post" type="submit" disabled={!ready}>{draft.busy === "post" ? BILL_POSTING : BILL_POST}</button>
          ) : null}
        </div>
      </form>
    </>
  );
}

function BillStart({ draft, A }) {
  return (
    <>
      {draft.scan ? (
        <>
          <input
            id="bill-photo-file"
            class="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            tabindex="-1"
            aria-hidden="true"
            onChange={(event) => { void A.onBillPhotoPicked(event); }}
          />
          <button class="btn bill-scan" type="button" onClick={() => document.getElementById("bill-photo-file")?.click()}>{BILL_SCAN_LABEL}</button>
        </>
      ) : null}
      <button class={draft.scan ? "btn ghost bill-manual" : "btn bill-manual"} type="button" onClick={() => A.enterBillByHand()}>{BILL_MANUAL_LABEL}</button>
    </>
  );
}

function BillReview({ draft, going, A }) {
  const people = (chatThread.value.thread?.participants || []).filter((person) => going.includes(person.id));
  return (
    <>
      {draft.items.map((item, index) => (
        <div class="bill-row" key={index}>
          <input
            class="sheet-control bill-name-input"
            type="text"
            maxlength="80"
            autocomplete="off"
            aria-label={`${BILL_ITEM_WORD} ${index + 1} ${BILL_ITEM_NAME}`}
            placeholder={BILL_NAME_PLACEHOLDER}
            value={item.name}
            onInput={(event) => A.editBillItem(index, { name: event.target.value })}
          />
          <input
            class="sheet-control bill-amount-input"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            aria-label={`${BILL_ITEM_WORD} ${index + 1} ${BILL_ITEM_AMOUNT}`}
            placeholder={BILL_AMOUNT_PLACEHOLDER}
            value={item.amount}
            onInput={(event) => A.editBillItem(index, { amount: event.target.value })}
          />
          {draft.items.length > 1 ? (
            <button class="bill-remove" type="button" aria-label={`${BILL_REMOVE_ITEM} ${index + 1}`} onClick={() => A.removeBillLine(index)}>
              <span class="icon" dangerouslySetInnerHTML={{ __html: ICONS.close }} />
            </button>
          ) : null}
        </div>
      ))}
      <button class="text-btn bill-add" type="button" onClick={() => A.addBillLine()}>{BILL_ADD_ITEM}</button>
      <label class="sheet-label" for="bill-tip">{BILL_TIP_LABEL}</label>
      <input id="bill-tip" class="sheet-control" type="text" inputmode="decimal" autocomplete="off" placeholder={BILL_AMOUNT_PLACEHOLDER} value={draft.tip} onInput={(event) => A.editBillTip(event.target.value)} />
      <p class="bill-total">{BILL_TOTAL_LABEL}: <strong>{formatMoney(draftTotal(draft), draft.currency)}</strong></p>
      {showMismatch(draft) ? <p class="help bill-mismatch" role="status">{billMismatchText(formatMoney(draft.scanTotal, draft.currency), formatMoney(draftTotal(draft), draft.currency))}</p> : null}
      <BillMode draft={draft} people={people} A={A} />
    </>
  );
}

function BillMode({ draft, people, A }) {
  return (
    <>
      <div class="bill-modes" role="group" aria-label={BILL_MODE_LABEL}>
        <button class="btn ghost" type="button" aria-pressed={draft.mode === "even" ? "true" : "false"} onClick={() => A.setBillMode("even")}>{BILL_MODE_EVEN}</button>
        <button class="btn ghost" type="button" aria-pressed={draft.mode === "items" ? "true" : "false"} onClick={() => A.setBillMode("items")}>{BILL_MODE_ITEMS}</button>
      </div>
      {draft.mode === "items" ? <p class="help">{BILL_MODE_ITEMS_HELP}</p> : (
        <fieldset class="bill-who">
          <legend class="sheet-label">{BILL_WHO_LABEL}</legend>
          {people.map((person) => (
            <label class="bill-who-row" key={person.id}>
              <input type="checkbox" checked={!draft.skip.includes(person.id)} onChange={() => A.toggleBillWho(person.id)} />
              <span>{person.id === chatMeId.value ? `${person.name} (you)` : person.name}</span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
