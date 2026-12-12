/** Where this site is deployed; metadata and anything quoting an absolute URL needs it. */
export const SITE_URL = "https://9design.vercel.app";

/** Links used across the site; the repository is where the plugin comes from. */
export const GITHUB_URL = "https://github.com/tranquangvu/9design";
export const DOCS_URL = `${GITHUB_URL}/tree/main/docs`;
export const FEATURES_URL = `${GITHUB_URL}/blob/main/docs/features.md`;
export const MODELS_URL = `${GITHUB_URL}/blob/main/docs/models.md`;

/** The companion, from npm. */
export const COMPANION_INSTALL = "npm i -g @9design/companion";

/**
 * The plugin is not on the Figma Community (Figma did not approve it), so people build it from the
 * repository and import it in Figma desktop as a development plugin. Building only the plugin keeps
 * this to seconds; pnpm comes with Node through corepack.
 */
export const PLUGIN_BUILD = [
  `git clone ${GITHUB_URL}.git`,
  "cd 9design",
  "corepack enable",
  "pnpm install",
  "pnpm --filter @9design/plugin build",
];

/** Pulls and rebuilds the plugin and updates the companion, so both stay on the same release. */
export const PLUGIN_UPDATE = [
  "git pull",
  "pnpm install",
  "pnpm --filter @9design/plugin build",
  "npm i -g @9design/companion@latest --prefer-online",
];

/** The file Figma's "Import plugin from manifest…" asks for, inside the clone. */
export const PLUGIN_MANIFEST = "9design/apps/plugin/manifest.json";

/**
 * The privacy policy. It lives on this site so it has a public URL (PRIVACY.md in the repository
 * carries the same text). Links inside the site use the path, so a preview deployment stays
 * self-contained; the absolute form is for places outside the site.
 */
export const PRIVACY_URL = "/privacy";
export const PRIVACY_PUBLIC_URL = `${SITE_URL}${PRIVACY_URL}`;

/** Link props that open outside sites (GitHub, Figma) in a new tab, so the site stays open. */
export function externalProps(href: string) {
  return /^https?:\/\//.test(href) ? ({ target: "_blank", rel: "noopener noreferrer" } as const) : {};
}
