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
    section.x = others.length ? Math.max(...others.map((c) => c.x + c.width)) + GAP * 2 : Math.round(figma.viewport.center.x);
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
  section.resizeWithoutConstraints(Math.max(...kids.map((c) => c.x + c.width)) + PAD, Math.max(...kids.map((c) => c.y + c.height)) + PAD);
}

/** Wire every element marked with a link to its target page's frame, and register the flow's starting point. */
export async function linkFlow(input: LinkFlowInput) {
  const frames = new Map(input.pages.map((p) => [p.id, p.frameId]));
  const warnings: string[] = [];
  let links = 0;
  for (const p of input.pages) {
    const frame = await figma.getNodeByIdAsync(p.frameId);
    if (!frame || !("findAll" in frame)) {
      warnings.push(`Page ${p.id}: frame ${p.frameId} not found.`);
      continue;
    }
    const marked = [frame as SceneNode, ...(frame as FrameNode).findAll((n) => !!n.getPluginData(LINK_KEY))].filter((n) => n.getPluginData(LINK_KEY));
    for (const node of marked) {
      const target = frames.get(node.getPluginData(LINK_KEY));
      if (!target || target === p.frameId || !("setReactionsAsync" in node)) continue;
      try {
        await (node as FrameNode).setReactionsAsync([
          {
            trigger: { type: "ON_CLICK" },
            actions: [
              {
                type: "NODE",
                destinationId: target,
                navigation: "NAVIGATE",
                // Smart Animate: shared layers (header, tab bar) stay put and the rest cross-fades.
                transition: { type: "SMART_ANIMATE", easing: { type: "EASE_OUT" }, duration: 0.3 },
                resetScrollPosition: true,
              },
            ],
          },
        ]);
        links++;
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
    p.flowStartingPoints = [...p.flowStartingPoints.filter((f) => f.name !== input.name && f.nodeId !== start.id), { nodeId: start.id, name: input.name }];
  }
  return { links, warnings };
}
