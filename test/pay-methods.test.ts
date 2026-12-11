import assert from "node:assert/strict";
import test from "node:test";
import { payMethods, paypalHandle, rowLine } from "../public/js/plans/pay-methods.js";

const LINK = "https://paypal.me/beafriend";

test("payMethods lists none, PayPal, Wero or both, never for yourself", () => {
  assert.deepEqual(payMethods({ id: "b", name: "Bea" }, "me"), []);
  assert.deepEqual(payMethods({ id: "b", paymentUrl: "http://paypal.me/x" }, "me"), []);
  assert.deepEqual(payMethods({ id: "b", paymentUrl: LINK }, "me").map((m) => m.kind), ["paypal"]);
  assert.deepEqual(payMethods({ id: "b", weroEmail: "b@x.de" }, "me").map((m) => m.kind), ["wero"]);
  const both = payMethods({ id: "b", paymentUrl: LINK, weroEmail: "b@x.de" }, "me");
  assert.deepEqual(both.map((m) => [m.tag, m.handle]), [["PayPal", "paypal.me/beafriend"], ["Wero", "b@x.de"]]);
  assert.deepEqual(payMethods({ id: "me", paymentUrl: LINK, weroEmail: "b@x.de" }, "me"), []);
  assert.deepEqual(payMethods(null, "me"), []);
});

test("paypalHandle shortens paypal.me and paypal.com/paypalme links", () => {
  assert.equal(paypalHandle(LINK), "paypal.me/beafriend");
  assert.equal(paypalHandle("https://www.paypal.com/paypalme/bea/"), "paypal.me/bea");
});

test("rowLine joins the non-empty parts with a middle dot on one line", () => {
  assert.equal(rowLine("Marius is in", "Free until 15:00", ""), "Marius is in · Free until 15:00");
  assert.equal(rowLine("", "", ""), "");
  assert.ok(!rowLine("a", "b").includes("\n"));
});
