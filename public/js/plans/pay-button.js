import { copyText, el, icon } from "../lib.js";
import { state } from "../state.js";
import { PAY_COPY } from "./pay-button-copy.js";
import { payMethods } from "./pay-methods.js";

let openMenu = null;

/** Closes the pay menu (if any), removes it from the body and its listeners, and optionally focuses the icon again. */
function closePayMenu(refocus = false) {
  if (!openMenu) return;
  const { menu, trigger, stop } = openMenu;
  openMenu = null;
  stop();
  menu.remove();
  trigger.setAttribute("aria-expanded", "false");
  if (refocus && trigger.isConnected) trigger.focus();
}

/** One menu item for a method: the tag and handle, then the same action as the single-method icon. */
function menuItem(method) {
  const kids = [el("span", { class: "wero-tag", text: method.tag }), el("span", { class: "wero-email", text: method.handle }),
    el("span", { class: "pay-item-action", "aria-hidden": "true", text: PAY_COPY.action[method.kind] })];
  if (method.kind === "paypal") {
    return el("a", {
      class: "pay-item", role: "menuitem", href: method.url, target: "_blank", rel: "noopener noreferrer",
      onclick: () => closePayMenu(true),
    }, kids);
  }
  return el("button", {
    class: "pay-item", type: "button", role: "menuitem",
    onclick: () => { closePayMenu(true); void copyText(method.email, PAY_COPY.copied); },
  }, kids);
}

/** Puts the menu on the body, fixed under (or above) the icon, right aligned and inside the viewport. */
function placeMenu(menu, trigger) {
  const rect = trigger.getBoundingClientRect();
  // Right edge lines up with the row's edge, so the menu also covers the remove icon beside it.
  const rowRight = (trigger.closest(".guest-row, .member-row, .member-sheet-title") || trigger).getBoundingClientRect().right;
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const left = Math.max(8, Math.min(rowRight - width, window.innerWidth - width - 8));
  const below = rect.bottom + 4;
  const top = below + height > window.innerHeight - 8 && rect.top - 4 - height >= 8 ? rect.top - 4 - height : below;
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(8, top)}px`;
}

/** Listeners that close the menu: outside tap, Escape (only the menu), a scroll that moves the icon, resize, and the row going away. */
function watchMenu(menu, trigger) {
  const close = () => closePayMenu();
  const outside = (event) => { if (!menu.contains(event.target) && !trigger.contains(event.target)) close(); };
  const escape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closePayMenu(true);
  };
  // Only a scroll that moves the icon closes the menu; a scroll elsewhere (a toast, a focus scroll) leaves it open.
  const top = trigger.getBoundingClientRect().top;
  const scrolled = () => { if (!trigger.isConnected || Math.abs(trigger.getBoundingClientRect().top - top) > 1) close(); };
  const gone = new MutationObserver(() => { if (!trigger.isConnected) close(); });
  gone.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("keydown", escape, true);
  window.addEventListener("scroll", scrolled, true);
  window.addEventListener("resize", close);
  return () => {
    gone.disconnect();
    window.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("keydown", escape, true);
    window.removeEventListener("scroll", scrolled, true);
    window.removeEventListener("resize", close);
  };
}

function showMenu(trigger, person, methods) {
  closePayMenu();
  const menu = el("div", { class: "pay-menu", role: "menu", "aria-label": PAY_COPY.menuLabel(person.name) }, methods.map(menuItem));
  document.body.append(menu);
  placeMenu(menu, trigger);
  trigger.setAttribute("aria-expanded", "true");
  openMenu = { menu, trigger, stop: watchMenu(menu, trigger) };
  menu.querySelector(".pay-item")?.focus({ preventScroll: true });
}

/** The pay icon for a list row: a link (PayPal only), a copy button (Wero only) or a menu button (both). Null without methods. */
export function payButton(person, payment) {
  const methods = payMethods(person, state.me?.user?.id, payment);
  if (!methods.length) return null;
  const label = PAY_COPY.pay(person.name);
  const attrs = { class: "icon-btn pay-btn", "aria-label": label, title: label };
  if (methods.length === 2) {
    const button = el("button", {
      ...attrs, type: "button", "aria-haspopup": "menu", "aria-expanded": "false",
      onclick: () => (openMenu?.trigger === button ? closePayMenu(true) : showMenu(button, person, methods)),
    }, [icon("wallet")]);
    return button;
  }
  const [method] = methods;
  if (method.kind === "paypal") {
    return el("a", { ...attrs, href: method.url, target: "_blank", rel: "noopener noreferrer" }, [icon("wallet")]);
  }
  return el("button", { ...attrs, type: "button", onclick: () => { void copyText(method.email, PAY_COPY.copied); } }, [icon("wallet")]);
}

/** The remove icon for a guest row. */
export function removeButton(person, onRemove) {
  const label = PAY_COPY.remove(person.name);
  return el("button", { class: "icon-btn remove-btn", type: "button", "aria-label": label, title: label, onclick: onRemove }, [icon("close")]);
}
