import type { ComponentizeInput } from "@9design/shared";
import { loadNodeFonts } from "./fonts";

/**
 * Turn repeated frames into a component: the first becomes the main component
 * (in place), the others are replaced by instances in the same spot, keeping
 * their own texts as overrides (matched by order) and their sizing.
 */
export async function componentize({ ids, name }: ComponentizeInput) {
  const nodes = (await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter((n): n is FrameNode => !!n && n.type === "FRAME");
  if (!nodes.length) throw new Error("No frames to turn into a component.");
  const [first, ...rest] = nodes;
  const component = figma.createComponentFromNode(first!);
  component.name = name;
  const warnings: string[] = [];
  let replaced = 0;
  for (const frame of rest) {
    try {
      const parent = frame.parent as (BaseNode & ChildrenMixin) | null;
      if (!parent) continue;
      const instance = component.createInstance();
      parent.insertChild(parent.children.indexOf(frame), instance);
      instance.x = frame.x;
      instance.y = frame.y;
      if (frame.layoutPositioning === "ABSOLUTE") instance.layoutPositioning = "ABSOLUTE";
      // Same sizing in the parent's auto layout (only after it is attached).
      if ("layoutMode" in parent && (parent as FrameNode).layoutMode !== "NONE") {
        instance.layoutSizingHorizontal = frame.layoutSizingHorizontal === "FILL" ? "FILL" : "FIXED";
        instance.layoutSizingVertical = frame.layoutSizingVertical === "FILL" ? "FILL" : "FIXED";
      }
      if (instance.layoutSizingHorizontal === "FIXED" || instance.layoutSizingVertical === "FIXED") instance.resize(frame.width, frame.height);
      // Keep this copy's texts.
      const from = frame.findAllWithCriteria({ types: ["TEXT"] });
      const to = instance.findAllWithCriteria({ types: ["TEXT"] });
      for (let i = 0; i < Math.min(from.length, to.length); i++) {
        if (from[i]!.characters === to[i]!.characters) continue;
        await loadNodeFonts(to[i]!);
        to[i]!.characters = from[i]!.characters;
      }
      if (from.length !== to.length) warnings.push(`${frame.name}: ${from.length} texts vs ${to.length} in the component; extra texts were not carried over.`);
      frame.remove();
      replaced++;
    } catch (err) {
      warnings.push(`${frame.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { componentId: component.id, instances: replaced, warnings };
}
