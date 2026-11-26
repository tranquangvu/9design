import { z } from "zod";

/**
 * 9design DSL — a flat, Figma-auto-layout-shaped description of a design.
 *
 * Flat (id + parent) instead of nested so that:
 *  - the JSON Schema is non-recursive (friendly to LLM tool schemas),
 *  - nodes can be rendered incrementally as they stream,
 *  - edits can reference individual nodes by id.
 */

export const Color = z
  .string()
  .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/)
  .describe("Hex color: #RGB, #RRGGBB or #RRGGBBAA");

export const Size = z
  .union([z.number().positive(), z.enum(["fill", "hug"])])
  .describe("Pixels, 'fill' (stretch inside an auto-layout parent) or 'hug' (fit content)");

const Padding = z
  .union([z.number().min(0), z.array(z.number().min(0)).length(4)])
  .describe("Single value or [top, right, bottom, left]");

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

export const FrameNode = z.object({
  ...base,
  type: z.literal("frame"),
  layout: z.enum(["vertical", "horizontal", "none"]).optional().describe("Auto layout direction; default vertical"),
  gap: z.number().min(0).optional(),
  padding: Padding.optional(),
  mainAlign: z.enum(["start", "center", "end", "space-between"]).optional(),
  crossAlign: z.enum(["start", "center", "end"]).optional(),
  width: Size.optional(),
  height: Size.optional(),
  fill: Color.optional(),
  radius: z.number().min(0).optional(),
  stroke: z.object({ color: Color, width: z.number().positive() }).optional(),
  shadow: z
    .object({ color: Color, x: z.number(), y: z.number(), blur: z.number().min(0), spread: z.number().optional() })
    .optional(),
  clip: z.boolean().optional(),
});

export const TextNode = z.object({
  ...base,
  type: z.literal("text"),
  text: z.string(),
  fontSize: z.number().positive().optional(),
  fontWeight: z.number().int().min(100).max(900).optional().describe("100-900"),
  fontFamily: z.string().optional().describe("Default Inter"),
  color: Color.optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  lineHeight: z.number().positive().optional().describe("Pixels"),
  letterSpacing: z.number().optional().describe("Pixels"),
  width: Size.optional().describe("'fill' for paragraphs that should wrap, 'hug' for single-line labels"),
});

export const RectNode = z.object({
  ...base,
  type: z.enum(["rect", "ellipse"]),
  width: Size,
  height: Size,
  fill: Color.optional(),
  radius: z.number().min(0).optional(),
  stroke: z.object({ color: Color, width: z.number().positive() }).optional(),
});

export const SvgNode = z.object({
  ...base,
  type: z.literal("svg"),
  svg: z.string().describe("Complete <svg> markup, e.g. an icon"),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  color: Color.optional().describe("Recolor all vector fills/strokes"),
});

export const DslNode = z.discriminatedUnion("type", [FrameNode, TextNode, RectNode, SvgNode]);
export type DslNode = z.infer<typeof DslNode>;

// ---------- Tool inputs (shared by companion = schema, plugin = executor) ----------

export const RenderInput = z.object({
  nodes: z.array(DslNode).min(1).describe("Flat list; parents must appear before their children"),
  replaceId: z
    .string()
    .optional()
    .describe("Figma node id to replace in place (from get_selection). Omit to create a new design"),
});
export type RenderInput = z.infer<typeof RenderInput>;

export const GetSelectionInput = z.object({});
export type GetSelectionInput = z.infer<typeof GetSelectionInput>;

export const ScreenshotInput = z.object({
  nodeId: z.string().optional().describe("Figma node id; default = last rendered root or current selection"),
});
export type ScreenshotInput = z.infer<typeof ScreenshotInput>;

export const GetDesignContextInput = z.object({});
export type GetDesignContextInput = z.infer<typeof GetDesignContextInput>;

export const TOOL_INPUTS = {
  render: RenderInput,
  get_selection: GetSelectionInput,
  screenshot: ScreenshotInput,
  get_design_context: GetDesignContextInput,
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
