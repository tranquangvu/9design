import type { LinkFlowInput } from "@9design/shared";

/**
 * Multi-page flows: pages live side by side in one section, and elements the
 * model marked with `link` become prototype connections to the target page.
 */

const GAP = 120;
const PAD = 80;
export const LINK_KEY = "9design:link";

/** Put a new page frame into the named section (created to the right of the page's content), after its last frame. */
export function placeInSection(root: SceneNode, name: string) {
  const page = figma.currentPage;
  let section = page.children.find((n): n is SectionNode => n.type === "SECTION" && n.name === name);
  if (!section) {
    section = figma.createSection();
    section.name = name;
    const others = page.children.filter((c) => c.id !== section!.id && c.id !== root.id);
    section.x = others.length
      ? Math.max(...others.map((c) => c.x + c.width)) + GAP * 2
      : Math.round(figma.viewport.center.x);
    section.y = others.length ? Math.min(...others.map((c) => c.y)) : Math.round(figma.viewport.center.y);
  }
  const siblings = section.children.filter((c) => c.id !== root.id);
  section.appendChild(root);
  root.x = siblings.length ? Math.max(...siblings.map((c) => c.x + c.width)) + GAP : PAD;
  root.y = PAD;
  fitSection(section);
}

export function fitSection(section: SectionNode) {
  const kids = section.children;
  if (!kids.length) return;
  section.resizeWithoutConstraints(
    Math.max(...kids.map((c) => c.x + c.width)) + PAD,
    Math.max(...kids.map((c) => c.y + c.height)) + PAD,
  );
}

/** Wire every element marked with a link to its target page's frame, and register the flow's starting point. */
export async function linkFlow(input: LinkFlowInput) {
  const frames = new Map(input.pages.map((p) => [p.id, p.frameId]));
  const presentation = new Map(input.pages.map((p) => [p.id, p.presentation ?? "screen"]));
  const warnings: string[] = [];
  let links = 0;
  /** "from>to" page pairs that got a link, so the companion can check the planned journeys. */
  const edges = new Set<string>();
  for (const p of input.pages) {
    const frame = await figma.getNodeByIdAsync(p.frameId);
    if (!frame || !("findAll" in frame)) {
      warnings.push(`Page ${p.id}: frame ${p.frameId} not found.`);
      continue;
    }
    const root = frame as FrameNode;
    const marked = (root.getPluginData(LINK_KEY) ? [root as SceneNode] : []).concat(
      root.findAll((n) => !!n.getPluginData(LINK_KEY)),
    );
    for (const node of marked) {
      const link = node.getPluginData(LINK_KEY);
      const target = frames.get(link);
      if (!("setReactionsAsync" in node) || (link !== "back" && (!target || target === p.frameId))) continue;
      // Sheets and modals open as overlays: BACK there walks the history underneath instead of dismissing them.
      const action: Action =
        link === "back"
          ? presentation.get(p.id) === "screen"
            ? { type: "BACK" }
            : { type: "CLOSE" }
          : {
              type: "NODE",
              destinationId: target!,
              navigation: presentation.get(link) === "screen" ? "NAVIGATE" : "OVERLAY",
              transition: navTransition(presentation.get(link)!, input.platform, inTabBar(node, frame as SceneNode)),
              resetScrollPosition: true,
            };
      try {
        await (node as FrameNode).setReactionsAsync([{ trigger: { type: "ON_CLICK" }, actions: [action] }]);
        links++;
        if (link !== "back") edges.add(`${p.id}>${link}`);
      } catch (err) {
        warnings.push(`${node.name}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }
  // Presentation starts at the first page (replacing an earlier start for this flow).
  const start = await figma.getNodeByIdAsync(input.startFrameId);
  let page: BaseNode | null = start;
  while (page && page.type !== "PAGE") page = page.parent;
  if (start && page?.type === "PAGE") {
    const p = page as PageNode;
    p.flowStartingPoints = [
      ...p.flowStartingPoints.filter((f) => f.name !== input.name && f.nodeId !== start.id),
      { nodeId: start.id, name: input.name },
    ];
  }
  return { links, warnings, edges: [...edges] };
}

/**
 * How the next page arrives: sheets slide up and modals fade in over the page; tabs switch in place;
 * iOS pushes from the right, Android slides in, the web keeps shared layers still (Smart Animate).
 */
function navTransition(
  presentation: "screen" | "sheet" | "modal",
  platform: LinkFlowInput["platform"],
  tab: boolean,
): Transition | null {
  if (presentation === "sheet")
    return { type: "MOVE_IN", direction: "TOP", matchLayers: false, easing: { type: "EASE_OUT" }, duration: 0.3 };
  if (presentation === "modal") return { type: "DISSOLVE", easing: { type: "EASE_OUT" }, duration: 0.2 };
  if (tab) return null;
  if (platform === "ios")
    return { type: "PUSH", direction: "LEFT", matchLayers: false, easing: { type: "EASE_IN_AND_OUT" }, duration: 0.35 };
  if (platform === "android")
    return { type: "SLIDE_IN", direction: "LEFT", matchLayers: false, easing: { type: "EASE_OUT" }, duration: 0.3 };
  // Smart Animate: shared layers (header, tab bar) stay put and the rest cross-fades.
  return { type: "SMART_ANIMATE", easing: { type: "EASE_OUT" }, duration: 0.3 };
}

/** Links inside a tab bar or bottom navigation switch tabs. */
function inTabBar(node: BaseNode, frame: SceneNode): boolean {
  for (let n: BaseNode | null = node; n && n !== frame; n = n.parent)
    if (/tab ?bar|navigation bar|bottom nav/i.test(n.name)) return true;
  return false;
}
