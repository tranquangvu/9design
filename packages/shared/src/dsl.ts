import { z } from "zod";
import { HEX_COLOR } from "./constants";
import type { INTERNAL_TOOL_NAMES, TOOL_NAMES } from "./constants";

/**
 * 9design DSL — a flat, Figma-auto-layout-shaped description of a design.
 *
 * Flat (id + parent) instead of nested so that:
 *  - the JSON Schema is non-recursive (friendly to LLM tool schemas),
 *  - nodes can be validated and rendered one by one,
 *  - edits can reference individual nodes by id.
 */

// ---------- values: colors, sizes, paints, strokes, shadows ----------

export const Color = z
  .string()
  .refine((v) => HEX_COLOR.test(v) || (v.startsWith("$") && v.length > 1), {
    message: "Expected #RGB/#RRGGBB/#RRGGBBAA or $<token name>",
  })
  .describe(
    "Hex color (#RGB, #RRGGBB, #RRGGBBAA) or a token reference '$<name>' naming a color variable or color style from get_design_context, e.g. '$color/brand/primary'; '$primary/10' is the variable at 10% opacity",
  );

export const Size = z
  .union([z.number().positive(), z.enum(["fill", "hug"])])
  .describe("Pixels, 'fill' (stretch inside an auto-layout parent) or 'hug' (fit content)");

const Padding = z
  .union([z.number().min(0), z.array(z.number().min(0)).length(4)])
  .describe("Single value or [top, right, bottom, left]");

export const HexColor = z.string().regex(HEX_COLOR).describe("Hex color (#RGB, #RRGGBB, #RRGGBBAA)");

export const Gradient = z.object({
  type: z.enum(["linear", "radial"]),
  angle: z
    .number()
    .optional()
    .describe(
      "Linear only: CSS degrees (0 = to top, 90 = to right, 180 = to bottom, 135 = to bottom right). Default 180",
    ),
  stops: z
    .array(z.object({ color: HexColor, position: z.number().min(0).max(1).describe("0..1") }))
    .min(2)
    .max(16),
});
export type Gradient = z.infer<typeof Gradient>;

export const ImageFill = z.object({
  type: z.literal("image"),
  url: z
    .string()
    .url()
    .describe("https URL of a PNG/JPEG/GIF, or figma://node/<id> to show an existing layer as an image"),
  fit: z.enum(["fill", "fit", "crop"]).optional().describe("Default fill (cover)"),
});
export type ImageFill = z.infer<typeof ImageFill>;

export const Fill = z.union([Color, Gradient, ImageFill]);
export type Fill = z.infer<typeof Fill>;

const Fills = z
  .union([Fill, z.array(Fill).min(1).max(8)])
  .describe("A color, gradient or image, or a list of them painted bottom to top");

/** Text can be a color or a gradient (no images). */
export const TextFill = z.union([Color, Gradient]);
export type TextFill = z.infer<typeof TextFill>;

const Radius = z
  .union([z.number().min(0), z.array(z.number().min(0)).length(4)])
  .describe("Single value or [topLeft, topRight, bottomRight, bottomLeft]");

const Stroke = z.object({
  color: Color,
  width: z
    .union([z.number().positive(), z.array(z.number().min(0)).length(4)])
    .describe("Single value or per side [top, right, bottom, left] (e.g. [0, 0, 1, 0] for a bottom border)"),
  align: z.enum(["inside", "center", "outside"]).optional().describe("Default inside"),
  dash: z.array(z.number().positive()).min(1).max(4).optional().describe("Dash pattern in pixels, e.g. [4, 4]"),
});

export const Shadow = z.object({
  color: Color,
  x: z.number(),
  y: z.number(),
  blur: z.number().min(0),
  spread: z.number().optional(),
  inset: z.boolean().optional().describe("Inner shadow"),
});
export type Shadow = z.infer<typeof Shadow>;

const Shadows = z.union([Shadow, z.array(Shadow).min(1).max(8)]).describe("One shadow or a list (top first, like CSS)");

const TextDecoration = z.enum(["none", "underline", "strikethrough"]);

const base = {
  id: z.string().min(1).describe("Unique id within this render call, e.g. 'card', 'title'"),
  parent: z
    .string()
    .nullable()
    .optional()
    .describe("id of the parent frame defined EARLIER in the list; null/omitted for the root"),
  name: z.string().optional().describe("Layer name shown in Figma"),
  opacity: z.number().min(0).max(1).optional(),
  x: z.number().optional().describe("Only for children of layout 'none' frames or absolute children"),
  y: z.number().optional().describe("Only for children of layout 'none' frames or absolute children"),
  position: z
    .enum(["auto", "absolute"])
    .optional()
    .describe(
      "'absolute' takes a child out of its auto-layout parent's flow (badges, overlays); place it with x/y relative to the parent",
    ),
  fixed: z
    .boolean()
    .optional()
    .describe(
      "Prototype: stays in place while its parent frame scrolls (tab bars, floating buttons, system bars). Absolute children of a scrolling frame",
    ),
  link: z
    .string()
    .max(64)
    .optional()
    .describe("Prototype link: id of the flow page this element navigates to when clicked"),
  visible: z
    .boolean()
    .optional()
    .describe("false hides the layer (it stays in the tree; in auto layout it takes no space)"),
  column: z
    .number()
    .int()
    .min(0)
    .max(50)
    .optional()
    .describe(
      "Grid parent only: 0-based column this layer starts in. Omitted, layers flow left to right, top to bottom",
    ),
  row: z.number().int().min(0).max(200).optional().describe("Grid parent only: 0-based row this layer starts in"),
  columnSpan: z.number().int().min(1).max(50).optional().describe("Grid parent only: columns this layer covers"),
  rowSpan: z.number().int().min(1).max(50).optional().describe("Grid parent only: rows this layer covers"),
  rotation: z
    .number()
    .min(-180)
    .max(180)
    .optional()
    .describe(
      "Clockwise degrees, like CSS rotate (a tilted card, a ribbon). Only for absolute children and children of layout 'none' frames: a rotated layer in the flow fights auto layout, so it is ignored there",
    ),
  toggle: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe("Inside a component: a boolean property with this name shows or hides this layer (e.g. 'Leading icon')"),
};

// ---------- property groups (shared by node schemas and the update tool) ----------

const GridTrack = z
  .union([z.number().positive(), z.enum(["fill", "hug"])])
  .describe("Pixels, 'fill' (an equal share of the leftover space, like 1fr) or 'hug' (fit the content)");

const frameProps = {
  layout: z
    .enum(["vertical", "horizontal", "grid", "none"])
    .optional()
    .describe(
      "Auto layout direction; default vertical. 'grid' is Figma's grid auto layout (CSS grid): set columns, and children can span cells",
    ),
  columns: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Grid layout: number of columns (default 2). Rows come from the children, as in CSS grid"),
  columnSizes: z
    .array(GridTrack)
    .max(50)
    .optional()
    .describe(
      "Grid layout: width of each column, left to right (default: every column 'fill', i.e. equal columns). Fewer entries than columns leaves the rest 'fill'",
    ),
  rowSizes: z
    .array(GridTrack)
    .max(50)
    .optional()
    .describe("Grid layout: height of each row, top to bottom (default: every row 'hug')"),
  columnGap: z
    .number()
    .min(0)
    .optional()
    .describe("Grid layout: space between columns; gap is the space between rows. Default: the same as gap"),
  gap: z.number().optional().describe("Space between children; negative values overlap them (avatar stacks)"),
  padding: Padding.optional(),
  mainAlign: z.enum(["start", "center", "end", "space-between"]).optional(),
  crossAlign: z.enum(["start", "center", "end"]).optional(),
  wrap: z.boolean().optional().describe("Wrap children onto new lines (horizontal layout only)"),
  width: Size.optional(),
  height: Size.optional(),
  fill: Fills.optional(),
  radius: Radius.optional(),
  stroke: Stroke.optional(),
  shadow: Shadows.optional(),
  blur: z.number().min(0).optional().describe("Layer blur radius"),
  backdropBlur: z
    .number()
    .min(0)
    .optional()
    .describe("Background blur radius (frosted glass; needs a translucent fill)"),
  clip: z.boolean().optional(),
  scroll: z
    .enum(["none", "vertical", "horizontal", "both"])
    .optional()
    .describe("Prototype: content that overflows the frame scrolls (a feed, a carousel). Clips the frame"),
  strokeInLayout: z.boolean().optional().describe("Strokes take layout space, like CSS box-sizing: border-box"),
  effectStyle: z
    .string()
    .max(80)
    .optional()
    .describe("Name of a local effect style (e.g. 'shadow/md'); applied instead of shadow when the file has it"),
  gridStyle: z
    .string()
    .max(120)
    .optional()
    .describe(
      "Layout grid style of the file (a name from get_design_context gridStyles, or a library's 'lib:<key>'): the screen's column grid. Empty string removes it",
    ),
  component: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe(
      "Turn this frame into a main component with this name. Frames sharing a name in one render become variants of a component set",
    ),
  variant: z
    .string()
    .max(200)
    .optional()
    .describe("Variant properties of the component, e.g. 'Variant=Outline, Size=Sm'"),
};

const textProps = {
  text: z.string(),
  textStyle: z
    .string()
    .optional()
    .describe("Name of a local text style from get_design_context; overrides font fields"),
  fontSize: z.number().positive().optional(),
  fontWeight: z.number().int().min(100).max(900).optional().describe("100-900"),
  fontFamily: z.string().optional().describe("Default Inter"),
  color: TextFill.optional(),
  italic: z.boolean().optional(),
  decoration: TextDecoration.optional(),
  textCase: z.enum(["none", "upper", "lower", "title"]).optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  lineHeight: z.number().positive().optional().describe("Pixels"),
  letterSpacing: z.number().optional().describe("Pixels"),
  maxLines: z.number().int().positive().optional().describe("Truncate with an ellipsis after this many lines"),
  spans: z
    .array(
      z.object({
        start: z.number().int().min(0),
        end: z.number().int().positive(),
        fontWeight: z.number().int().min(100).max(900).optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().positive().optional(),
        italic: z.boolean().optional(),
        color: TextFill.optional(),
        decoration: TextDecoration.optional(),
        letterSpacing: z.number().optional(),
      }),
    )
    .max(200)
    .optional()
    .describe(
      "Rich text: style overrides for character ranges [start, end) of text, e.g. a bold word or a colored link",
    ),
  width: Size.optional().describe("'fill' for paragraphs that should wrap, 'hug' for single-line labels"),
  property: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe("Inside a component: expose this text as a text property with this name (e.g. 'Label')"),
};

// ---------- node types ----------

export const FrameNode = z.object({ ...base, type: z.literal("frame"), ...frameProps });

export const TextNode = z.object({ ...base, type: z.literal("text"), ...textProps });

export const ShapeNode = z.object({
  ...base,
  type: z.enum(["rect", "ellipse"]),
  width: Size,
  height: Size,
  fill: Fills.optional(),
  radius: Radius.optional(),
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
    .describe(
      "Iconify id '<set>:<name>', e.g. 'lucide:check', 'lucide:arrow-right', 'mdi:github'. Prefer the lucide set",
    ),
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
      "https URL of a PNG/JPEG/GIF, or figma://node/<id> to show an existing layer (a screen) as an image, e.g. in slides and specs. For placeholder photos use https://picsum.photos/seed/<word>/<w>/<h> with the node's pixel size",
    ),
  width: Size,
  height: Size,
  fit: z.enum(["fill", "fit", "crop"]).optional().describe("Default fill (cover)"),
  radius: Radius.optional(),
});

export const InstanceNode = z.object({
  ...base,
  type: z.literal("instance"),
  componentId: z
    .string()
    .describe('id of a component or component set from get_design_context; a team library one is "lib:<key>"'),
  properties: z
    .record(z.string(), z.union([z.string(), z.boolean()]))
    .optional()
    .describe(
      "Component property values keyed exactly as listed by get_design_context (variants, text, booleans, instance swaps as a component id)",
    ),
  width: Size.optional(),
  height: Size.optional(),
  swap: z
    .string()
    .min(1)
    .max(40)
    .optional()
    .describe(
      "Inside a component: an instance-swap property with this name lets each instance put another component here (icons)",
    ),
  color: Color.optional().describe("Recolor the vectors of this instance (icon instances); a token keeps it themeable"),
  scale: z
    .number()
    .positive()
    .max(16)
    .optional()
    .describe("Scale the instance and its contents like the scale tool (an icon component at another size)"),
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

/** Component creation only happens in render, so the update tool gets the frame properties without it. */
const { component: _component, variant: _variant, ...frameUpdateProps } = frameProps;

/** Properties that can be changed on an existing node with the update tool. */
export const UpdateProps = z
  .object({
    name: z.string(),
    opacity: z.number().min(0).max(1),
    visible: z.boolean(),
    x: z.number(),
    y: z.number(),
    position: base.position,
    rotation: base.rotation,
    column: base.column,
    row: base.row,
    columnSpan: base.columnSpan,
    rowSpan: base.rowSpan,
    ...frameUpdateProps,
    text: textProps.text,
    textStyle: textProps.textStyle,
    fontSize: textProps.fontSize,
    fontWeight: textProps.fontWeight,
    fontFamily: textProps.fontFamily,
    color: textProps.color,
    italic: textProps.italic,
    decoration: textProps.decoration,
    textCase: textProps.textCase,
    align: textProps.align,
    lineHeight: textProps.lineHeight,
    letterSpacing: textProps.letterSpacing,
    maxLines: textProps.maxLines,
    spans: textProps.spans,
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
  page: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe("Page to draw on (created if missing). Default: the current page"),
  section: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "Section to place the new design in (created if missing), next to the designs already in it. Ignored with replaceId",
    ),
  mode: z
    .string()
    .min(1)
    .max(60)
    .optional()
    .describe("Variable mode for the root, e.g. 'Dark': every collection with a mode of that name renders in it"),
  beside: z
    .object({ id: z.string(), side: z.enum(["right", "below"]).default("right") })
    .optional()
    .describe(
      "Place the new design next to this node (its variants, states and other viewports sit together). Ignored with replaceId",
    ),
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

/** Layers to change together: "on every screen", "all the primary buttons", "every price". */
export const FindLayersInput = z.object({
  like: z
    .string()
    .optional()
    .describe(
      "Figma id of a layer: find the layers like it on the other screens (same name and type; instances of the same component)",
    ),
  name: z
    .string()
    .max(100)
    .optional()
    .describe("Layer name, case-insensitive; * matches anything ('Header', 'Price*')"),
  type: z.enum(["frame", "text", "instance", "rectangle", "ellipse", "vector", "component", "group"]).optional(),
  text: z.string().max(200).optional().describe("Text layers whose text contains this (case-insensitive)"),
  component: z.string().max(100).optional().describe("Instances of the component (set) with this name"),
  fill: z.string().max(80).optional().describe("Layers filled with this color (#RRGGBB) or bound to this $token"),
  within: z
    .array(z.string())
    .max(60)
    .optional()
    .describe("Only inside these frames (Figma ids). Default: every screen of the current page"),
  allPages: z.boolean().optional().describe("Search every page of the file, not just the current one"),
  limit: z.number().int().min(1).max(500).optional().describe("Most matches to return (default 200)"),
});
export type FindLayersInput = z.infer<typeof FindLayersInput>;

export interface FoundLayer {
  id: string;
  name: string;
  type: string;
  /** The screen (top-level frame) it is on. */
  screen: string;
  screenId: string;
  text?: string;
}

export const GetSelectionInput = z.object({
  ids: z
    .array(z.string())
    .max(10)
    .optional()
    .describe("Read these layers (Figma ids) instead of the current selection"),
  dsl: z
    .boolean()
    .optional()
    .describe("Also return the flat DSL (exact Figma properties of every layer). Default: HTML only"),
});
export type GetSelectionInput = z.infer<typeof GetSelectionInput>;

export const ScreenshotInput = z.object({
  nodeId: z.string().optional().describe("Figma node id; default = last rendered root or current selection"),
});
export type ScreenshotInput = z.infer<typeof ScreenshotInput>;

export const GetDesignContextInput = z.object({
  includeComponents: z
    .boolean()
    .optional()
    .describe("Also list components from every page (slower on big files). Default true"),
  animation: z
    .boolean()
    .optional()
    .describe(
      "Also list what each animation style takes (its props and their defaults), for the motion tool. Default false: their names only",
    ),
});
export type GetDesignContextInput = z.infer<typeof GetDesignContextInput>;

export const GetPageOverviewInput = z.object({});

const Easing = z
  .union([
    z.enum([
      "ease-out",
      "ease-in",
      "ease-in-out",
      "linear",
      "ease-out-back",
      "ease-in-back",
      "ease-in-out-back",
      "gentle",
      "quick",
      "bouncy",
      "slow",
    ]),
    z.array(z.number()).length(4).describe("Cubic bezier [x1, y1, x2, y2]"),
  ])
  .describe(
    "Easing: ease-out for things entering, ease-in for leaving, springs (gentle, quick, bouncy, slow) for playful UI",
  );

const ProtoValue = z.union([z.boolean(), z.number(), z.string().max(200)]);

/** A change to a prototype variable when an interaction fires. */
const VariableSet = z.object({
  variable: z.string().max(60).describe("Variable name (from variables, or one the file has)"),
  to: ProtoValue.optional().describe("Set to this value"),
  add: z.number().optional().describe("Number variables: add this (negative subtracts), e.g. a cart count"),
  toggle: z.boolean().optional().describe("Boolean variables: flip it (true/false)"),
});

/** The second branch of a conditional interaction (no nesting). */
const ElseAction = z.object({
  action: z.enum(["navigate", "overlay", "swap", "scroll-to", "change-to", "back", "close", "url", "set-mode", "none"]),
  targetId: z.string().optional(),
  url: z.string().max(500).optional(),
  mode: z.string().max(60).optional(),
  set: z.array(VariableSet).max(5).optional(),
});

export const PrototypeInput = z.object({
  interactions: z
    .array(
      z.object({
        nodeId: z
          .string()
          .describe("Figma id of the element that reacts (a button, a card, a whole frame for after-delay)"),
        trigger: z.enum([
          "click",
          "hover",
          "press",
          "drag",
          "after-delay",
          "mouse-enter",
          "mouse-leave",
          "mouse-down",
          "mouse-up",
          "key",
        ]),
        delayMs: z
          .number()
          .min(0)
          .max(60_000)
          .optional()
          .describe("after-delay: wait before the action (default 800); mouse-*: delay"),
        key: z
          .string()
          .max(20)
          .optional()
          .describe("trigger key: a key name like 'ArrowRight', 'Enter', 'Escape' or a single character"),
        action: z
          .enum(["navigate", "overlay", "swap", "scroll-to", "change-to", "back", "close", "url", "set-mode", "none"])
          .describe(
            "set-mode: switch a variable mode (e.g. 'Dark') in the prototype; none: only change variables (set)",
          ),
        mode: z.string().max(60).optional().describe("set-mode: the mode name, e.g. 'Dark'"),
        set: z
          .array(VariableSet)
          .max(5)
          .optional()
          .describe("Change prototype variables when it fires (before the action): counters, toggles, selections"),
        if: z
          .object({
            variable: z.string().max(60),
            op: z.enum(["==", "!=", ">", "<", ">=", "<="]),
            value: ProtoValue,
          })
          .optional()
          .describe("Only when this holds (set and action); otherwise else runs"),
        else: ElseAction.optional(),
        targetId: z
          .string()
          .optional()
          .describe(
            "Figma id: the frame to go to (navigate, overlay, swap), the node to scroll to, or the variant to change to (change-to, on a variant of a component set)",
          ),
        url: z.string().max(500).optional(),
        animation: z
          .object({
            type: z
              .enum([
                "smart-animate",
                "dissolve",
                "instant",
                "move-in",
                "move-out",
                "push",
                "slide-in",
                "slide-out",
                "scroll-animate",
              ])
              .default("smart-animate"),
            direction: z
              .enum(["left", "right", "up", "down"])
              .optional()
              .describe("move/push/slide: the direction the content travels"),
            durationMs: z.number().min(0).max(10_000).default(300),
            easing: Easing.default("ease-out"),
          })
          .optional()
          .describe(
            "Default: smart animate, 300ms, ease-out. Smart animate morphs layers with the same name between the two frames",
          ),
      }),
    )
    .max(100)
    .default([]),
  replace: z.boolean().default(true).describe("Replace each node's existing interactions (default) or add to them"),
  variables: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        type: z.enum(["boolean", "number", "string"]),
        value: ProtoValue.describe("Starting value"),
      }),
    )
    .max(30)
    .optional()
    .describe(
      "Prototype state as Figma variables (collection 'Prototype'), created or reset: isLoggedIn, cartCount, selectedPlan…",
    ),
  bind: z
    .array(
      z.object({
        nodeId: z.string(),
        property: z
          .enum(["text", "visible"])
          .describe("text: a text layer shows the variable; visible: shown while true"),
        variable: z.string().max(60),
      }),
    )
    .max(60)
    .optional()
    .describe("Layers that follow a variable: a badge showing cartCount, a panel visible while isOpen"),
  startFrames: z
    .array(z.object({ frameId: z.string(), name: z.string().min(1).max(100) }))
    .max(10)
    .optional()
    .describe("Flow starting points for Present"),
  scroll: z
    .array(
      z.object({
        frameId: z.string(),
        overflow: z.enum(["none", "vertical", "horizontal", "both"]),
        fixedChildren: z.number().int().min(0).max(50).optional(),
      }),
    )
    .max(50)
    .optional()
    .describe(
      "Scrolling inside frames (carousels: horizontal) and how many of the frame's first children stay fixed (headers, tab bars)",
    ),
});
export type PrototypeInput = z.infer<typeof PrototypeInput>;

const MotionValue = z.union([z.number(), HexColor]);

export const MotionInput = z.object({
  tracks: z
    .array(
      z.object({
        nodeId: z.string().describe("Figma id of a layer inside a top-level frame (the frame's timeline)"),
        property: z
          .enum([
            "opacity",
            "x",
            "y",
            "scale",
            "scale-x",
            "scale-y",
            "rotation",
            "width",
            "height",
            "radius",
            "fill",
            "gap",
          ])
          .describe(
            "x / y move the layer relative to its place (px); scale 1 = 100%; rotation in degrees; fill is a hex color",
          ),
        keyframes: z
          .array(
            z.object({
              at: z.number().min(0).max(120).describe("Seconds on the timeline"),
              value: MotionValue,
              easing: Easing.optional().describe("Easing into this keyframe"),
            }),
          )
          .min(1)
          .max(30),
      }),
    )
    .max(200)
    .default([]),
  styles: z
    .array(
      z.object({
        nodeId: z.string(),
        style: z
          .string()
          .min(1)
          .max(80)
          .describe("Name of a Figma animation style (listed by get_design_context as animationStyles)"),
        durationSec: z.number().min(0).max(60).optional(),
        offsetSec: z.number().min(0).max(120).optional().describe("Start time on the timeline"),
        props: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
      }),
    )
    .max(100)
    .default([]),
  clear: z.array(z.string()).max(200).optional().describe("Figma ids whose Motion tracks and styles to remove first"),
});
export type MotionInput = z.infer<typeof MotionInput>;

export const DuplicateInput = z.object({
  nodeId: z.string().describe("Figma id of the frame to copy"),
  name: z.string().max(100).optional(),
  mode: z
    .string()
    .max(60)
    .optional()
    .describe("Variable mode for the copy, e.g. 'Dark' to check the design in dark mode"),
  side: z.enum(["right", "below"]).default("right").describe("Where the copy goes, next to the original"),
});
export type DuplicateInput = z.infer<typeof DuplicateInput>;

export const GetTextsInput = z.object({
  nodeId: z.string().describe("Figma id of a frame: every text layer inside it, in reading order"),
});
export type GetTextsInput = z.infer<typeof GetTextsInput>;

const ANNOTATION_PROPERTIES = [
  "width",
  "height",
  "maxWidth",
  "minWidth",
  "fills",
  "strokes",
  "effects",
  "cornerRadius",
  "textStyleId",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "itemSpacing",
  "padding",
  "layoutMode",
  "opacity",
  "mainComponent",
] as const;

export const AnnotateInput = z.object({
  notes: z
    .array(
      z.object({
        nodeId: z.string(),
        text: z
          .string()
          .max(2000)
          .describe("Markdown: behavior, states, rules, accessibility (focus order, labels), content notes"),
        category: z
          .string()
          .max(40)
          .optional()
          .describe("e.g. Behavior, Interaction, Accessibility, Content, Spec (created if missing)"),
        properties: z
          .array(z.enum(ANNOTATION_PROPERTIES))
          .max(8)
          .optional()
          .describe("Measured properties Dev Mode shows with the note"),
      }),
    )
    .max(100),
  replace: z.boolean().default(true).describe("Replace a node's existing annotations (default) or add to them"),
});
export type AnnotateInput = z.infer<typeof AnnotateInput>;

export const OrganizeInput = z.object({
  pages: z
    .array(
      z.object({
        name: z
          .string()
          .min(1)
          .max(100)
          .describe("Page name, created if missing (e.g. 'Cover', 'Flows', 'Components', 'Archive')"),
        moveIds: z
          .array(z.string())
          .max(200)
          .optional()
          .describe("Top-level frames or sections to move onto this page"),
      }),
    )
    .max(30)
    .describe("Pages in the order they should appear; pages not listed keep their place after these"),
  rename: z
    .array(z.object({ id: z.string(), name: z.string().min(1).max(100) }))
    .max(500)
    .optional()
    .describe("Layer renames"),
});
export type OrganizeInput = z.infer<typeof OrganizeInput>;

export const SaveVersionInput = z.object({
  title: z.string().min(1).max(100),
  description: z.string().max(1000).optional(),
});
export type SaveVersionInput = z.infer<typeof SaveVersionInput>;

export const ComponentizeInput = z.object({
  ids: z
    .array(z.string())
    .min(1)
    .max(100)
    .describe(
      "Figma ids of repeated frames (from audit_design_system's repeated list): the first becomes the main component, the others its instances",
    ),
  name: z.string().min(1).max(80).describe("Component name, e.g. 'Product card'"),
  componentId: z
    .string()
    .optional()
    .describe("An existing main component: every frame becomes its instance (the same block on another page)"),
  page: z
    .string()
    .max(100)
    .optional()
    .describe(
      "Keep the new main component on this page (e.g. 'Design System') and make every frame, the first too, an instance. With componentId: where a new main component goes when the frames' layout no longer matches that component's",
    ),
});
export type ComponentizeInput = z.infer<typeof ComponentizeInput>;

export const AuditInput = z.object({
  nodeId: z.string().optional().describe("Frame to audit; default: every top-level frame on the current page"),
  fix: z
    .boolean()
    .default(false)
    .describe("Bind values that exactly match a token (colors, text styles, spacing, radius) in place"),
});
export type AuditInput = z.infer<typeof AuditInput>;

export const StickyNotesInput = z.object({
  title: z.string().max(100).optional().describe("A section around the notes, e.g. 'Ideas: onboarding'"),
  groups: z
    .array(
      z.object({
        name: z.string().max(60).describe("Column heading, e.g. 'Pains' or 'Ideas'"),
        color: z.enum(["yellow", "orange", "green", "blue", "violet", "pink", "gray", "red", "teal"]).default("yellow"),
        notes: z.array(z.string().min(1).max(300)).min(1).max(40),
      }),
    )
    .min(1)
    .max(10),
});
export type StickyNotesInput = z.infer<typeof StickyNotesInput>;

export const CheckDesignInput = z.object({
  nodeId: z
    .string()
    .optional()
    .describe("Figma node id of the frame to check; default = last rendered design, else the selection"),
});
export type CheckDesignInput = z.infer<typeof CheckDesignInput>;

// ---------- internal canvas tools (the companion calls them; never offered to models) ----------

const TokenMeta = {
  /** Shown in Dev Mode code snippets (WEB), e.g. "var(--primary)". */
  codeSyntax: z.string().max(120).optional(),
  description: z.string().max(300).optional(),
};

const Rename = z.object({ from: z.string().min(1).max(80), to: z.string().min(1).max(80) });

/** Writes the project's design system into the file: color variables (one value per mode), radius variables and text styles. */
export const ApplyDesignSystemInput = z.object({
  collection: z.string().min(1).max(60),
  /**
   * The project wrote its system into this file before: same-named variables and styles are its own,
   * from an older version. Without it, a same-named collection or style the user made stops the apply
   * (it would be overwritten).
   */
  adopt: z.boolean().default(false),
  modes: z.array(z.string().min(1).max(30)).min(1).max(4),
  colors: z
    .array(z.object({ name: z.string().min(1).max(80), values: z.array(HexColor).min(1), ...TokenMeta }))
    .max(200),
  numbers: z
    .array(z.object({ name: z.string().min(1).max(80), value: z.number(), ...TokenMeta }))
    .max(150)
    .default([]),
  strings: z
    .array(z.object({ name: z.string().min(1).max(80), value: z.string().max(120), ...TokenMeta }))
    .max(20)
    .default([]),
  textStyles: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        fontFamily: z.string(),
        fontWeight: z.number().int().min(100).max(900),
        fontSize: z.number().positive(),
        lineHeight: z.number().positive(),
        letterSpacing: z.number().optional(),
        textCase: z.enum(["none", "upper", "lower", "title"]).optional(),
        description: z.string().max(300).optional(),
        /** Variables (by name) to bind the style's fontSize / fontWeight / fontFamily to. */
        bind: z
          .object({
            fontSize: z.string().optional(),
            fontWeight: z.string().optional(),
            fontFamily: z.string().optional(),
          })
          .optional(),
      }),
    )
    .max(120)
    .default([]),
  effectStyles: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        description: z.string().max(300).optional(),
        shadows: z.array(Shadow).min(1).max(8),
      }),
    )
    .max(20)
    .default([]),
  /** Layout grid styles: the column grid of a screen, and the baseline grid. */
  gridStyles: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        description: z.string().max(300).optional(),
        grids: z
          .array(
            z.discriminatedUnion("pattern", [
              z.object({
                pattern: z.enum(["columns", "rows"]),
                count: z.number().int().min(1).max(24),
                /** Space between the tracks (px). */
                gutter: z.number().min(0).max(400),
                /** Margin on both sides (px); the tracks stretch between them. */
                margin: z.number().min(0).max(400).default(0),
              }),
              z.object({ pattern: z.literal("grid"), size: z.number().positive().max(400) }),
            ]),
          )
          .min(1)
          .max(3),
      }),
    )
    .max(8)
    .default([]),
  /** Earlier names to rename in place (keeps every binding). */
  renames: z
    .object({ variables: z.array(Rename).default([]), textStyles: z.array(Rename).default([]) })
    .default({ variables: [], textStyles: [] }),
});
export type ApplyDesignSystemInput = z.infer<typeof ApplyDesignSystemInput>;

/** Point every instance of the old component sets at the same-named variants of the new ones, then delete the old sets. */
export const SwapComponentsInput = z.object({
  from: z.array(z.string()).max(100),
  to: z.array(z.string()).max(100),
  removeIds: z
    .array(z.string())
    .max(20)
    .default([])
    .describe("Other nodes to delete afterwards (the old component library frame)"),
});
export type SwapComponentsInput = z.infer<typeof SwapComponentsInput>;

/** Connect a flow's pages as a prototype: elements marked with `link` navigate to the target page's frame. */
export const LinkFlowInput = z.object({
  name: z.string().min(1).max(100),
  pages: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        frameId: z.string().min(1),
        presentation: z.enum(["screen", "sheet", "modal"]).optional(),
      }),
    )
    .min(1)
    .max(60),
  startFrameId: z.string().min(1),
  /** Navigation feel: iOS push, Android slide, web smart animate. */
  platform: z.enum(["ios", "android", "web"]).optional(),
});
export type LinkFlowInput = z.infer<typeof LinkFlowInput>;

/** Which of these node ids still exist (the user may have deleted generated components). */
export const NodesExistInput = z.object({ ids: z.array(z.string()).max(200) });
export type NodesExistInput = z.infer<typeof NodesExistInput>;

// ---------- tool registries ----------

/** Canvas tools the companion runs itself (never offered to models). */
export const INTERNAL_TOOL_INPUTS = {
  apply_design_system: ApplyDesignSystemInput,
  swap_components: SwapComponentsInput,
  nodes_exist: NodesExistInput,
  /** How much of a design system the file holds already (`FileDesignSummary`). */
  file_design_system: z.object({}),
  /** Fonts, colors and radii the existing designs use (`DesignSurvey`). */
  survey_designs: z.object({}),
  /** Size and type of nodes (render_html uses a replaced node's width by default). */
  node_info: NodesExistInput,
  link_flow: LinkFlowInput,
  /** Interactive components: State=Default variants change to their Hover / Pressed siblings on hover / press. */
  wire_states: z.object({ setIds: z.array(z.string()).max(60) }),
  /**
   * Edit tracking: the frames changed since the last ask, and forgets them (`UserEdits`). Without
   * `agent`, the ones the user edited by hand; with it, the ones the agent's tools changed.
   */
  user_edits: z.object({ agent: z.boolean().optional() }),
  /** Self-test: what Figma stored on a node (reactions, annotations, bound variables, fills). */
  inspect_node: z.object({ id: z.string() }),
  /** Self-test: go back to the page the user was on and remove the scratch page (only pages named "9design · Self-test…"). */
  selftest_cleanup: z.object({
    pageName: z.string(),
    returnToPage: z.string().optional(),
    nodeIds: z.array(z.string()).max(50).optional(),
  }),
  /** The team kit stored in the file (shared plugin data on the document). */
  kit_read: z.object({}),
  /** Switch to an existing page by name (none: stay); returns the page that was current, so a background step can put the user back. */
  use_page: z.object({ name: z.string().max(100).optional() }),
  /** Usability tests: the interactive elements of frames and where they lead. */
  prototype_map: z.object({ frameIds: z.array(z.string()).min(1).max(40) }),
  /** FigJam: a diagram from native shapes and connectors, laid out by the companion. */
  figjam_diagram: z.object({
    title: z.string().max(100),
    nodes: z
      .array(
        z.object({
          id: z.string(),
          label: z.string(),
          detail: z.string().optional(),
          kind: z.string(),
          x: z.number(),
          y: z.number(),
          w: z.number(),
          h: z.number(),
        }),
      )
      .max(80),
    edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).max(200),
  }),
  kit_write: z.object({ kit: z.string().max(100_000) }),
} as const;

export type InternalToolName = keyof typeof INTERNAL_TOOL_INPUTS;

/**
 * `user_edits`: ids of the changed nodes and every ancestor up to the page (the tracked frames are
 * among them), or `all` when a change could not be placed (a deleted layer has no parent left).
 */
export interface UserEdits {
  ids: string[];
  all: boolean;
}

/** Tools executed by the plugin on the canvas. */
export const TOOL_INPUTS = {
  render: RenderInput,
  update: UpdateInput,
  get_selection: GetSelectionInput,
  screenshot: ScreenshotInput,
  get_design_context: GetDesignContextInput,
  get_page_overview: GetPageOverviewInput,
  check_design: CheckDesignInput,
  prototype: PrototypeInput,
  motion: MotionInput,
  duplicate: DuplicateInput,
  get_texts: GetTextsInput,
  annotate: AnnotateInput,
  organize: OrganizeInput,
  save_version: SaveVersionInput,
  audit_design_system: AuditInput,
  componentize: ComponentizeInput,
  sticky_notes: StickyNotesInput,
  find_layers: FindLayersInput,
} as const;

export type ToolName = keyof typeof TOOL_INPUTS;
/** Everything the plugin can execute: model tools plus internal ones. */
export type CanvasToolName = ToolName | InternalToolName;

/**
 * The Zod-free name lists the plugin UI uses (`constants.ts`) must name exactly these tools: this
 * stops compiling if a tool is added on one side only (`dsl.test.ts` checks it at runtime too).
 */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
type _ToolNamesMatch = Assert<Same<ToolName, (typeof TOOL_NAMES)[number]>>;
type _InternalToolNamesMatch = Assert<Same<InternalToolName, (typeof INTERNAL_TOOL_NAMES)[number]>>;

// ---------- tool results ----------

/** A component (set) created by a render call. */
export interface CreatedComponent {
  name: string;
  id: string;
  /** componentPropertyDefinitions: variant options and text property keys ("Label#12:3"). */
  properties: Record<string, { type: string; options?: string[]; default?: string | boolean }>;
}

/** Result of a render tool call. */
export interface RenderResult {
  rootId: string;
  /** DSL id → Figma node id */
  created: Record<string, string>;
  warnings: string[];
  components?: CreatedComponent[];
}

/** One problem found by check_design. Severity P0 (worst) to P3: P1 major, P2 minor, P3 polish; "slop" marks generic AI-template patterns, "a11y" what a screen reader or a keyboard meets. */
export interface CheckFinding {
  rule: string;
  severity: "P0" | "P1" | "P2" | "P3";
  kind: "quality" | "slop" | "a11y";
  nodeId: string;
  layer: string;
  detail: string;
  fix: string;
  /** Only wrong in this variable mode (e.g. "Dark"); absent for what the design shows now. */
  mode?: string;
}

export interface CheckResult {
  root: { id: string; name: string; width: number; height: number };
  /** The root's direct children (for section-by-section screenshots). */
  sections: { id: string; name: string; y: number; height: number }[];
  findings: CheckFinding[];
  counts: Record<"P0" | "P1" | "P2" | "P3", number>;
  checkedNodes: number;
  /** The other variable mode the colors were measured in as well, when the theme has one. */
  otherMode?: string;
  note: string;
}

/** Result of a screenshot tool call; the companion turns it into an image block. */
export interface ScreenshotResult {
  kind: "image";
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  base64: string;
  width: number;
  height: number;
  /** Text that goes to the model with the image (companion tools that return a picture and a description). */
  text?: string;
}
