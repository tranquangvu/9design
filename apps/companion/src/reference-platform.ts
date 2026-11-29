import { DEVICES } from "./devices";
import { REFERENCE_SITES } from "./reference";

/**
 * The built-in reference galleries (shadcn/ui blocks, pages, templates, animated sites) show
 * websites and web apps only. A mobile app learns nothing good from them and would drift toward
 * web layouts, so mobile designs come from the model's own direction, the platform's conventions
 * and the design system, plus any site the user added that shows mobile apps.
 */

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

/** A host of one of the built-in (web-only) galleries, subdomains included. */
export const isBuiltinReference = (host: string): boolean =>
  REFERENCE_SITES.some((s) => host === s.host || host.endsWith(`.${s.host}`));

export const MOBILE_REFERENCES = `The built-in reference galleries (${REFERENCE_SITES.map((s) => s.host).join(", ")}) show websites and web apps only, not mobile apps. Design this mobile app from your own direction, the platform's conventions (iOS Human Interface Guidelines, Material Design) and the design system. Only reference sites the user added that show mobile apps may be opened.`;
