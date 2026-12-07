import type { InstallPlatform } from "../db.js";

/** Which install steps fit this browser, from its user-agent header. No header means desktop. */
export function platformFromUserAgent(ua: string | undefined): InstallPlatform {
  if (!ua) return "desktop";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}
