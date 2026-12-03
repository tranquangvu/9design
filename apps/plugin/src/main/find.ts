import type { FindLayersInput, FoundLayer } from "@9design/shared";
import { toHex } from "./color";

/**
 * Layers to change together: "the header on every screen", "all the prices", "every primary
 * button". The model finds them here, then changes them in one update call, instead of opening
 * screen after screen.
 */

const DEFAULT_LIMIT = 200;
/** Candidates looked at per call, so a huge file cannot stall the plugin. */
const MAX_SCANNED = 20_000;

const TYPES: Record<NonNullable<FindLayersInput["type"]>, string[]> = {
  frame: ["FRAME"],
  text: ["TEXT"],
  instance: ["INSTANCE"],
  rectangle: ["RECTANGLE"],
  ellipse: ["ELLIPSE"],
  vector: ["VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON", "LINE"],
  component: ["COMPONENT", "COMPONENT_SET"],
  group: ["GROUP"],
};

const DSL_TYPE: Record<string, string> = {
  FRAME: "frame",
  TEXT: "text",
  INSTANCE: "instance",
  RECTANGLE: "rectangle",
  ELLIPSE: "ellipse",
  COMPONENT: "component",
  COMPONENT_SET: "component",
  GROUP: "group",
};

export async function findLayers(input: FindLayersInput) {
  const limit = input.limit ?? DEFAULT_LIMIT;
  let name = input.name;
  let types = input.type ? TYPES[input.type] : undefined;
  let componentKey: string | undefined;
  let likeId: string | undefined;

  if (input.like) {
    const like = await figma.getNodeByIdAsync(input.like);
    if (!like || like.removed || like.type === "PAGE" || like.type === "DOCUMENT")
      throw new Error(`No layer ${input.like}.`);
    likeId = like.id;
    // Instances match by component (their names often differ); other layers by name and type.
    if (like.type === "INSTANCE") {
      const main = await like.getMainComponentAsync();
      componentKey = main ? ownerId(main) : undefined;
      types = ["INSTANCE"];
      if (!componentKey) name = like.name;
    } else {
      name = like.name;
      types = [like.type];
    }
  }

  const nameTest = name ? globTest(name) : undefined;
  const text = input.text?.toLowerCase();
  const component = input.component?.trim().toLowerCase();
  const fill = input.fill?.trim().toLowerCase();

  const roots = await searchRoots(input);
  const matches: FoundLayer[] = [];
  let total = 0;
  let scanned = 0;
  for (const root of roots) {
    const screen = root.node;
    const candidates =
      "findAll" in screen
        ? [screen as SceneNode, ...(screen as ChildrenMixin).findAll((n) => quick(n))]
        : [screen as SceneNode];
    for (const n of candidates) {
      if (++scanned > MAX_SCANNED) break;
      if (!quick(n)) continue;
      if (componentKey || component) {
        if (n.type !== "INSTANCE") continue;
        const main = await n.getMainComponentAsync().catch(() => null);
        if (!main) continue;
        if (componentKey && ownerId(main) !== componentKey) continue;
        if (component && ownerName(main).toLowerCase() !== component) continue;
      }
      if (fill && !(await hasFill(n, fill))) continue;
      total++;
      if (matches.length < limit)
        matches.push({
          id: n.id,
          name: n.name,
          type: DSL_TYPE[n.type] ?? n.type.toLowerCase(),
          screen: root.screen.name,
          screenId: root.screen.id,
          ...(n.type === "TEXT" ? { text: n.characters.slice(0, 80) } : {}),
        });
    }
  }

  return {
    matches,
    total,
    ...(total > matches.length ? { truncated: true } : {}),
    ...(scanned > MAX_SCANNED ? { note: "Stopped after 20000 layers: narrow the search with within or type." } : {}),
    ...(likeId ? { like: likeId } : {}),
  };

  // Cheap checks that need no async call.
  function quick(n: SceneNode): boolean {
    if (types && !types.includes(n.type)) return false;
    if (nameTest && !nameTest(n.name)) return false;
    if (text && (n.type !== "TEXT" || !n.characters.toLowerCase().includes(text))) return false;
    return true;
  }
}

/** Every screen to search, with the screen each result is reported on. */
async function searchRoots(input: FindLayersInput): Promise<{ node: BaseNode; screen: BaseNode }[]> {
  if (input.within?.length) {
    const found = await Promise.all(input.within.map((id) => figma.getNodeByIdAsync(id)));
    return found.flatMap((n) =>
      n && !n.removed && n.type !== "PAGE" && n.type !== "DOCUMENT" ? [{ node: n, screen: n }] : [],
    );
  }
  let pages: PageNode[] = [figma.currentPage];
  if (input.allPages) {
    await figma.loadAllPagesAsync();
    pages = [...figma.root.children];
  }
  const out: { node: BaseNode; screen: BaseNode }[] = [];
  for (const page of pages) {
    for (const top of page.children) {
      // Sections hold screens: each screen inside is its own.
      if (top.type === "SECTION") for (const s of top.children) out.push({ node: s, screen: s });
      else out.push({ node: top, screen: top });
    }
  }
  return out;
}

/** The component set a variant belongs to, or the component itself. */
const ownerId = (main: ComponentNode) => (main.parent?.type === "COMPONENT_SET" ? main.parent.id : main.id);
const ownerName = (main: ComponentNode) => (main.parent?.type === "COMPONENT_SET" ? main.parent.name : main.name);

/** "Price*" → starts with "price"; no "*" → the whole name, case-insensitive. */
function globTest(pattern: string): (name: string) => boolean {
  const escaped = pattern
    .trim()
    .toLowerCase()
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  const re = new RegExp(`^${escaped}$`);
  return (name) => re.test(name.trim().toLowerCase());
}

/** A solid fill of this hex, a fill bound to this $token, or a paint style of this name. */
async function hasFill(n: SceneNode, wanted: string): Promise<boolean> {
  if (!("fills" in n) || !Array.isArray(n.fills)) return false;
  if (wanted.startsWith("$")) {
    const token = wanted.slice(1);
    if ("fillStyleId" in n && typeof n.fillStyleId === "string" && n.fillStyleId) {
      const style = await figma.getStyleByIdAsync(n.fillStyleId);
      if (style && style.name.toLowerCase() === token) return true;
    }
    for (const paint of n.fills as Paint[]) {
      const alias = paint.type === "SOLID" ? paint.boundVariables?.color : undefined;
      if (!alias) continue;
      const variable = await figma.variables.getVariableByIdAsync(alias.id);
      if (variable && variable.name.toLowerCase() === token) return true;
    }
    return false;
  }
  const hex = wanted.replace(/^#/, "").slice(0, 6);
  return (n.fills as Paint[]).some(
    (p) =>
      p.type === "SOLID" &&
      p.visible !== false &&
      toHex(p.color, 1).replace(/^#/, "").toLowerCase().slice(0, 6) === hex,
  );
}
