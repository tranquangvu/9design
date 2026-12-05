/** Where this site is deployed; metadata and anything quoting an absolute URL needs it. */
export const SITE_URL = "https://9design.vercel.app";

/** Links used across the site; the repository is the source of truth until the plugin is published. */
export const GITHUB_URL = "https://github.com/tranquangvu/9design";
export const DOCS_URL = `${GITHUB_URL}/tree/main/docs`;
export const FEATURES_URL = `${GITHUB_URL}/blob/main/docs/features.md`;
export const MODELS_URL = `${GITHUB_URL}/blob/main/docs/models.md`;

/** How people will get 9design once it ships: the plugin on Figma Community, the companion on npm. */
export const COMPANION_INSTALL = "npm i -g @9design/companion";

/**
 * The plugin's Figma Community page. The listing exists and carries the plugin id from the
 * manifest; Figma keeps it private until the review is through, so the link 404s until then.
 */
export const FIGMA_COMMUNITY_URL = "https://www.figma.com/community/plugin/1710959209351547653/9design";

/**
 * The privacy policy. It lives on this site because the Figma Community listing and its data
 * security form need a public URL, and PRIVACY.md in the repository is not one. Those two want the
 * absolute form; links inside the site use the path, so a preview deployment stays self-contained.
 */
export const PRIVACY_URL = "/privacy";
export const PRIVACY_PUBLIC_URL = `${SITE_URL}${PRIVACY_URL}`;

/** Link props that open outside sites (GitHub, Figma) in a new tab, so the site stays open. */
export function externalProps(href: string) {
  return /^https?:\/\//.test(href) ? ({ target: "_blank", rel: "noopener noreferrer" } as const) : {};
}
