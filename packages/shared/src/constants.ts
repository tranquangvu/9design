/**
 * Zod-free values safe to import at runtime from the Figma sandbox
 * (`@9design/shared/constants`). Importing the main entry would bundle Zod.
 */

export const HEX_COLOR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/**
 * Remote assets the companion downloads before a render, keyed by
 * `icon:<set>:<name>` or the image URL. The plugin sandbox has no network,
 * and fetching in the companion keeps the plugin's networkAccess minimal.
 */
export type Asset =
  | { kind: "svg"; svg: string }
  | { kind: "image"; base64: string; mime: string }
  | { kind: "error"; message: string };
export type AssetMap = Record<string, Asset>;
export const iconAssetKey = (icon: string) => `icon:${icon}`;

export { TAILWIND_SPACING, snapSpacing, spacingVariable } from "./spacing";
