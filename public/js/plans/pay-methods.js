/** Short display form of a paypal.me link, like "paypal.me/beafriend". */
export function paypalHandle(url) {
  const path = new URL(url).pathname.replace(/^\/paypalme\//i, "/").replace(/\/+$/, "");
  return `paypal.me${path}`;
}

/** The ways to pay another person: PayPal (https link) and Wero (email). Empty for yourself or without either. */
export function payMethods(person, meId) {
  if (!person || person.id === meId) return [];
  const methods = [];
  const url = person.paymentUrl;
  if (typeof url === "string" && url.startsWith("https://")) methods.push({ kind: "paypal", tag: "PayPal", handle: paypalHandle(url), url });
  const email = person.weroEmail;
  if (typeof email === "string" && email) methods.push({ kind: "wero", tag: "Wero", handle: email, email });
  return methods;
}

/** The text parts of one list row on a single line, joined with a middle dot. */
export function rowLine(...parts) {
  return parts.filter(Boolean).join(" · ");
}
