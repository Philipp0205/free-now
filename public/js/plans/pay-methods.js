/** Short display form of a paypal.me link, like "paypal.me/beafriend". */
export function paypalHandle(url) {
  const path = new URL(url).pathname.replace(/^\/paypalme\//i, "/").replace(/\/+$/, "");
  return `paypal.me${path}`;
}

/** Build the same amount link as the server, or leave invalid stored links unchanged. */
export function paypalAmountLink(stored, cents) {
  if (typeof stored !== "string" || !Number.isInteger(cents) || cents < 1) return stored;
  let url;
  try {
    url = new URL(stored);
  } catch {
    return stored;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return stored;
  const parts = url.pathname.split("/").filter(Boolean);
  const handle = ["paypal.me", "www.paypal.me"].includes(url.hostname)
    ? parts[0]
    : url.hostname === "www.paypal.com" && parts[0]?.toLowerCase() === "paypalme" ? parts[1] : null;
  if (!handle || !/^[A-Za-z0-9]{1,20}$/.test(handle)) return stored;
  return `https://www.paypal.me/${handle}/${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}EUR`;
}

/** The ways to pay another person: PayPal (https link) and Wero (email). Empty for yourself or without either. */
export function payMethods(person, meId, payment) {
  if (!person || person.id === meId) return [];
  const methods = [];
  const url = person.paymentUrl;
  if (typeof url === "string" && url.startsWith("https://")) {
    const href = payment?.collector?.id === person.id ? paypalAmountLink(url, payment.priceCents) : url;
    methods.push({ kind: "paypal", tag: "PayPal", handle: paypalHandle(url), url: href });
  }
  const email = person.weroEmail;
  if (typeof email === "string" && email) methods.push({ kind: "wero", tag: "Wero", handle: email, email });
  return methods;
}

/** The text parts of one list row on a single line, joined with a middle dot. */
export function rowLine(...parts) {
  return parts.filter(Boolean).join(" · ");
}
