import type {
  ApplyDesignSystemInput,
  CanvasToolName,
  AnnotateInput,
  AuditInput,
  ComponentizeInput,
  StickyNotesInput,
  CheckDesignInput,
  GetSelectionInput,
  DuplicateInput,
  FindLayersInput,
  GetTextsInput,
  OrganizeInput,
  SaveVersionInput,
  MotionInput,
  PrototypeInput,
  LinkFlowInput,
  NodesExistInput,
  SwapComponentsInput,
  GetDesignContextInput,
  RenderInput,
  ScreenshotInput,
  ScreenshotResult,
  UpdateInput,
} from "@9design/shared";
import { ICON_COMPONENT_PREFIX, type AssetMap } from "@9design/shared/constants";
import { toHex } from "./color";
import { auditDesignSystem } from "./audit";
import { componentize } from "./componentize";
import { prototypeMap } from "./protomap";
import { figjamDiagram, stickyNotes } from "./figjam";
import { inspectNode, selftestCleanup } from "./selftest";
import { annotate, duplicate, getTexts, organize, saveVersion } from "./canvas";
import { checkDesign } from "./check";
import { findLayers } from "./find";
import { applyDesignSystem, fileDesignSystem, isOurs, swapComponents } from "./design";
import { libraryComponentsInUse, libraryVariables } from "./libraries";
import { surveyDesigns } from "./survey";
import { linkFlow } from "./flow";
import { animationStyles, motion, prototype, wireStates } from "./motion";
import { getLastRenderedId, render } from "./render";
import { serializeSelection } from "./serialize";
import { update } from "./update";

/** Long edge of screenshots sent to the model (Claude vision works best ≤ 1568px). */
const SCREENSHOT_MAX = 1568;

/**
 * Pixels a screenshot may have. An image costs the model about one token per 750 pixels, so the
 * budget is an area, not an edge: a 1440 × 1182 frame capped by the long edge alone comes back as
 * 1568 × 1288, which is 2,700 tokens. 1,125,000 pixels is ~1,500 tokens, and the design still reads.
 */
const SCREENSHOT_PIXELS = 1_125_000;

/**
 * How far a frame is enlarged at most. Figma re-renders vectors at any scale, but a screen's text is
 * already legible a little above 1×: blowing a 900 × 560 frame up to the long-edge cap (1.74×) only
 * doubles the tokens for pixels that say the same thing.
 */
const SCREENSHOT_UPSCALE = 1.25;

/** The export scale of a screenshot: inside the pixel budget, inside the long edge, never a big enlargement. */
export function screenshotScale(width: number, height: number): number {
  return Math.min(
    SCREENSHOT_UPSCALE,
    Math.sqrt(SCREENSHOT_PIXELS / Math.max(width * height, 1)),
    SCREENSHOT_MAX / Math.max(width, height, 1),
  );
}

const MAX_COMPONENTS = 150;

/** Execute a tool on the canvas. Inputs were already validated with Zod in the UI. */
export async function runTool(name: CanvasToolName, input: unknown, assets: AssetMap): Promise<unknown> {
  switch (name) {
    case "render":
      return render(input as RenderInput, assets);
    case "update":
      return update(input as UpdateInput, assets);
    case "get_selection":
      return serializeSelection((input as GetSelectionInput).ids);
    case "screenshot":
      return screenshot(input as ScreenshotInput);
    case "get_design_context":
      return designContext(input as GetDesignContextInput);
    case "get_page_overview":
      return pageOverview();
    case "check_design":
      return checkDesign(input as CheckDesignInput);
    case "prototype":
      return prototype(input as PrototypeInput);
    case "motion":
      return motion(input as MotionInput);
    case "duplicate":
      return duplicate(input as DuplicateInput);
    case "get_texts":
      return getTexts(input as GetTextsInput);
    case "find_layers":
      return findLayers(input as FindLayersInput);
    case "annotate":
      return annotate(input as AnnotateInput);
    case "organize":
      return organize(input as OrganizeInput);
    case "save_version":
      return saveVersion(input as SaveVersionInput);
    case "audit_design_system":
      return auditDesignSystem(input as AuditInput);
    case "componentize":
      return componentize(input as ComponentizeInput);
    case "apply_design_system":
      return applyDesignSystem(input as ApplyDesignSystemInput);
    case "swap_components":
      return swapComponents(input as SwapComponentsInput);
    case "link_flow":
      return linkFlow(input as LinkFlowInput);
    case "wire_states":
      return wireStates(input as { setIds: string[] });
    case "sticky_notes":
      return stickyNotes(input as StickyNotesInput);
    case "figjam_diagram":
      return figjamDiagram(input as Parameters<typeof figjamDiagram>[0]);
    case "prototype_map":
      return prototypeMap(input as { frameIds: string[] });
    case "use_page": {
      const previous = figma.currentPage.name;
      const name = (input as { name?: string }).name;
      const page = name ? figma.root.children.find((p) => p.name === name) : undefined;
      if (page && page.id !== figma.currentPage.id) await figma.setCurrentPageAsync(page);
      return { previous, current: figma.currentPage.name };
    }
    case "kit_read":
      return { kit: figma.root.getSharedPluginData("9design", "kit") || null };
    case "kit_write":
      figma.root.setSharedPluginData("9design", "kit", (input as { kit: string }).kit);
      return { ok: true };
    case "inspect_node":
      return inspectNode((input as { id: string }).id);
    case "selftest_cleanup":
      return selftestCleanup(input as { pageName: string; returnToPage?: string; nodeIds?: string[] });
    case "node_info": {
      const found = await Promise.all((input as NodesExistInput).ids.map((id) => figma.getNodeByIdAsync(id)));
      return {
        nodes: found.flatMap((n) =>
          n && !n.removed && "width" in n
            ? [
                {
                  id: n.id,
                  name: n.name,
                  type: n.type,
                  width: Math.round(n.width),
                  height: Math.round(n.height),
                  top: topFrame(n).id,
                },
              ]
            : [],
        ),
      };
    }
    case "file_design_system":
      return fileDesignSystem();
    case "survey_designs":
      return surveyDesigns();
    case "nodes_exist": {
      const found = await Promise.all((input as NodesExistInput).ids.map((id) => figma.getNodeByIdAsync(id)));
      return { existing: found.flatMap((n) => (n && !n.removed ? [n.id] : [])) };
    }
  }
}

async function screenshot({ nodeId }: ScreenshotInput): Promise<ScreenshotResult> {
  const id = nodeId ?? getLastRenderedId() ?? figma.currentPage.selection[0]?.id;
  if (!id) throw new Error("Nothing to screenshot: pass nodeId or select a node.");
  const node = await figma.getNodeByIdAsync(id);
  if (!node || !("exportAsync" in node) || !("width" in node)) throw new Error(`Node ${id} cannot be exported.`);

  const scene = node as SceneNode;
  const scale = screenshotScale(scene.width, scene.height);
  const bytes = await scene.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
  return {
    kind: "image",
    mediaType: "image/png",
    base64: figma.base64Encode(bytes),
    width: Math.round(scene.width * scale),
    height: Math.round(scene.height * scale),
  };
}

async function designContext({ includeComponents = true, animation = false }: GetDesignContextInput) {
  const paintStyles = (await figma.getLocalPaintStylesAsync())
    .map((s) => {
      const p = s.paints[0];
      return p?.type === "SOLID" ? { token: `$${s.name}`, color: toHex(p.color, p.opacity ?? 1) } : null;
    })
    .filter(Boolean)
    .slice(0, 200);

  /**
   * A style or variable 9design wrote itself is named after the Tailwind class it stands for, and the
   * design system in the system prompt spells out what every such name holds ("text-sm/font-medium" is
   * 14px/500, "spacing/4" is 16px). Repeating the values here is the same sentence twice: 52 text
   * styles and 63 number variables cost ~2.8k tokens, their names alone ~750. A style the file brought
   * itself says nothing in its name, so it keeps everything.
   */
  let abbreviated = 0;

  const textStyles = (await figma.getLocalTextStylesAsync()).slice(0, 100).map((s) => {
    if (isOurs(s)) {
      abbreviated++;
      return { name: s.name };
    }
    return {
      name: s.name,
      fontFamily: s.fontName.family,
      fontStyle: s.fontName.style,
      fontSize: s.fontSize,
      lineHeight: s.lineHeight.unit === "PIXELS" ? s.lineHeight.value : undefined,
    };
  });

  const colorVariables: { token: string; color?: string }[] = [];
  // Collections once, not one lookup per variable.
  const collections = new Map(
    (await figma.variables.getLocalVariableCollectionsAsync()).map((collection) => [collection.id, collection]),
  );
  for (const v of (await figma.variables.getLocalVariablesAsync("COLOR")).slice(0, 300)) {
    const collection = collections.get(v.variableCollectionId);
    const value = collection && v.valuesByMode[collection.defaultModeId];
    const color =
      value && typeof value === "object" && "r" in value ? toHex(value, "a" in value ? value.a : 1) : undefined;
    colorVariables.push({ token: `$${v.name}`, color });
  }

  // The file's own number scale: designs on these values bind to them (Tokens.number).
  const numberVariables: { name: string; value?: number; scopes?: string }[] = [];
  for (const v of (await figma.variables.getLocalVariablesAsync("FLOAT")).slice(0, 150)) {
    if (isOurs(v)) {
      abbreviated++;
      numberVariables.push({ name: v.name });
      continue;
    }
    const collection = collections.get(v.variableCollectionId);
    const raw = collection && v.valuesByMode[collection.defaultModeId];
    numberVariables.push({
      name: v.name,
      value: typeof raw === "number" ? raw : undefined,
      scopes: v.scopes.join(","),
    });
  }

  const gridStyles = (await figma.getLocalGridStylesAsync()).slice(0, 40).map((s) => ({
    name: s.name,
    grids: s.layoutGrids
      .map((g) => (g.pattern === "GRID" ? `grid ${g.sectionSize}` : `${g.count} ${g.pattern.toLowerCase()}`))
      .join(" + "),
  }));

  // Team libraries: variables of the enabled libraries, and library components the file already uses.
  // One pass over the whole document serves both component lists (dynamic-page access: other pages
  // are not loaded by default).
  let scanned: (ComponentSetNode | ComponentNode | InstanceNode)[] = [];
  if (includeComponents) {
    await figma.loadAllPagesAsync();
    scanned = figma.root.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT", "INSTANCE"] });
  }
  const libVars = await libraryVariables();
  const libComponents = includeComponents
    ? await libraryComponentsInUse(() => scanned.filter((n): n is InstanceNode => n.type === "INSTANCE"))
    : [];
  const library =
    libVars.length || libComponents.length
      ? {
          colorVariables: libVars
            .filter((v) => v.type === "COLOR")
            .slice(0, 300)
            .map((v) => ({ token: `$${v.name}`, library: v.library })),
          numberVariables: libVars
            .filter((v) => v.type === "FLOAT")
            .slice(0, 150)
            .map((v) => v.name),
          components: libComponents,
        }
      : undefined;

  const made = includeComponents
    ? components(scanned.filter((n): n is ComponentSetNode | ComponentNode => n.type !== "INSTANCE"))
    : undefined;
  return {
    colorVariables,
    paintStyles,
    textStyles,
    ...(numberVariables.length ? { numberVariables } : {}),
    ...(gridStyles.length ? { gridStyles } : {}),
    components: made?.components,
    // The icon components are counted, not listed: a design places an icon by its Iconify id.
    ...(made?.icons
      ? {
          iconComponents: `${made.icons} icon components ("${ICON_COMPONENT_PREFIX}lucide:plus", …). Place an icon with <iconify-icon icon="…"> or an icon node, not by component id.`,
        }
      : {}),
    ...(library ? { library } : {}),
    animationStyles: animationStyles(animation),
    // The styles and variables 9design wrote are listed by name: the design system says what they hold.
    ...(abbreviated
      ? {
          ourTokens: `${abbreviated} of the text styles and number variables above are 9design's own, listed by name only: each name is the Tailwind class it stands for (spacing/4 = 16px, text-sm/font-medium = 14px at weight 500), as the design system describes.`,
        }
      : {}),
    hint: 'Use tokens as color values (e.g. fill: "$color/primary"), textStyle names on text nodes, and component ids in instance nodes. Padding, gap, radius and font sizes equal to a numberVariables value bind to it; put a gridStyles name on screens (gridStyle). Team library tokens work the same way ($name); library components and styles use their "lib:<key>" id.',
  };
}

function components(found: (ComponentSetNode | ComponentNode)[]) {
  const out: unknown[] = [];
  let icons = 0;
  for (const c of found) {
    if (c.type === "COMPONENT" && c.parent?.type === "COMPONENT_SET") continue; // variants are listed via their set
    if (c.name.startsWith(".") || c.name.startsWith("_")) continue; // conventionally private
    // An icon component is placed by its Iconify id, never by this id: count it and move on.
    if (c.name.indexOf(ICON_COMPONENT_PREFIX) === 0) {
      icons++;
      continue;
    }
    let properties: Record<string, unknown> = {};
    try {
      properties = Object.fromEntries(
        Object.entries(c.componentPropertyDefinitions).map(([key, def]) => [
          key,
          def.type === "VARIANT"
            ? { type: def.type, options: def.variantOptions, default: def.defaultValue }
            : { type: def.type, default: def.defaultValue },
        ]),
      );
    } catch {
      // definitions can throw on broken component sets; list it without properties
    }
    out.push({
      id: c.id,
      name: c.name,
      page: pageOf(c)?.name,
      width: Math.round(c.width),
      height: Math.round(c.height),
      properties,
    });
    if (out.length >= MAX_COMPONENTS) break;
  }
  return { components: out, icons };
}

/** The outermost node below the page (or a section) that contains `node`. */
function topFrame(node: BaseNode): BaseNode {
  let n = node;
  while (n.parent && n.parent.type !== "PAGE" && n.parent.type !== "SECTION") n = n.parent;
  return n;
}

function pageOf(node: BaseNode): PageNode | null {
  let n: BaseNode | null = node;
  while (n && n.type !== "PAGE") n = n.parent;
  return n as PageNode | null;
}

/** Pages and their top-level frames: a cheap map of the whole file (used by /init). */
async function pageOverview() {
  const pages = [];
  for (const page of figma.root.children.slice(0, 30)) {
    await page.loadAsync();
    const frames = page.children
      .filter((n) => n.type === "FRAME" || n.type === "SECTION" || n.type === "COMPONENT" || n.type === "COMPONENT_SET")
      .slice(0, 40)
      .map((n) => ({ id: n.id, name: n.name, type: n.type, width: Math.round(n.width), height: Math.round(n.height) }));
    pages.push({
      name: page.name,
      current: page.id === figma.currentPage.id,
      topLevelCount: page.children.length,
      frames,
    });
  }
  return { fileName: figma.root.name, pages };
}
