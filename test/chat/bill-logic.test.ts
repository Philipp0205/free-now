import assert from "node:assert/strict";
import test from "node:test";
import { billPayload, draftFromScan, draftTotal, formatMoney, newBillDraft, parseEuros, showMismatch, stillOwed } from "../../public/js/chat/bill-logic.js";
import { billMismatchText } from "../../public/js/chat/bill-copy.js";

test("parseEuros takes a comma or a dot and refuses anything else", () => {
  assert.equal(parseEuros("12,5"), 1250);
  assert.equal(parseEuros("12.50"), 1250);
  assert.equal(parseEuros(" €7 "), 700);
  for (const bad of ["", "0", "0,00", "abc", "1.234", "-3", "10000000"]) assert.equal(parseEuros(bad), null, bad);
  assert.equal(formatMoney(8450), "€84.50");
  assert.equal(formatMoney(5, "USD"), "USD 0.05");
});

test("a draft becomes a payload only when every filled line is valid", () => {
  const draft = { ...newBillDraft(false), items: [{ name: "Ramen", amount: "12,50" }, { name: "", amount: "" }], tip: "1" };
  assert.deepEqual(billPayload(draft, ["a", "b"]), {
    mode: "even",
    items: [{ name: "Ramen", amountCents: 1250 }],
    tipCents: 100,
    currency: "EUR",
    people: ["a", "b"],
  });
  assert.equal(draftTotal(draft), 1350);
  assert.equal(billPayload({ ...draft, skip: ["a", "b"] }, ["a", "b"]), null, "nobody ticked");
  assert.equal(billPayload({ ...draft, items: [{ name: "x", amount: "oops" }] }, ["a"]), null);
  assert.equal(billPayload({ ...draft, tip: "x" }, ["a"]), null);
  assert.deepEqual(billPayload({ ...draft, mode: "items", skip: ["a"] }, ["a", "b"])?.people, ["a", "b"]);
});

test("the mismatch hint follows the lines and clears once they match the scanned total", () => {
  const draft = { ...newBillDraft(true), items: [{ name: "a", amount: "10" }], scanTotal: 1100 };
  assert.equal(showMismatch(draft), true);
  assert.equal(showMismatch({ ...draft, tip: "1" }), false);
  assert.equal(showMismatch({ ...draft, scanTotal: null }), false);
});

test("stillOwed leaves out the poster and anyone paid", () => {
  const bill = { payer: { id: "p" }, shares: [{ id: "p", cents: 500, paid: true }, { id: "a", cents: 300, paid: false }, { id: "b", cents: 200, paid: true }] };
  assert.equal(stillOwed(bill), 300);
});

test("a scan that adds up still warns once the lines are edited away from the printed total", () => {
  const scan = { items: [{ name: "Beer", amountCents: 450 }], tipCents: 50, currency: "EUR", totalCents: 500, mismatch: false };
  const draft = draftFromScan(newBillDraft(true), scan);
  assert.equal(showMismatch(draft), false);
  assert.equal(showMismatch({ ...draft, items: [...draft.items, { name: "Espresso", amount: "2,80" }] }), true);
});

test("the mismatch hint names the printed total and what the lines add up to", () => {
  assert.equal(billMismatchText(formatMoney(6720), formatMoney(7220)), "The receipt says €67.20, these lines add up to €72.20. Check the amounts.");
  assert.equal(billMismatchText(formatMoney(6720, "USD"), formatMoney(7220, "USD")), "The receipt says USD 67.20, these lines add up to USD 72.20. Check the amounts.");
});
