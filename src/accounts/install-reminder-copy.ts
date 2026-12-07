import type { MailMessage } from "../app-kit/mailer.ts";
import type { InstallPlatform } from "../db.js";

const STEPS: Record<InstallPlatform, { intro: string; steps: string[] }> = {
  ios: {
    intro: "On your iPhone:",
    steps: [
      "Open Spontaco in Safari.",
      "Tap the Share button.",
      "Tap Add to Home Screen, then Add.",
      "Open Spontaco from the icon on your home screen.",
    ],
  },
  android: {
    intro: "On your Android phone, we recommend Chrome:",
    steps: [
      "Open Spontaco in Chrome. If you use another browser, switch to Chrome.",
      "Open the three-dot menu.",
      "Tap Install app or Add to Home screen.",
      "Open Spontaco from the icon on your home screen.",
    ],
  },
  desktop: {
    intro: "On a computer, use Chrome or Edge:",
    steps: [
      "Open Spontaco and click the install icon in the address bar.",
      "Or open the link below on your phone and install it there. Notifications work best on a phone.",
    ],
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The install reminder mail for one platform. */
export function installReminderMessage(to: string, platform: InstallPlatform, baseUrl: string): MailMessage {
  const { intro, steps } = STEPS[platform];
  const why = "Spontaco notifications only work when the app is installed, so you will not hear when a friend is free until you add it.";
  const text = [
    "Hi from Spontaco!",
    why,
    intro,
    ...steps.map((step, i) => `${i + 1}. ${step}`),
    baseUrl,
  ].join("\n\n");
  const html = [
    "<p>Hi from Spontaco!</p>",
    `<p>${escapeHtml(why)}</p>`,
    `<p>${escapeHtml(intro)}</p>`,
    `<ol>${steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
    `<p><a href="${escapeHtml(baseUrl)}">${escapeHtml(baseUrl)}</a></p>`,
  ].join("");
  return { to, subject: "Install Spontaco to get notifications", text, html };
}
