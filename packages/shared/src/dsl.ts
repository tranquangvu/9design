import { z } from "zod";
import { HEX_COLOR } from "./constants";

/**
 * 9design DSL — a flat, Figma-auto-layout-shaped description of a design.
 *
 * Flat (id + parent) instead of nested so that:
 *  - the JSON Schema is non-recursive (friendly to LLM tool schemas),
 *  - nodes can be validated and rendered one by one,
 *  - edits can reference individual nodes by id.
 */

export const Color = z
  .string()
  .refine((v) => HEX_COLOR.test(v) || (v.startsWith("$") && v.length > 1), {
    message: "Expected #RGB/#RRGGBB/#RRGGBBAA or $<token name>",
  })
  .describe(
    "Hex color (#RGB, #RRGGBB, #RRGGBBAA) or a token reference '$<name>' naming a color variable or color style from get_design_context, e.g. '$color/brand/primary'",
  );

export const Size = z
  .union([z.number().positive(), z.enum(["fill", "hug"])])
  .describe("Pixels, 'fill' (stretch inside an auto-layout parent) or 'hug' (fit content)");

const Padding = z
  .union([z.number().min(0), z.array(z.number().min(0)).length(4)])
  .describe("Single value or [top, right, bottom, left]");

const Stroke = z.object({ color: Color, width: z.number().positive() });
const Shadow = z.object({
  color: Color,
  x: z.number(),
  y: z.number(),
  blur: z.number().min(0),
  spread: z.number().optional(),
});

const base = {
  id: z.string().min(1).describe("Unique id within this render call, e.g. 'card', 'title'"),
  parent: z
    .string()
    .nullable()
    .optional()
    .describe("id of the parent frame defined EARLIER in the list; null/omitted for the root"),
  name: z.string().optional().describe("Layer name shown in Figma"),
  opacity: z.number().min(0).max(1).optional(),
  x: z.number().optional().describe("Only for children of layout 'none' frames"),
  y: z.number().optional().describe("Only for children of layout 'none' frames"),
};

// ---------- property groups (shared by node schemas and the update tool) ----------

const frameProps = {
  layout: z.enum(["vertical", "horizontal", "none"]).optional().describe("Auto layout direction; default vertical"),
  gap: z.number().min(0).optional(),
  padding: Padding.optional(),
  mainAlign: z.enum(["start", "center", "end", "space-between"]).optional(),
  crossAlign: z.enum(["start", "center", "end"]).optional(),
  wrap: z.boolean().optional().describe("Wrap children onto new lines (horizontal layout only)"),
  width: Size.optional(),
  height: Size.optional(),
  fill: Color.optional(),
  radius: z.number().min(0).optional(),
  stroke: Stroke.optional(),
  shadow: Shadow.optional(),
  clip: z.boolean().optional(),
};

const textProps = {
  text: z.string(),
  textStyle: z.string().optional().describe("Name of a local text style from get_design_context; overrides font fields"),
  fontSize: z.number().positive().optional(),
  fontWeight: z.number().int().min(100).max(900).optional().describe("100-900"),
  fontFamily: z.string().optional().describe("Default Inter"),
  color: Color.optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  lineHeight: z.number().positive().optional().describe("Pixels"),
  letterSpacing: z.number().optional().describe("Pixels"),
  width: Size.optional().describe("'fill' for paragraphs that should wrap, 'hug' for single-line labels"),
};

// ---------- node types ----------

export const FrameNode = z.object({ ...base, type: z.literal("frame"), ...frameProps });

export const TextNode = z.object({ ...base, type: z.literal("text"), ...textProps });

export const ShapeNode = z.object({
  ...base,
  type: z.enum(["rect", "ellipse"]),
  width: Size,
  height: Size,
  fill: Color.optional(),
  radius: z.number().min(0).optional(),
  stroke: Stroke.optional(),
});

export const SvgNode = z.object({
  ...base,
  type: z.literal("svg"),
  svg: z.string().describe("Complete <svg> markup. Prefer the icon node for standard icons"),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  color: Color.optional().describe("Recolor all vector fills/strokes"),
});

export const IconNode = z.object({
  ...base,
  type: z.literal("icon"),
  icon: z
    .string()
    .regex(/^[a-z0-9-]+:[a-z0-9-]+$/)
    .describe("Iconify id '<set>:<name>', e.g. 'lucide:check', 'lucide:arrow-right', 'mdi:github'. Prefer the lucide set"),
  size: z.number().positive().optional().describe("Default 24"),
  color: Color.optional(),
});

export const ImageNode = z.object({
  ...base,
  type: z.literal("image"),
  url: z
    .string()
    .url()
    .describe(
      "https URL of a PNG/JPEG/GIF. For placeholder photos use https://picsum.photos/seed/<word>/<w>/<h> with the node's pixel size",
    ),
  width: Size,
  height: Size,
  fit: z.enum(["fill", "fit", "crop"]).optional().describe("Default fill (cover)"),
  radius: z.number().min(0).optional(),
});

export const InstanceNode = z.object({
  ...base,
  type: z.literal("instance"),
  componentId: z.string().describe("id of a component or component set from get_design_context"),
  properties: z
    .record(z.string(), z.union([z.string(), z.boolean()]))
    .optional()
    .describe("Component property values keyed exactly as listed by get_design_context (variants, text, booleans)"),
  width: Size.optional(),
  height: Size.optional(),
});

export const DslNode = z.discriminatedUnion("type", [
  FrameNode,
  TextNode,
  ShapeNode,
  SvgNode,
  IconNode,
  ImageNode,
  InstanceNode,
]);
export type DslNode = z.infer<typeof DslNode>;

/** Properties that can be changed on an existing node with the update tool. */
export const UpdateProps = z
  .object({
    name: z.string(),
    opacity: z.number().min(0).max(1),
    visible: z.boolean(),
    x: z.number(),
    y: z.number(),
    ...frameProps,
    text: textProps.text,
    textStyle: textProps.textStyle,
    fontSize: textProps.fontSize,
    fontWeight: textProps.fontWeight,
    fontFamily: textProps.fontFamily,
    color: textProps.color,
    align: textProps.align,
    lineHeight: textProps.lineHeight,
    letterSpacing: textProps.letterSpacing,
    properties: InstanceNode.shape.properties,
  })
  .partial();
export type UpdateProps = z.infer<typeof UpdateProps>;

// ---------- Tool inputs (companion = schema, plugin UI = validation, plugin main = executor) ----------

export const RenderInput = z.object({
  nodes: z.array(DslNode).min(1).describe("Flat list; parents must appear before their children"),
  replaceId: z
    .string()
    .optional()
    .describe("Figma node id to replace in place (from get_selection). Omit to create a new design"),
});
export type RenderInput = z.infer<typeof RenderInput>;

export const UpdateInput = z.object({
  changes: z
    .array(z.object({ id: z.string().describe("Figma node id"), set: UpdateProps }))
    .default([])
    .describe("Property changes on existing nodes; only the given properties change"),
  delete: z.array(z.string()).optional().describe("Figma node ids to delete"),
});
export type UpdateInput = z.infer<typeof UpdateInput>;

export const GetSelectionInput = z.object({});
export const ScreenshotInput = z.object({
  nodeId: z.string().optional().describe("Figma node id; default = last rendered root or current selection"),
});
export type ScreenshotInput = z.infer<typeof ScreenshotInput>;
export const GetDesignContextInput = z.object({
  includeComponents: z
    .boolean()
    .optional()
    .describe("Also list components from every page (slower on big files). Default true"),
});
export type GetDesignContextInput = z.infer<typeof GetDesignContextInput>;
export const GetPageOverviewInput = z.object({});

/** Tools executed by the plugin on the canvas. */
export const TOOL_INPUTS = {
  render: RenderInput,
  update: UpdateInput,
  get_selection: GetSelectionInput,
  screenshot: ScreenshotInput,
  get_design_context: GetDesignContextInput,
  get_page_overview: GetPageOverviewInput,
} as const;
export type ToolName = keyof typeof TOOL_INPUTS;

/** Result of a screenshot tool call; the companion turns it into an image block. */
export interface ScreenshotResult {
  kind: "image";
  mediaType: "image/png";
  base64: string;
  width: number;
  height: number;
}
