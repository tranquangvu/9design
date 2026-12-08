import type { CreatedComponent, DslNode, RenderInput, RenderResult } from "@9design/shared";
import { iconAssetKey, type AssetMap } from "@9design/shared/constants";
import { solid } from "./color";
import {
  applyCommon,
  applyFrame,
  applyInstanceProps,
  applyLayoutPlacement,
  applyRadius,
  applyShape,
  applyText,
  assetImage,
  attempt,
  isAutoLayout,
  newCtx,
  type Ctx,
  type Props,
} from "./props";
import { applyMode, boundOpacitiesOf, matchMainOpacities, restoreOpacitiesOf, usePage } from "./design";
import { appendToGrid, applyGridTracks, planGrids, type GridPlan } from "./grid";
import { nodeImage, placeBeside } from "./canvas";
import { fitSection, LINK_KEY, placeInSection } from "./flow";
import { forgetLibraryComponentsInUse, importLibraryComponent, LIB } from "./libraries";
import { captureProto, restoreProto, type ProtoSnapshot } from "./keep-proto";
import { setPaints } from "./tokens";

/** Marks an image layer drawn as a gray placeholder because its image could not be downloaded. */
export const PLACEHOLDER_KEY = "9design:placeholder";

let lastRenderedId: string | null = null;
export const getLastRenderedId = () => lastRenderedId;
export const setLastRenderedId = (id: string) => void (lastRenderedId = id);

const FIT = { fill: "FILL", fit: "FIT", crop: "CROP" } as const;

/** Draw a DSL tree as new nodes (or in place of `replaceId`); a failure before placement leaves nothing behind. */
export async function render(input: RenderInput, assets: AssetMap = {}): Promise<RenderResult> {
  const ctx = newCtx(assets);
  validateTree(input.nodes);
  ctx.svgs = repeatedSvgs(input.nodes, assets);
  // A new library instance changes which library components the file uses.
  forgetLibraryComponentsInUse();
  if (input.page) await usePage(input.page);

  const created = new Map<string, SceneNode>();
  let root: SceneNode | null = null;
  // Grid frames place their children by cell, so the cells are worked out before anything is created.
  const grids = planGrids(input.nodes);
  /** Prototype of the layers being replaced, put back once the new tree is final. */
  let carried: ProtoSnapshot | null;
  try {
    // 1. Create every node and build the hierarchy.
    for (const spec of input.nodes) {
      const node = await create(spec, ctx, grids.get(spec.id));
      created.set(spec.id, node);
      if (!spec.parent) {
        root = node;
        continue;
      }
      const parent = created.get(spec.parent) as FrameNode;
      const cell = spec.parent ? grids.get(spec.parent)?.cells.get(spec.id) : undefined;
      if (cell) appendToGrid(parent, node, cell, ctx);
      else parent.appendChild(node);
    }

    // 2. Put the root in place so sizing can see whether it sits in auto layout.
    const { placement: replaced, proto } = await place(root!, input.replaceId, ctx, input.section, input.beside);
    carried = proto;
    if (input.mode) await applyMode(root!, input.mode, ctx.warnings);

    // 3. Sizing only works once nodes are attached to their auto-layout parents.
    for (const spec of input.nodes) {
      const node = created.get(spec.id)!;
      const auto = spec.type === "frame" && (spec.layout ?? "vertical") !== "none";
      applyLayoutPlacement(node, spec as Props & { width?: never }, ctx, {
        width: spec.type === "text" ? "hug" : auto ? "hug" : undefined,
        height: auto ? "hug" : undefined,
      });
      // A flexible track needs an axis that does not hug, so the tracks follow the frame's own sizing.
      if (grids.has(spec.id)) applyGridTracks(node as FrameNode, spec as Props, ctx);
    }

    // A replacement keeps the way the old node sat in its auto-layout parent (fill, absolute position).
    if (replaced) inheritPlacement(root!, replaced, ctx);
    applyFixed(input.nodes, created, ctx);
  } catch (err) {
    root?.remove();
    // Icons made for uses the render never reached.
    for (const { node } of ctx.svgs?.values() ?? []) if (node && !node.removed) node.remove();
    throw err;
  }

  // 4. Frames marked as components become main components; same-named ones become variants of a set.
  // Turning frames into components and variant sets resets bound paints' opacity to 100%, like a
  // mode switch ("$destructive/10" turned solid red): note them first, set them again after.
  const kept = input.nodes.some((n) => n.type === "frame" && n.component)
    ? [...created].map(([id, node]) => [id, boundOpacitiesOf(node)] as const).filter(([, k]) => k.length)
    : [];
  const components = await makeComponents(input.nodes, created, ctx, root!.id);
  for (const [id, k] of kept) {
    const node = created.get(id);
    if (node && !node.removed) restoreOpacitiesOf(node, k);
  }
  root = created.get(input.nodes.find((n) => !n.parent)!.id)!;

  // The tree is final (components included): the replaced layers' interactions can point at it.
  if (carried) await restoreProto(root, carried, ctx.warnings);

  // A section was fitted when the frame went in, before its auto layout settled on a size: fit it again,
  // so frames that hug their content do not stick out of it (or leave it far too tall).
  if (root.parent?.type === "SECTION") fitSection(root.parent);

  root!.setPluginData("9design:generated", "1");
  figma.currentPage.selection = [root!];
  figma.viewport.scrollAndZoomIntoView([root!]);
  lastRenderedId = root!.id;

  return {
    rootId: root!.id,
    created: Object.fromEntries([...created].map(([id, n]) => [id, n.id])),
    warnings: capped(ctx.warnings),
    ...(components.length ? { components } : {}),
  };
}

/** Warnings sent back with a render: a tree that goes wrong the same way everywhere says so once, not 200 times. */
const MAX_WARNINGS = 30;

function capped(warnings: string[]): string[] {
  if (warnings.length <= MAX_WARNINGS) return warnings;
  return [...warnings.slice(0, MAX_WARNINGS), `(+${warnings.length - MAX_WARNINGS} more)`];
}

/** Main components and variant sets for frames marked `component`, with their text, swap and toggle properties. */
async function makeComponents(
  nodes: DslNode[],
  created: Map<string, SceneNode>,
  ctx: Ctx,
  rootId: string,
): Promise<CreatedComponent[]> {
  const specs = nodes.filter((n): n is Extract<DslNode, { type: "frame" }> => n.type === "frame" && !!n.component);
  if (!specs.length) return [];

  const groups = new Map<string, ComponentNode[]>();
  for (const spec of specs) {
    try {
      const comp = figma.createComponentFromNode(created.get(spec.id)!);
      comp.name = spec.variant?.trim() || spec.component!;
      created.set(spec.id, comp);
      const group = groups.get(spec.component!);
      if (group) group.push(comp);
      else groups.set(spec.component!, [comp]);
    } catch (err) {
      ctx.warnings.push(`"${spec.id}" could not become a component: ${err instanceof Error ? err.message : err}`);
    }
  }

  // The component each layer belongs to (its nearest component frame, itself included), read from the
  // tree once: asking Figma for every layer's ancestors, once per component, took seconds on a kit.
  const specById = new Map(nodes.map((n) => [n.id, n]));
  const members = new Map<string, DslNode[]>();
  for (const n of nodes) {
    if (n.type === "text" ? !n.property : !(n.type === "instance" && n.swap) && !n.toggle) continue;
    for (let s: DslNode | undefined = n; s; s = s.parent ? specById.get(s.parent) : undefined) {
      if (s.type !== "frame" || !s.component) continue;
      if (created.get(s.id)?.type === "COMPONENT") {
        const list = members.get(s.component);
        if (list) list.push(n);
        else members.set(s.component, [n]);
      }
      break;
    }
  }
  const madeHere = new Set([...created.values()].map((n) => n.id));
  const out: CreatedComponent[] = [];
  for (const [name, comps] of groups) {
    let owner: ComponentNode | ComponentSetNode = comps[0]!;
    try {
      if (comps.length > 1 || comps[0]!.name.includes("=")) {
        const parent = comps[0]!.parent as BaseNode & ChildrenMixin;
        // The rows the variants sat in (a row per variant in a component sheet) are left empty by the set.
        const oldParents = [...new Set(comps.map((c) => c.parent).filter((p): p is BaseNode & ChildrenMixin => !!p))];
        const set = figma.combineAsVariants(comps, parent, parent.children.indexOf(comps[0]!));
        set.name = name;
        layoutSet(set, oldParents, madeHere, ctx, rootId);
        owner = set;
      } else owner.name = name;

      // One component property per name and kind; every layer that uses the name refers to it.
      const keys = new Map<string, string>();
      const propertyKey = (id: string, name: string, type: ComponentPropertyType, value: string | boolean) => {
        let key = keys.get(id);
        if (!key) {
          key = owner.addComponentProperty(name, type, value);
          keys.set(id, key);
        }
        return key;
      };
      const own = members.get(name) ?? [];
      const live = (id: string) => {
        const node = created.get(id);
        return node && !node.removed ? node : undefined;
      };

      for (const t of own) {
        if (t.type !== "text" || !t.property) continue;
        const node = live(t.id);
        if (node?.type !== "TEXT") continue;
        const key = propertyKey(t.property!, t.property!, "TEXT", node.characters);
        node.componentPropertyReferences = { ...node.componentPropertyReferences, characters: key };
      }
      // Slots: a nested instance others can be swapped in for (icons), and booleans that show or hide layers.
      for (const spec of own) {
        if (spec.type !== "instance" || !spec.swap) continue;
        const node = live(spec.id);
        if (node?.type !== "INSTANCE") continue;
        const main = await node.getMainComponentAsync();
        if (!main) continue;
        const key = propertyKey(`swap:${spec.swap}`, spec.swap, "INSTANCE_SWAP", main.id);
        node.componentPropertyReferences = { ...node.componentPropertyReferences, mainComponent: key };
      }
      for (const spec of own) {
        const node = spec.toggle ? live(spec.id) : undefined;
        if (!node) continue;
        const key = propertyKey(`toggle:${spec.toggle!}`, spec.toggle!, "BOOLEAN", node.visible);
        node.componentPropertyReferences = { ...node.componentPropertyReferences, visible: key };
      }
    } catch (err) {
      ctx.warnings.push(`Component "${name}": ${err instanceof Error ? err.message : err}`);
    }
    out.push({
      name,
      id: owner.id,
      properties: Object.fromEntries(
        Object.entries(owner.componentPropertyDefinitions).map(([key, d]) => [
          key,
          {
            type: d.type,
            ...(d.variantOptions ? { options: d.variantOptions } : {}),
            default: d.defaultValue as string | boolean,
          },
        ]),
      ),
    });
  }
  return out;
}

/**
 * Variants laid out in a wrapping row, like a component sheet, as wide as the column they are in.
 *
 * The set starts in the first variant's row. A row hugs its content, so a set that fills it would grow
 * as wide as all its variants side by side and stick out of the sheet. It moves up instead, out of the
 * rows this render made, to the column (vertical auto layout) around them, where filling the width
 * means the column's width and the variants wrap. Rows it leaves empty are removed.
 */
function layoutSet(
  set: ComponentSetNode,
  oldParents: (BaseNode & ChildrenMixin)[],
  madeHere: Set<string>,
  ctx: Ctx,
  rootId: string,
) {
  try {
    let branch: SceneNode = set;
    let host = set.parent;
    while (
      host &&
      host.type === "FRAME" &&
      madeHere.has(host.id) &&
      // Never past the render's own root: promoting the set out of it would leave the caller an empty
      // frame, and the row cleanup below would then delete the node whose id the render returns.
      host.id !== rootId &&
      host.layoutMode === "HORIZONTAL" &&
      host.parent &&
      "insertChild" in host.parent
    ) {
      branch = host;
      host = host.parent;
    }
    if (branch !== set && host && "insertChild" in host) host.insertChild(host.children.indexOf(branch), set);
    removeEmptyRows(
      [...oldParents, set.parent].filter((p): p is BaseNode & ChildrenMixin => !!p),
      set,
      madeHere,
      rootId,
    );

    set.layoutMode = "HORIZONTAL";
    set.layoutWrap = "WRAP";
    set.itemSpacing = 16;
    set.counterAxisSpacing = 16;
    set.counterAxisAlignItems = "CENTER";
    set.paddingTop = set.paddingBottom = set.paddingLeft = set.paddingRight = 20;
    if (isAutoLayout(set.parent)) {
      set.layoutSizingHorizontal = "FILL";
      // A column that hugs its content would grow to the set instead: then the set takes the sheet's width.
      const column = set.parent as FrameNode;
      if (column.layoutSizingHorizontal === "HUG") {
        set.layoutSizingHorizontal = "FIXED";
        set.resize(availableWidth(column), set.height);
      }
    }
    set.layoutSizingVertical = "HUG";
  } catch (err) {
    ctx.warnings.push(`Component set "${set.name}" layout: ${err instanceof Error ? err.message : err}`);
  }
}

/** Frames this render made that the set emptied, and the frames they leave empty in turn. */
function removeEmptyRows(
  start: (BaseNode & ChildrenMixin)[],
  set: ComponentSetNode,
  madeHere: Set<string>,
  rootId: string,
) {
  const queue = [...start];
  while (queue.length) {
    const node = queue.shift()!;
    if (node.id === set.id || node.id === rootId || !madeHere.has(node.id) || node.type !== "FRAME" || node.removed)
      continue;
    if (node.children.length) continue;
    const parent = node.parent;
    node.remove();
    if (parent && "children" in parent) queue.push(parent as BaseNode & ChildrenMixin);
  }
}

/** The width inside the nearest ancestor that does not hug its content (the sheet), less the padding on the way. */
function availableWidth(from: FrameNode): number {
  let padding = 0;
  for (let n: BaseNode | null = from; n && n.type === "FRAME"; n = n.parent) {
    padding += n.paddingLeft + n.paddingRight;
    if (n.layoutSizingHorizontal !== "HUG" || !n.parent || n.parent.type !== "FRAME")
      return Math.max(200, n.width - padding);
  }
  return Math.max(200, from.width - padding);
}

const CONTAINERS = new Set(["frame"]);

function validateTree(nodes: DslNode[]) {
  const seen = new Map<string, DslNode>();
  let roots = 0;
  for (const n of nodes) {
    if (seen.has(n.id)) throw new Error(`Duplicate id "${n.id}"`);
    if (n.parent) {
      const parent = seen.get(n.parent);
      if (!parent) throw new Error(`Parent "${n.parent}" of "${n.id}" must appear earlier in the list`);
      if (!CONTAINERS.has(parent.type)) throw new Error(`Parent "${n.parent}" of "${n.id}" must be a frame`);
    } else {
      roots++;
    }
    seen.set(n.id, n);
  }
  if (roots !== 1) throw new Error(`Expected exactly one root node, got ${roots}`);
}

async function create(spec: DslNode, ctx: Ctx, grid?: GridPlan): Promise<SceneNode> {
  const p = spec as Props;
  let node: SceneNode;
  switch (spec.type) {
    case "frame": {
      const f = figma.createFrame();
      await applyFrame(f, p, ctx, true, grid);
      node = f;
      break;
    }
    case "text": {
      const t = figma.createText();
      await applyText(t, p, ctx, true);
      node = t;
      break;
    }
    case "rect":
    case "ellipse": {
      const s = spec.type === "rect" ? figma.createRectangle() : figma.createEllipse();
      s.resize(num(spec.width, 100), num(spec.height, 100));
      await applyShape(s, p, ctx, true);
      node = s;
      break;
    }
    case "image": {
      const r = figma.createRectangle();
      r.resize(num(spec.width, 200), num(spec.height, 150));
      const layerImage = await nodeImage(spec.url, ctx);
      const image = layerImage ?? assetImage(spec.url, ctx);
      if (image) {
        // A layer export shows whole by default (a screen in a slide); a photo fills its frame.
        r.fills = [{ type: "IMAGE", imageHash: image.hash, scaleMode: FIT[spec.fit ?? (layerImage ? "fit" : "fill")] }];
        r.setPluginData("9design:src", spec.url);
      } else {
        const asset = ctx.assets[spec.url];
        r.fills = [solid("#E5E7EB")!];
        r.setPluginData(PLACEHOLDER_KEY, spec.url);
        ctx.warnings.push(
          `Image for "${spec.id}" unavailable (${asset?.kind === "error" ? asset.message : "not downloaded"}); used a placeholder.`,
        );
      }
      applyRadius(r, spec.radius);
      node = r;
      break;
    }
    case "svg":
      node = await createSvg(spec.svg, spec.width, spec.height, spec.color, spec.id, ctx);
      break;
    case "icon": {
      const size = spec.size ?? 24;
      const asset = ctx.assets[iconAssetKey(spec.icon)];
      if (asset?.kind === "svg") node = await createSvg(asset.svg, size, size, spec.color, spec.id, ctx);
      else {
        ctx.warnings.push(
          `Icon "${spec.icon}" unavailable (${asset?.kind === "error" ? asset.message : "not downloaded"}); used a placeholder.`,
        );
        const r = figma.createRectangle();
        r.resize(size, size);
        r.fills = [solid("#D1D5DB")!];
        r.cornerRadius = 4;
        node = r;
      }
      break;
    }
    case "instance":
      node = await createInstance(spec.componentId, p, ctx);
      break;
  }
  node.name = spec.name ?? spec.id;
  if (spec.link) node.setPluginData(LINK_KEY, spec.link);
  applyCommon(node, { ...p, name: undefined });
  return node;
}

async function createInstance(componentId: string, p: Props, ctx: Ctx): Promise<SceneNode> {
  let main: ComponentNode | null = null;
  // A team library component ("lib:<key>"): imported by key, then used like a local one.
  if (componentId.startsWith(LIB)) main = await importLibraryComponent(componentId);
  else {
    const comp = await figma.getNodeByIdAsync(componentId);
    if (comp?.type === "COMPONENT") main = comp;
    else if (comp?.type === "COMPONENT_SET") main = comp.defaultVariant;
  }
  if (!main)
    throw new Error(`"${p.id}": componentId ${componentId} is not a component. Use ids from get_design_context.`);
  const inst = main.createInstance();
  await applyInstanceProps(inst, p, ctx);
  // Its bound paints come at 100% opacity: take the main component's (after the variant is chosen).
  const shown = await inst.getMainComponentAsync();
  if (shown) matchMainOpacities(inst, shown);
  if (typeof p.color === "string") await recolorVectors(inst, p.color, ctx);
  // An icon component at another size: scaled with its vectors and strokes, as the scale tool does.
  const scale = (p as { scale?: number }).scale;
  if (scale && Math.abs(scale - 1) > 0.001) await attempt(ctx, `"${p.id}" scale`, () => inst.rescale(scale));
  return inst;
}

/** Paint every vector of an instance (an icon) with one color or token, keeping the fill/stroke split of the icon. */
async function recolorVectors(node: SceneNode & ChildrenMixin, color: string, ctx: Ctx) {
  const resolved = await ctx.tokens.color(color, ctx.warnings, node.name);
  if (!("paints" in resolved) || !resolved.paints.length) return;
  for (const v of node.findAll((n) => "fills" in n && n.type !== "INSTANCE" && n.type !== "FRAME") as (SceneNode &
    MinimalFillsMixin &
    MinimalStrokesMixin)[]) {
    if (Array.isArray(v.fills) && v.fills.length) setPaints(v, "fills", resolved.paints);
    if (v.strokes.length) setPaints(v, "strokes", resolved.paints);
  }
}

/** SVG markup (inline or a downloaded icon) that more than one node of the tree uses, with its use count. */
function repeatedSvgs(nodes: DslNode[], assets: AssetMap): Map<string, { node: FrameNode | null; uses: number }> {
  const counts = new Map<string, number>();
  for (const n of nodes) {
    const asset = n.type === "icon" ? assets[iconAssetKey(n.icon)] : undefined;
    const markup = n.type === "svg" ? n.svg : asset?.kind === "svg" ? asset.svg : undefined;
    if (markup) counts.set(markup, (counts.get(markup) ?? 0) + 1);
  }
  const out = new Map<string, { node: FrameNode | null; uses: number }>();
  for (const [markup, uses] of counts) if (uses > 1) out.set(markup, { node: null, uses });
  return out;
}

/**
 * The node for one use of SVG markup. Parsing an SVG is the slow part of an icon and a screen repeats
 * the same few icons many times, so repeated markup is parsed once: every use but the last gets a clone
 * of the untouched original, the last use the original itself (so nothing is left over).
 */
function svgNode(markup: string, ctx: Ctx): FrameNode {
  const shared = ctx.svgs?.get(markup);
  if (!shared) return figma.createNodeFromSvg(markup);
  if (!shared.node) shared.node = figma.createNodeFromSvg(markup);
  if (--shared.uses > 0) return shared.node.clone();
  ctx.svgs!.delete(markup);
  return shared.node;
}

async function createSvg(
  markup: string,
  width: number | undefined,
  height: number | undefined,
  color: string | undefined,
  id: string,
  ctx: Ctx,
): Promise<SceneNode> {
  let node: FrameNode;
  try {
    node = svgNode(markup, ctx);
  } catch {
    ctx.warnings.push(`Invalid SVG in "${id}"; inserted a placeholder.`);
    const r = figma.createRectangle();
    r.resize(width ?? 24, height ?? 24);
    return r;
  }
  node.fills = [];
  if (color) {
    // A token binds every painted vector to the variable (or style), so icons follow the theme like text does.
    const resolved = await ctx.tokens.color(color, ctx.warnings, id);
    const paints = "paints" in resolved ? resolved.paints : null;
    if (!paints || paints.length) {
      for (const v of node.findAll((n) => "fills" in n) as (SceneNode &
        GeometryMixin &
        MinimalFillsMixin &
        MinimalStrokesMixin)[]) {
        if (Array.isArray(v.fills) && v.fills.length) {
          if (paints) setPaints(v, "fills", paints);
          else await v.setFillStyleIdAsync((resolved as { styleId: string }).styleId);
        }
        if (v.strokes.length) {
          if (paints) setPaints(v, "strokes", paints);
          else await v.setStrokeStyleIdAsync((resolved as { styleId: string }).styleId);
        }
      }
    }
  }
  if (width || height) node.resize(width ?? node.width, height ?? node.height);
  return node;
}

interface Replaced {
  horizontal?: string;
  vertical?: string;
  absolute: boolean;
  x: number;
  y: number;
}

/**
 * Fixed layers (tab bars, system bars) stay put while their frame scrolls. Figma keeps them as
 * the frame's last children (drawn on top) and counts them with numberOfFixedChildren.
 */
function applyFixed(nodes: DslNode[], created: Map<string, SceneNode>, ctx: Ctx) {
  const byParent = new Map<string, SceneNode[]>();
  for (const spec of nodes) {
    if (!spec.fixed || !spec.parent) continue;
    const node = created.get(spec.id)!;
    const parent = created.get(spec.parent) as FrameNode;
    // In auto layout, moving a flow child to the end would move it in the layout too.
    if (parent.layoutMode !== "NONE" && (node as FrameNode).layoutPositioning !== "ABSOLUTE") {
      ctx.warnings.push(
        `${spec.id}: fixed needs position "absolute" in an auto-layout parent; it scrolls with the content.`,
      );
      continue;
    }
    const fixed = byParent.get(spec.parent);
    if (fixed) fixed.push(node);
    else byParent.set(spec.parent, [node]);
  }
  for (const [parentId, fixed] of byParent) {
    const parent = created.get(parentId) as FrameNode;
    try {
      for (const node of fixed) parent.appendChild(node);
      parent.numberOfFixedChildren = fixed.length;
    } catch (err) {
      ctx.warnings.push(
        `${parentId}: could not fix layers when scrolling: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
}

async function place(
  root: SceneNode,
  replaceId: string | undefined,
  ctx: Ctx,
  section?: string,
  beside?: RenderInput["beside"],
): Promise<{ placement: Replaced | null; proto: ProtoSnapshot | null }> {
  if (replaceId) {
    const old = await figma.getNodeByIdAsync(replaceId);
    if (old && old.type !== "DOCUMENT" && old.type !== "PAGE" && old.parent) {
      const parent = old.parent as BaseNode & ChildrenMixin;
      const oldScene = old as SceneNode;
      const o = oldScene as FrameNode;
      const replaced: Replaced = {
        ...("layoutSizingHorizontal" in o
          ? { horizontal: o.layoutSizingHorizontal, vertical: o.layoutSizingVertical }
          : {}),
        absolute: "layoutPositioning" in o && o.layoutPositioning === "ABSOLUTE",
        x: oldScene.x,
        y: oldScene.y,
      };
      // Before the old layers go: their interactions, flow marks and bound variables.
      const proto = captureProto(oldScene);
      parent.insertChild(parent.children.indexOf(oldScene), root);
      if (!isAutoLayout(parent)) {
        root.x = oldScene.x;
        root.y = oldScene.y;
      }
      old.remove();
      return { placement: isAutoLayout(parent) ? replaced : null, proto };
    }
    ctx.warnings.push(`replaceId "${replaceId}" was not found; created a new design instead.`);
  }
  const anchor = beside ? await figma.getNodeByIdAsync(beside.id) : null;
  if (beside && (!anchor || !("x" in anchor)))
    ctx.warnings.push(`beside "${beside.id}" was not found; placed the design on its own.`);
  if (figma.editorType === "slides") {
    // Figma Slides: each new design is a new slide (designs are drawn 1920×1080).
    const slide = figma.createSlide();
    slide.appendChild(root);
    root.x = 0;
    root.y = 0;
  } else if (anchor && "x" in anchor) placeBeside(root, anchor as SceneNode, beside!.side);
  else if (section) placeInSection(root, section);
  else placeNew(root);
  return { placement: null, proto: null };
}

function inheritPlacement(root: SceneNode, r: Replaced, ctx: Ctx) {
  const n = root as FrameNode;
  try {
    if (r.absolute) {
      n.layoutPositioning = "ABSOLUTE";
      n.x = r.x;
      n.y = r.y;
      return;
    }
    if (r.horizontal === "FILL") n.layoutSizingHorizontal = "FILL";
    if (r.vertical === "FILL") n.layoutSizingVertical = "FILL";
  } catch (err) {
    ctx.warnings.push(`Could not keep the replaced node's sizing: ${err instanceof Error ? err.message : err}`);
  }
}

function placeNew(root: SceneNode) {
  // New design: to the right of everything on the page, aligned to the top.
  const others = figma.currentPage.children.filter((c) => c.id !== root.id);
  if (others.length) {
    root.x = Math.max(...others.map((c) => c.x + c.width)) + 120;
    root.y = Math.min(...others.map((c) => c.y));
  } else {
    root.x = Math.round(figma.viewport.center.x - root.width / 2);
    root.y = Math.round(figma.viewport.center.y - root.height / 2);
  }
}

const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);
