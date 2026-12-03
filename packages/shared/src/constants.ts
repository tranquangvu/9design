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
  { kind: "svg"; svg: string } | { kind: "image"; base64: string; mime: string } | { kind: "error"; message: string };
export type AssetMap = Record<string, Asset>;
export const iconAssetKey = (icon: string) => `icon:${icon}`;

export { TAILWIND_SPACING, snapSpacing, spacingVariable } from "./spacing";

/**
 * Canvas tool names, without their schemas: the plugin UI only has to know whether a tool exists
 * (the companion validates every input against `TOOL_INPUTS` before it sends the call), and
 * importing the schemas would put Zod — 445 KB, more than React — into the plugin bundle.
 *
 * `dsl.ts` keeps these in step with the schemas: a name added there must be added here, or the
 * types stop matching (and `packages/shared/test/dsl.test.ts` fails).
 */
export const TOOL_NAMES = [
  "render",
  "update",
  "get_selection",
  "screenshot",
  "get_design_context",
  "get_page_overview",
  "check_design",
  "prototype",
  "motion",
  "duplicate",
  "get_texts",
  "annotate",
  "organize",
  "save_version",
  "audit_design_system",
  "componentize",
  "sticky_notes",
  "find_layers",
] as const;

/** Internal canvas tools (never listed to a model), same rule as `TOOL_NAMES`. */
export const INTERNAL_TOOL_NAMES = [
  "apply_design_system",
  "swap_components",
  "nodes_exist",
  "file_design_system",
  "survey_designs",
  "node_info",
  "link_flow",
  "wire_states",
  "inspect_node",
  "selftest_cleanup",
  "kit_read",
  "kit_write",
  "use_page",
  "prototype_map",
  "figjam_diagram",
] as const;

const CANVAS_TOOLS: ReadonlySet<string> = new Set<string>([...TOOL_NAMES, ...INTERNAL_TOOL_NAMES]);

/** Is this a canvas tool the plugin can run? */
export const isCanvasTool = (name: string) => CANVAS_TOOLS.has(name);
