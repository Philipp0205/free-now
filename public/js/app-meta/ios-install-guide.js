import { ICONS, el } from "../lib.js";
import { render } from "../render.js";
import { state } from "../state.js";
import { IOS_INSTALL_COPY } from "./ios-install-copy.js";

const CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.25" stroke="currentColor" stroke-width="1.8"/><path d="m8.3 12.3 2.6 2.6 4.9-5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ARROW_ICON = '<svg viewBox="0 0 24 40" fill="none" aria-hidden="true"><path d="M12 4v30M3 25l9 10 9-10" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** iPad Safari puts Share at the top right; iPhone Safari at the bottom centre. */
export function isIpad() {
  return /iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
}

export function openIosInstallGuide() {
  state.installSteps = false;
  state.iosInstallGuide = true;
  render();
}

export function closeIosInstallGuide() {
  state.iosInstallGuide = false;
  render();
}

function iconNode(name) {
  const node = el("span", { class: "ios-guide-icon" });
  node.innerHTML = name === "check" ? CHECK_ICON : ICONS[name];
  return node;
}

function stepRow(step, index) {
  return el("li", {}, [
    el("span", { class: "n", text: String(index + 1) }),
    iconNode(step.icon),
    el("span", { class: "ios-guide-text" }, [
      el("strong", { text: step.text }),
      step.hint ? el("small", { text: step.hint }) : null,
    ]),
  ]);
}

function arrow() {
  const node = el("div", {
    class: `ios-guide-arrow ${isIpad() ? "top" : "bottom"}`,
    role: "img",
    "aria-label": IOS_INSTALL_COPY.arrowLabel,
  });
  node.innerHTML = ARROW_ICON;
  return node;
}

/** A dimmed scrim, a card with the three Safari steps, and an arrow at Safari's Share button. */
export function iosInstallGuideView() {
  return el("div", { class: "ios-guide" }, [
    el("button", { class: "scrim ios-guide-scrim", type: "button", "aria-label": IOS_INSTALL_COPY.gotIt, onclick: closeIosInstallGuide }),
    el("div", { class: "ios-guide-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "ios-guide-title" }, [
      el("h2", { id: "ios-guide-title", text: IOS_INSTALL_COPY.title }),
      el("ol", { class: "ios-guide-steps" }, IOS_INSTALL_COPY.steps.map(stepRow)),
      el("button", { class: "btn", type: "button", text: IOS_INSTALL_COPY.gotIt, onclick: closeIosInstallGuide }),
    ]),
    arrow(),
  ]);
}
