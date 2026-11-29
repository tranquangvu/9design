import type { ReferenceLink, ReferencePlatform } from "@9design/shared";
import { DEVICES } from "./devices";
import { cleanHosts, PLATFORM_LABEL, REFERENCE_SITES } from "./reference";

/**
 * Every reference site shows web designs or mobile app designs. A mobile app learns nothing
 * good from landing-page galleries and drifts toward web layouts (and a website from app screens),
 * so browse_reference only opens the sites for the platform being designed. With none for it, the
 * model designs from its own direction, the platform's conventions and the design system.
 */

/** What is being designed. */
export type DesignTarget = "web" | "mobile";

/** Words that make a request or a plan's platform a mobile app (English and Vietnamese). */
const MOBILE_APP =
  /\b(ios|iphone|ipad|ipados|android|watchos)\b|\b(mobile|phone|native)[- ]?apps?\b|\bapps? (mobile|di động|điện thoại)|ứng dụng (mobile|di động|điện thoại)/i;

export const mentionsMobileApp = (text: string | undefined | null): boolean => !!text && MOBILE_APP.test(text);

/** A device frame of a phone or tablet app. */
export function isMobileDevice(id: string | undefined | null): boolean {
  if (!id || !(id in DEVICES)) return false;
  const os = DEVICES[id as keyof typeof DEVICES].os;
  return os === "ios" || os === "android" || os === "ipados";
}

const sameSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/**
 * Which designs a host shows: a built-in gallery's platform, else the user's saved links for it
 * (a host saved as both web and mobile shows both). A site the user linked in the chat has no
 * platform: they named it, so it fits whatever is being designed.
 */
export function hostPlatforms(host: string, links: readonly ReferenceLink[]): ReferencePlatform[] {
  const site = REFERENCE_SITES.find((s) => sameSite(host, s.host));
  if (site) return [site.platform];
  const own = links.filter((l) => cleanHosts([l.url]).some((h) => sameSite(host, h)));
  return [...new Set(own.map((l) => l.platform ?? "web"))];
}

export const fitsTarget = (platforms: readonly ReferencePlatform[], target: DesignTarget) =>
  !platforms.length || platforms.includes(target);

/** The hosts worth opening for this target. */
export const hostsFor = (hosts: readonly string[], links: readonly ReferenceLink[], target: DesignTarget) =>
  hosts.filter((h) => fitsTarget(hostPlatforms(h, links), target));

const TARGET_LABEL: Record<DesignTarget, string> = { web: "website or web app", mobile: "mobile app" };

/** What the model is told when there is no reference site for what it designs. */
export const noReferencesFor = (target: DesignTarget) =>
  `There is no reference site for a ${TARGET_LABEL[target]} yet${target === "mobile" ? ` (the built-in galleries show ${PLATFORM_LABEL.web} only)` : ""}. Design it from your own direction${target === "mobile" ? ", the platform's conventions (iOS Human Interface Guidelines, Material Design)" : ""} and the design system.`;

/** Why a host is refused for this target, naming the sites that fit (or saying there are none). */
export function wrongPlatform(
  host: string,
  platforms: readonly ReferencePlatform[],
  fitting: readonly string[],
  target: DesignTarget,
) {
  const head = `${host} shows ${platforms.map((p) => PLATFORM_LABEL[p]).join(" and ")}, not designs for a ${TARGET_LABEL[target]}.`;
  return fitting.length
    ? `${head} Reference sites for a ${TARGET_LABEL[target]}: ${fitting.join(", ")}.`
    : `${head} ${noReferencesFor(target)}`;
}
