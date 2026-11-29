/** Links used across the site; the repository is the source of truth until the plugin is published. */
export const GITHUB_URL = "https://github.com/tranquangvu/9design";
export const DOCS_URL = `${GITHUB_URL}/tree/main/docs`;
export const FEATURES_URL = `${GITHUB_URL}/blob/main/docs/features.md`;
export const MODELS_URL = `${GITHUB_URL}/blob/main/docs/models.md`;

/** How people will get 9design once it ships: the plugin on Figma Community, the companion on npm. */
export const COMPANION_INSTALL = "npm i -g @9design/companion";

/** The plugin's Figma Community page; empty ("#") until the plugin is published. */
export const FIGMA_COMMUNITY_URL = "#";

/** Link props that open outside sites (GitHub, Figma) in a new tab, so the site stays open. */
export function externalProps(href: string) {
  return /^https?:\/\//.test(href) ? ({ target: "_blank", rel: "noopener noreferrer" } as const) : {};
}
