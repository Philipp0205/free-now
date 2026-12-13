import assert from "node:assert/strict";
import test from "node:test";
import { installGuide, installHowTo, installPrompt, joinInstallStep, installReminderDue, needsInstallForPush, openInChromeUrl, pushReminder, pushTestMessage, readInstallSignals } from "../public/js/install-guide.js";

const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IOS_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0.0";
const IOS_WHATSAPP = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.24.0";
const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0.0.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0";
const ANDROID_DUCK = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile DuckDuckGo/5 Safari/537.36";
const ANDROID_SAMSUNG = "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36";
const ANDROID_WEBVIEW = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36";
const DESKTOP_CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

function guideFor(userAgent: string, extra: Record<string, unknown> = {}) {
  return installGuide(readInstallSignals({ userAgent, notificationPermission: "default", ...extra }));
}

function flat(guide: ReturnType<typeof installGuide>): string {
  return [
    guide.headline,
    guide.lede,
    ...guide.groups.flatMap((group) => [
      group.label ?? "",
      group.note,
      ...group.reenable,
      ...group.steps.flatMap((step) => [step.title, step.detail]),
    ]),
  ].join("\n");
}

test("iPhone Safari is told to add Spontaco to the Home Screen before allowing notifications", () => {
  const guide = guideFor(IOS_SAFARI);
  const text = flat(guide);
  assert.equal(guide.platform, "ios");
  assert.equal(guide.status, "install");
  assert.match(text, /Share button, then Add to Home Screen/);
  assert.match(text, /Open the home-screen icon/);
  assert.match(text, /Enable notifications/);
  assert.match(text, /Tap Allow/);
  assert.match(text, /do not work in a Safari tab/);
  assert.match(text, /Instagram or WhatsApp/);
  assert.match(text, /iOS 16\.4/);
  assert.equal(guide.groups[0].steps[0].done, true);
  assert.equal(guide.groups[0].steps[1].done, false);
});

test("iPhone in-app browsers are sent to Safari first", () => {
  for (const userAgent of [IOS_INSTAGRAM, IOS_WHATSAPP, IOS_CHROME]) {
    const guide = guideFor(userAgent);
    assert.equal(guide.status, "wrong-browser");
    const text = flat(guide);
    assert.match(text, /Open this page in Safari first/);
    assert.match(text, /Instagram or WhatsApp|Instagram, WhatsApp/);
    assert.equal(guide.groups[0].steps[0].done, false);
  }
});

test("an installed iPhone with permission granted shows Notifications on", () => {
  const guide = guideFor(IOS_SAFARI, { standalone: true, notificationPermission: "granted" });
  assert.equal(guide.status, "on");
  assert.equal(guide.headline, "Notifications on");
});

test("a denied iPhone is shown the Settings path", () => {
  const guide = guideFor(IOS_SAFARI, { standalone: true, notificationPermission: "denied" });
  assert.equal(guide.status, "denied");
  const text = flat(guide);
  assert.match(text, /Settings/);
  assert.match(text, /Notifications → Spontaco/);
  assert.match(text, /Allow Notifications/);
});

test("Android Chrome gets the install prompt and the battery hint", () => {
  const guide = guideFor(ANDROID_CHROME);
  const text = flat(guide);
  assert.equal(guide.platform, "android");
  assert.equal(guide.status, "install");
  assert.match(text, /three-dot menu ⋮/);
  assert.match(text, /Install app or Add to Home screen/);
  assert.match(text, /Enable notifications/);
  assert.match(text, /Tap Allow/);
  assert.match(text, /notification permission/);
  assert.match(text, /Unrestricted/);
  assert.match(text, /Battery/);
});

test("Android Firefox gets its own install steps and is not sent to Chrome", () => {
  const signals = readInstallSignals({ userAgent: ANDROID_FIREFOX, notificationPermission: "default" });
  assert.equal(signals.browser, "firefox");
  assert.equal(signals.canInstall, true);
  const guide = installGuide(signals);
  const text = flat(guide);
  assert.equal(guide.status, "install");
  assert.equal(guide.offerCopyLink, undefined);
  assert.match(text, /Open the menu ⋮, tap Install/);
  assert.match(text, /Add to Home screen/);
  assert.match(text, /confirm/i);
  assert.doesNotMatch(text, /open Spontaco in Chrome/i);
  assert.doesNotMatch(text, /Copy link/);
  const fennec = guideFor("Mozilla/5.0 (Android 14; Mobile; rv:68.0) Gecko/68.0 Fennec/68.0");
  assert.equal(fennec.status, "install");
  assert.match(flat(fennec), /tap Install/);
  const installed = guideFor(ANDROID_FIREFOX, { standalone: true, notificationPermission: "granted" });
  assert.equal(installed.status, "on");
  const denied = guideFor(ANDROID_FIREFOX, { notificationPermission: "denied" });
  assert.equal(denied.status, "denied");
  assert.match(flat(denied), /In Firefox/);
  assert.doesNotMatch(flat(denied), /In Chrome/);
});

test("browsers that cannot install are still sent to Chrome", () => {
  const duck = guideFor(ANDROID_DUCK);
  assert.equal(duck.status, "wrong-browser");
  assert.equal(duck.offerCopyLink, true);
  assert.match(flat(duck), /For notifications, open Spontaco in Chrome and tap Install app/);
  const focus = guideFor("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Focus/126.0 Chrome/126.0.0.0 Mobile Safari/537.36");
  assert.equal(focus.status, "wrong-browser");
  assert.equal(guideFor(ANDROID_SAMSUNG).status, "install");
});

test("Android in-app browsers are sent to Chrome", () => {
  const guide = guideFor(ANDROID_WEBVIEW);
  assert.equal(guide.status, "wrong-browser");
  assert.match(flat(guide), /Open this page in Chrome/);
});

test("an installed Android phone with permission granted shows Notifications on", () => {
  const guide = guideFor(ANDROID_CHROME, { standalone: true, notificationPermission: "granted" });
  assert.equal(guide.status, "on");
  assert.equal(guide.headline, "Notifications on");
  assert.match(flat(guide), /battery use to Unrestricted/);
});

test("a denied Android phone is shown site permission and battery steps", () => {
  const guide = guideFor(ANDROID_CHROME, { notificationPermission: "denied" });
  assert.equal(guide.status, "denied");
  const text = flat(guide);
  assert.match(text, /Site settings → Notifications/);
  assert.match(text, /Apps → Spontaco → Notifications/);
  assert.match(text, /Battery, choose Unrestricted/);
});

test("a signed-in phone is reminded until this device is subscribed", () => {
  const desktop = readInstallSignals({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    notificationPermission: "default",
  });
  const ask = pushReminder(desktop, { hasSubscription: false, serverKnows: false });
  assert.equal(ask?.kind, "enable");
  assert.equal(ask?.title, "Turn on notifications");

  const granted = readInstallSignals({
    userAgent: ANDROID_CHROME,
    notificationPermission: "granted",
    standalone: true,
  });
  assert.equal(pushReminder(granted, { hasSubscription: true, serverKnows: true }), null);
  assert.equal(pushReminder(granted, { hasSubscription: true, serverKnows: false })?.kind, "enable");
  assert.equal(pushReminder(granted, { hasSubscription: false, serverKnows: false })?.kind, "enable");

  const iosDenied = pushReminder(readInstallSignals({
    userAgent: IOS_SAFARI,
    notificationPermission: "denied",
    standalone: true,
  }));
  assert.equal(iosDenied?.kind, "denied");
  assert.match(iosDenied?.steps.join(" ") ?? "", /iPhone Settings → Notifications → Spontaco/);

  const androidDenied = pushReminder(readInstallSignals({
    userAgent: ANDROID_CHROME,
    notificationPermission: "denied",
  }));
  assert.equal(androidDenied?.kind, "denied");
  assert.match(androidDenied?.steps.join(" ") ?? "", /Apps → Spontaco → Notifications/);
  assert.match(androidDenied?.steps.join(" ") ?? "", /Unrestricted/);

  const iosTab = pushReminder(readInstallSignals({
    userAgent: IOS_SAFARI,
    notificationPermission: "default",
    standalone: false,
  }));
  assert.equal(iosTab?.kind, "guide");
  assert.match(iosTab?.lede ?? "", /Home Screen app/);

  const firefox = pushReminder(readInstallSignals({
    userAgent: ANDROID_FIREFOX,
    notificationPermission: "default",
  }));
  assert.equal(firefox?.kind, "enable");
  assert.doesNotMatch(firefox?.lede ?? "", /Chrome/);
  const duckReminder = pushReminder(readInstallSignals({
    userAgent: ANDROID_DUCK,
    notificationPermission: "default",
  }));
  assert.equal(duckReminder?.kind, "guide");
  assert.match(duckReminder?.lede ?? "", /open Spontaco in Chrome and tap Install app/);

  assert.equal(pushTestMessage(0), "0 devices subscribed, turn on notifications first");
  assert.equal(pushTestMessage(1), "Test sent to 1 device");
  assert.equal(pushTestMessage(2), "Test sent to 2 devices");
});

test("install reminders depend on the browser and how long ago Not now was", () => {
  const ios = readInstallSignals({ userAgent: IOS_SAFARI, notificationPermission: "default" });
  const iosSheet = installPrompt(ios);
  assert.equal(iosSheet.kind, "ios");
  assert.match(iosSheet.steps.join(" "), /Share button/);
  assert.match(iosSheet.steps.join(" "), /Add to Home Screen/);
  assert.equal(iosSheet.offerInstall, true);
  assert.equal(installPrompt(readInstallSignals({ userAgent: IOS_CHROME })).offerInstall, false);
  assert.equal(installPrompt(readInstallSignals({ userAgent: IOS_INSTAGRAM })).offerInstall, false);
  assert.equal(needsInstallForPush(ios), true);
  assert.equal(needsInstallForPush(readInstallSignals({ userAgent: IOS_SAFARI, standalone: true })), false);

  const chrome = readInstallSignals({ userAgent: ANDROID_CHROME, notificationPermission: "default" });
  assert.equal(installPrompt(chrome, { canPrompt: true }).offerInstall, true);
  assert.equal(installPrompt(chrome, { canPrompt: true }).kind, "native");
  assert.equal(needsInstallForPush(chrome), false);

  const firefox = installPrompt(readInstallSignals({ userAgent: ANDROID_FIREFOX, notificationPermission: "default" }));
  assert.equal(firefox.kind, "firefox");
  assert.equal(firefox.copyLink, true);
  assert.equal(firefox.openInChrome, true);
  assert.equal(firefox.quiet, undefined);
  assert.match(firefox.steps.join(" "), /Open the menu ⋮/);
  assert.match(firefox.steps.join(" "), /Tap Install/);
  assert.match(firefox.steps.join(" "), /Add to Home screen/);
  assert.match(firefox.lede, /Chrome is the best way to install Spontaco/);
  assert.equal(needsInstallForPush(readInstallSignals({ userAgent: ANDROID_FIREFOX })), false);
  const duckSheet = installPrompt(readInstallSignals({ userAgent: ANDROID_DUCK }));
  assert.equal(duckSheet.copyLink, true);
  assert.match(duckSheet.lede, /open Spontaco in Chrome and tap Install app/);
  const desktop = installPrompt(readInstallSignals({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    notificationPermission: "default",
  }));
  assert.equal(desktop.kind, "desktop");
  assert.equal(desktop.quiet, true);

  const now = Date.parse("2026-11-03T00:00:00Z");
  assert.equal(installReminderDue(null, now), true);
  assert.equal(installReminderDue(String(now - 1000), now), false);
  assert.equal(installReminderDue(String(now - 3 * 24 * 60 * 60 * 1000), now), true);
});

test("a desktop browser shows both phone guides", () => {
  const guide = guideFor("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36");
  assert.equal(guide.platform, "other");
  assert.deepEqual(guide.groups.map((group) => group.label), ["iPhone", "Android"]);
  assert.match(flat(guide), /Add to Home Screen/);
  assert.match(flat(guide), /Install app or Add to Home screen/);
});

test("the post-join install step uses the same steps per browser and skips installed or desktop", () => {
  const signals = (userAgent: string, extra: Record<string, unknown> = {}) => readInstallSignals({ userAgent, notificationPermission: "default", ...extra });

  const ios = joinInstallStep(signals(IOS_SAFARI));
  assert.equal(ios?.title, "Install Spontaco as an app");
  assert.equal(ios?.kind, "ios");
  assert.deepEqual(ios?.steps, installPrompt(signals(IOS_SAFARI)).steps);
  assert.match(ios?.steps.join(" ") ?? "", /Share button.*Add to Home Screen/);
  assert.match(ios?.lede ?? "", /notifications only work from there/);
  assert.equal(ios?.offerInstall, true);

  for (const userAgent of [IOS_CHROME, IOS_INSTAGRAM]) {
    const other = joinInstallStep(signals(userAgent));
    assert.equal(other?.offerInstall, false);
    assert.equal(other?.kind, "ios-other");
    assert.match(other?.lede ?? "", /Open this page in Safari first/);
    assert.match(other?.steps.join(" ") ?? "", /Share, then Add to Home Screen/);
    assert.equal(other?.copyLink, true);
  }

  const prompted = joinInstallStep(signals(ANDROID_CHROME), { canPrompt: true });
  assert.equal(prompted?.kind, "native");
  assert.equal(prompted?.offerInstall, true);
  assert.deepEqual(prompted?.steps, []);
  const menu = joinInstallStep(signals(ANDROID_CHROME));
  assert.equal(menu?.offerInstall, false);
  assert.match(menu?.steps.join(" ") ?? "", /three-dot menu ⋮/);
  assert.match(menu?.steps.join(" ") ?? "", /Install app or Add to Home screen/);

  assert.equal(joinInstallStep(signals(ANDROID_FIREFOX))?.kind, "firefox");
  for (const userAgent of [ANDROID_DUCK, ANDROID_WEBVIEW]) {
    const off = joinInstallStep(signals(userAgent));
    assert.equal(off?.kind, "unsupported");
    assert.match(off?.lede ?? "", /Open this page in Chrome/);
    assert.equal(off?.copyLink, true);
  }

  assert.equal(joinInstallStep(signals(IOS_SAFARI, { standalone: true })), null);
  assert.equal(joinInstallStep(signals(ANDROID_CHROME, { standalone: true }), { canPrompt: true }), null);
  assert.equal(joinInstallStep(signals("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")), null);
  for (const step of [ios, menu, prompted]) {
    for (const line of [step?.title ?? "", step?.lede ?? "", ...(step?.steps ?? [])]) assert.ok(!line.includes("\u2014"), line);
  }
});

test("the install steps sheet reuses the install prompt steps and has a generic fallback for computers", () => {
  const signals = (userAgent: string, extra: Record<string, unknown> = {}) => readInstallSignals({ userAgent, notificationPermission: "default", ...extra });

  const ios = installHowTo(signals(IOS_SAFARI));
  assert.equal(ios.kind, "ios");
  assert.deepEqual(ios.steps, installPrompt(signals(IOS_SAFARI)).steps);
  assert.match(ios.steps.join(" "), /Share button/);
  assert.match(ios.steps.join(" "), /Add to Home Screen/);
  assert.equal(ios.copyLink, false);
  assert.equal(ios.offerInstall, true);

  const other = installHowTo(signals(IOS_CHROME));
  assert.equal(other.kind, "ios-other");
  assert.equal(other.copyLink, true);
  assert.match(other.steps.join(" "), /Share, then Add to Home Screen/);

  const chrome = installHowTo(signals(ANDROID_CHROME));
  assert.deepEqual(chrome.steps, installPrompt(signals(ANDROID_CHROME)).steps);
  assert.match(chrome.steps.join(" "), /Install app or Add to Home screen/);
  assert.equal(installHowTo(signals(ANDROID_FIREFOX)).kind, "firefox");

  const desktop = installHowTo(signals("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"));
  assert.ok(desktop.steps.length > 0, "a computer still gets steps");
  assert.match(desktop.steps.join(" "), /Install app or Add to Home screen/);

  for (const how of [ios, other, chrome, desktop]) {
    for (const line of [how.title, how.lede, ...how.steps]) assert.ok(!line.includes("\u2014"), line);
  }
});

test("the install dialog copy per platform: one primary action and Chrome advice where it helps", () => {
  const signals = (userAgent: string) => readInstallSignals({ userAgent, notificationPermission: "default" });
  const MAC_FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0";
  const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

  const prompted = installHowTo(signals(ANDROID_CHROME), { canPrompt: true });
  assert.equal(prompted.offerInstall, true);
  assert.deepEqual(prompted.steps, []);
  assert.equal(prompted.openInChrome, false);
  const deskPrompted = installHowTo(signals(DESKTOP_CHROME), { canPrompt: true });
  assert.equal(deskPrompted.offerInstall, true);
  assert.deepEqual(deskPrompted.steps, []);
  assert.equal(installHowTo(signals(ANDROID_SAMSUNG), { canPrompt: true }).kind, "native");

  const ios = installHowTo(signals(IOS_SAFARI));
  assert.deepEqual(ios.steps, ["Tap the Share button.", "Tap Add to Home Screen.", "Tap Add."]);
  assert.equal(ios.offerInstall, true);
  assert.equal(ios.openInChrome, false);
  const iosOther = installHowTo(signals(IOS_CHROME));
  assert.equal(iosOther.offerInstall, false);
  assert.equal(iosOther.copyLink, true);
  assert.match(iosOther.lede, /Safari/);
  assert.equal(iosOther.openInChrome, false);

  for (const userAgent of [ANDROID_FIREFOX, ANDROID_SAMSUNG, ANDROID_DUCK]) {
    const how = installHowTo(signals(userAgent));
    assert.equal(how.openInChrome, true, userAgent);
    assert.equal(how.copyLink, true, userAgent);
    assert.equal(how.offerInstall, false, userAgent);
  }
  assert.equal(installHowTo(signals(ANDROID_SAMSUNG)).kind, "samsung");
  assert.match(installHowTo(signals(ANDROID_SAMSUNG)).steps.join(" "), /Add page to, then Home screen/);
  assert.match(installHowTo(signals(ANDROID_FIREFOX)).lede, /Chrome is the best way to install Spontaco/);
  assert.equal(installHowTo(signals(ANDROID_CHROME)).openInChrome, false);

  assert.equal(installHowTo(signals(DESKTOP_CHROME)).note, "");
  for (const userAgent of [MAC_FIREFOX, MAC_SAFARI]) {
    const how = installHowTo(signals(userAgent));
    assert.ok(how.steps.length > 0, userAgent);
    assert.match(how.note, /Chrome or Edge/);
    assert.equal(how.offerInstall, false);
  }

  for (const userAgent of [IOS_SAFARI, IOS_CHROME, ANDROID_CHROME, ANDROID_FIREFOX, ANDROID_SAMSUNG, DESKTOP_CHROME, MAC_FIREFOX, MAC_SAFARI]) {
    const how = installHowTo(signals(userAgent));
    for (const line of [how.title, how.lede, how.note, ...how.steps]) assert.ok(!line.includes("\u2014"), line);
  }
});

test("the Open in Chrome link is an intent URL with the page as its fallback", () => {
  assert.equal(
    openInChromeUrl("https://spontaco.example/"),
    "intent://spontaco.example/#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fspontaco.example%2F;end",
  );
  assert.match(openInChromeUrl("http://127.0.0.1:3000/"), /^intent:\/\/127\.0\.0\.1:3000\/#Intent;scheme=http;package=com\.android\.chrome;/);
});
