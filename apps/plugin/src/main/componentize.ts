import type { ComponentizeInput } from "@9design/shared";
import { keepOpacities, matchMainOpacities } from "./design";
import { loadNodeFonts } from "./fonts";
import { getLastRenderedId, setLastRenderedId } from "./render";

const SHELF = "Shared components";

/**
 * Turn repeated frames into a component. By default the first becomes the main component (in
 * place) and the others its instances. With `page`, the main component is a copy of the first kept
 * on that page and every frame becomes an instance; with `componentId`, every frame becomes an
 * instance of that existing component (with `page` too, only while its layout is the same: otherwise
 * a new main component is kept on that page, `remade`). Instances keep each copy's own texts, images and nested
 * components such as icons (matched by order) and its sizing.
 *
 * Every frame that became something else leaves behind a node with a new id (`moved`: old → new),
 * so callers holding the old ids (a render's root, the model's ids) can follow it.
 */
export async function componentize({ ids, name, componentId, page }: ComponentizeInput) {
  const nodes = (await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter(
    (n): n is FrameNode => !!n && n.type === "FRAME",
  );
  if (!nodes.length) throw new Error("No frames to turn into a component.");
  const warnings: string[] = [];
  const moved: Record<string, string> = {};
  let component: ComponentNode;
  let targets: FrameNode[];
  let remade = false;
  if (componentId) {
    const found = await figma.getNodeByIdAsync(componentId);
    const main = found?.type === "COMPONENT" ? found : found?.type === "COMPONENT_SET" ? found.defaultVariant : null;
    if (!main) throw new Error(`${componentId} is not a component.`);
    // A block drawn under an old name with a new layout would take the old layout: with a page to keep
    // one on, it gets a component of its own instead (the old one stays for the designs using it).
    if (page && layoutOf(nodes[0]!) !== layoutOf(main)) {
      component = await shelve(nodes[0]!, name, page);
      remade = true;
      warnings.push(
        `the existing "${main.name}" component has another layout, so these copies got a new component; earlier designs keep the old one.`,
      );
    } else component = main;
    targets = nodes;
  } else if (page) {
    component = await shelve(nodes[0]!, name, page);
    targets = nodes;
  } else {
    const first = nodes[0]!.id;
    // Becoming a component resets bound paints' opacity to 100%: set them again.
    const restore = keepOpacities(nodes[0]!);
    component = figma.createComponentFromNode(nodes[0]!);
    restore(component);
    component.name = name;
    moved[first] = component.id;
    targets = nodes.slice(1);
  }
  let replaced = 0;
  for (const frame of targets) {
    try {
      const parent = frame.parent as (BaseNode & ChildrenMixin) | null;
      if (!parent) continue;
      const instance = component.createInstance();
      parent.insertChild(parent.children.indexOf(frame), instance);
      matchMainOpacities(instance, component);
      instance.x = frame.x;
      instance.y = frame.y;
      if (frame.layoutPositioning === "ABSOLUTE") instance.layoutPositioning = "ABSOLUTE";
      // Same sizing in the parent's auto layout (only after it is attached).
      if ("layoutMode" in parent && (parent as FrameNode).layoutMode !== "NONE") {
        instance.layoutSizingHorizontal = frame.layoutSizingHorizontal === "FILL" ? "FILL" : "FIXED";
        instance.layoutSizingVertical = frame.layoutSizingVertical === "FILL" ? "FILL" : "FIXED";
      }
      if (instance.layoutSizingHorizontal === "FIXED" || instance.layoutSizingVertical === "FIXED")
        instance.resize(frame.width, frame.height);
      // Keep this copy's own nested components first (each row's icon): they may hold texts of their own.
      await keepNestedInstances(frame, instance, warnings);
      // Keep this copy's texts and images.
      const from = frame.findAllWithCriteria({ types: ["TEXT"] });
      const to = instance.findAllWithCriteria({ types: ["TEXT"] });
      for (let i = 0; i < Math.min(from.length, to.length); i++) {
        if (from[i]!.characters === to[i]!.characters) continue;
        await loadNodeFonts(to[i]!);
        to[i]!.characters = from[i]!.characters;
      }
      if (from.length !== to.length)
        warnings.push(
          `${frame.name}: ${from.length} texts vs ${to.length} in the component; extra texts were not carried over.`,
        );
      const pictures = (root: SceneNode) =>
        ("findAll" in root
          ? (root as FrameNode).findAll(
              (n) => "fills" in n && Array.isArray(n.fills) && n.fills.some((p) => p.type === "IMAGE"),
            )
          : []) as (SceneNode & MinimalFillsMixin)[];
      const fromPics = pictures(frame);
      const toPics = pictures(instance);
      for (let i = 0; i < Math.min(fromPics.length, toPics.length); i++) toPics[i]!.fills = fromPics[i]!.fills;
      moved[frame.id] = instance.id;
      frame.remove();
      replaced++;
    } catch (err) {
      warnings.push(`${frame.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  // screenshot and check_design without a nodeId look at the last render: keep that on the live node.
  const last = getLastRenderedId();
  if (last && moved[last]) setLastRenderedId(moved[last]!);
  return { componentId: component.id, instances: replaced, moved, warnings, ...(remade ? { remade } : {}) };
}

/**
 * What an instance takes from its main component and a copy does not override: the layer tree and its
 * auto layout (direction, alignment, gaps, padding, sizing). Texts, paints and swapped components are
 * overrides; inside a nested instance everything belongs to that instance's own component.
 */
function layoutOf(node: SceneNode, depth = 0): string {
  const parts: unknown[] = [node.type === "COMPONENT" ? "FRAME" : node.type];
  if (node.type === "INSTANCE") return parts.join("|");
  if ("layoutMode" in node) {
    const f = node as FrameNode;
    parts.push(f.layoutMode);
    if (f.layoutMode !== "NONE")
      parts.push(
        f.primaryAxisAlignItems,
        f.counterAxisAlignItems,
        f.itemSpacing,
        f.paddingTop,
        f.paddingRight,
        f.paddingBottom,
        f.paddingLeft,
      );
  }
  // The root's own sizing comes from where each copy sits; a child's is part of the block.
  if (depth > 0 && "layoutSizingHorizontal" in node)
    parts.push(node.layoutSizingHorizontal, node.layoutSizingVertical, node.layoutPositioning);
  if ("children" in node && depth < 8)
    parts.push(`[${(node as FrameNode).children.map((c) => layoutOf(c, depth + 1)).join(",")}]`);
  return parts.join("|");
}

/** The outermost instances under a node (an instance's own insides belong to its component). */
function nestedInstances(root: BaseNode & ChildrenMixin): InstanceNode[] {
  const out: InstanceNode[] = [];
  const walk = (node: BaseNode & ChildrenMixin) => {
    for (const child of node.children) {
      if (child.type === "INSTANCE") out.push(child);
      else if ("children" in child) walk(child);
    }
  };
  walk(root);
  return out;
}

/**
 * Copies that differ only by a nested component (rows with their own icon) would all show the first
 * copy's: swap each of the new instance's nested instances to the component the copy used, by order.
 */
async function keepNestedInstances(frame: FrameNode, instance: InstanceNode, warnings: string[]) {
  const from = nestedInstances(frame);
  const to = nestedInstances(instance);
  if (!from.length) return;
  const mains = await Promise.all([...from, ...to].map((n) => n.getMainComponentAsync().catch(() => null)));
  for (let i = 0; i < Math.min(from.length, to.length); i++) {
    const want = mains[i];
    const have = mains[from.length + i];
    if (!want || want.id === have?.id) continue;
    try {
      to[i]!.swapComponent(want);
    } catch (err) {
      warnings.push(
        `${frame.name}: kept the component's ${to[i]!.name} (${err instanceof Error ? err.message : err}).`,
      );
    }
  }
  if (from.length !== to.length)
    warnings.push(
      `${frame.name}: ${from.length} nested components vs ${to.length} in the component; extra ones were not carried over.`,
    );
}

/** A copy of the frame as a main component, stacked in a "Shared components" section on that page. */
async function shelve(frame: FrameNode, name: string, pageName: string): Promise<ComponentNode> {
  let page = figma.root.children.find((p) => p.name === pageName);
  if (!page) {
    page = figma.createPage();
    page.name = pageName;
  }
  await page.loadAsync();
  let shelf = page.children.find((n): n is SectionNode => n.type === "SECTION" && n.name === SHELF);
  if (!shelf) {
    shelf = figma.createSection();
    shelf.name = SHELF;
    const right = page.children.reduce((x, n) => Math.max(x, n.x + n.width), 0);
    page.appendChild(shelf);
    shelf.x = right + 400;
    shelf.y = 0;
    shelf.resizeWithoutConstraints(400, 200);
  }
  const copy = frame.clone();
  shelf.appendChild(copy);
  // Out of its auto-layout parent the copy keeps its measured size.
  try {
    if (copy.layoutSizingHorizontal === "FILL") copy.layoutSizingHorizontal = "FIXED";
    if (copy.layoutSizingVertical === "FILL") copy.layoutSizingVertical = "FIXED";
  } catch {
    // Figma already made it fixed outside auto layout.
  }
  const bottom = shelf.children.filter((n) => n !== copy).reduce((y, n) => Math.max(y, n.y + n.height), 0);
  copy.x = 80;
  copy.y = bottom + 80;
  const component = figma.createComponentFromNode(copy);
  component.name = name;
  shelf.resizeWithoutConstraints(
    Math.max(shelf.width, component.x + component.width + 80),
    component.y + component.height + 80,
  );
  return component;
}
