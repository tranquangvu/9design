import type { AnnotateInput, DuplicateInput, GetTextsInput, OrganizeInput, SaveVersionInput } from "@9design/shared";
import { applyMode } from "./design";

/** File-level canvas operations: copies next to the original, text inventory, Dev Mode annotations, pages, versions. */

const GAP = 120;

/** Put `node` next to `anchor` (right or below), on the anchor's page or section, without covering other layers. */
export function placeBeside(node: SceneNode, anchor: SceneNode, side: "right" | "below" = "right") {
  const parent =
    anchor.parent && (anchor.parent.type === "PAGE" || anchor.parent.type === "SECTION") ? anchor.parent : null;
  if (parent && node.parent !== parent) (parent as ChildrenMixin & BaseNode).appendChild(node);
  const siblings = (parent ? (parent as ChildrenMixin).children : []).filter((c) => c.id !== node.id);
  let x = side === "right" ? anchor.x + anchor.width + GAP : anchor.x;
  let y = side === "right" ? anchor.y : anchor.y + anchor.height + GAP;
  const hits = (cx: number, cy: number) =>
    siblings.some((s) => cx < s.x + s.width && cx + node.width > s.x && cy < s.y + s.height && cy + node.height > s.y);
  for (let i = 0; i < 50 && hits(x, y); i++) {
    if (side === "right")
      x =
        Math.max(...siblings.filter((s) => y < s.y + s.height && y + node.height > s.y).map((s) => s.x + s.width)) +
        GAP;
    else
      y =
        Math.max(...siblings.filter((s) => x < s.x + s.width && x + node.width > s.x).map((s) => s.y + s.height)) + GAP;
  }
  node.x = x;
  node.y = y;
  if (parent?.type === "SECTION") fitSection(parent as SectionNode);
}

function fitSection(section: SectionNode) {
  const kids = section.children;
  if (!kids.length) return;
  section.resizeWithoutConstraints(
    Math.max(section.width, ...kids.map((c) => c.x + c.width + 80)),
    Math.max(section.height, ...kids.map((c) => c.y + c.height + 80)),
  );
}

export async function duplicate(input: DuplicateInput) {
  const node = await figma.getNodeByIdAsync(input.nodeId);
  if (!node || !("clone" in node) || node.type === "PAGE") throw new Error(`Node ${input.nodeId} cannot be copied.`);
  const original = node as SceneNode;
  const copy = original.clone();
  if (input.name) copy.name = input.name;
  placeBeside(copy, original, input.side);
  const warnings: string[] = [];
  if (input.mode) await applyMode(copy, input.mode, warnings);
  return { id: copy.id, name: copy.name, warnings };
}

export async function getTexts({ nodeId }: GetTextsInput) {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || !("findAllWithCriteria" in node)) throw new Error(`Node ${nodeId} has no layers.`);
  const texts = (node as FrameNode)
    .findAllWithCriteria({ types: ["TEXT"] })
    .filter((t) => t.visible && t.characters.trim())
    .map((t) => ({ t, b: t.absoluteBoundingBox }))
    // Reading order: top to bottom, then left to right on roughly the same line.
    .sort((a, b) => (a.b && b.b ? (Math.abs(a.b.y - b.b.y) > 8 ? a.b.y - b.b.y : a.b.x - b.b.x) : 0))
    .slice(0, 600)
    .map(({ t }) => ({
      id: t.id,
      text: t.characters.slice(0, 500),
      layer: t.name.slice(0, 60),
      ...(t.parent?.type === "INSTANCE" || isInInstance(t) ? { inInstance: true } : {}),
    }));
  return {
    count: texts.length,
    texts,
    hint: "Change text with update ({ id, set: { text } }). Text inside instances may be a component property.",
  };
}

function isInInstance(n: BaseNode): boolean {
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) if (p.type === "INSTANCE") return true;
  return false;
}

const CATEGORY_COLORS: Record<string, AnnotationCategoryColor> = {
  behavior: "blue",
  interaction: "violet",
  accessibility: "green",
  content: "orange",
  spec: "teal",
};

export async function annotate(input: AnnotateInput) {
  const categories = await figma.annotations.getAnnotationCategoriesAsync();
  const categoryId = async (label: string) => {
    const found = categories.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (found) return found.id;
    const created = await figma.annotations.addAnnotationCategoryAsync({
      label,
      color: CATEGORY_COLORS[label.toLowerCase()] ?? "yellow",
    });
    categories.push(created);
    return created.id;
  };
  const byNode = new Map<string, Annotation[]>();
  const warnings: string[] = [];
  for (const n of input.notes) {
    const list = byNode.get(n.nodeId) ?? [];
    list.push({
      labelMarkdown: n.text,
      ...(n.properties?.length ? { properties: n.properties.map((type) => ({ type })) } : {}),
      ...(n.category ? { categoryId: await categoryId(n.category) } : {}),
    });
    byNode.set(n.nodeId, list);
  }
  let applied = 0;
  for (const [id, notes] of byNode) {
    const node = await figma.getNodeByIdAsync(id);
    if (!node || !("annotations" in node)) {
      warnings.push(`${id}: cannot hold annotations.`);
      continue;
    }
    try {
      const target = node as SceneNode & AnnotationsMixin;
      target.annotations = input.replace ? notes : [...target.annotations, ...notes];
      applied += notes.length;
    } catch (err) {
      warnings.push(`${node.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { applied, warnings, hint: "Annotations show in Dev Mode." };
}

export async function organize(input: OrganizeInput) {
  const warnings: string[] = [];
  const ordered: PageNode[] = [];
  for (const spec of input.pages) {
    let page = figma.root.children.find((p) => p.name === spec.name);
    if (!page) {
      page = figma.createPage();
      page.name = spec.name;
    }
    await page.loadAsync();
    ordered.push(page);
    for (const id of spec.moveIds ?? []) {
      const node = await figma.getNodeByIdAsync(id);
      if (!node || node.type === "PAGE" || node.type === "DOCUMENT") {
        warnings.push(`${id} not found.`);
        continue;
      }
      if (node.parent === page) continue;
      if (node.parent?.type !== "PAGE") warnings.push(`${node.name} is not a top-level layer; moved it anyway.`);
      const scene = node as SceneNode;
      // Land to the right of what the page already has.
      const right = page.children.length ? Math.max(...page.children.map((c) => c.x + c.width)) + GAP : 0;
      const top = page.children.length ? Math.min(...page.children.map((c) => c.y)) : 0;
      page.appendChild(scene);
      scene.x = right;
      scene.y = top;
    }
  }
  ordered.forEach((page, i) => figma.root.insertChild(i, page));
  let renamed = 0;
  for (const r of input.rename ?? []) {
    const node = await figma.getNodeByIdAsync(r.id);
    if (node && node.type !== "DOCUMENT") {
      node.name = r.name;
      renamed++;
    }
  }
  return { pages: figma.root.children.map((p) => p.name), renamed, warnings };
}

export async function saveVersion(input: SaveVersionInput) {
  const result = await figma.saveVersionHistoryAsync(input.title, input.description);
  return { saved: true, id: result?.id, title: input.title };
}

/**
 * figma://node/<id>: an existing layer (a screen) exported as an image, e.g. for slides and specs.
 * With `images`, an export is made once per url (exports are slow); a missing layer warns every time.
 */
export async function nodeImage(
  url: string,
  ctx: { warnings: string[]; images?: Map<string, Image> },
): Promise<Image | null> {
  const m = /^figma:\/\/node\/(.+)$/.exec(url);
  if (!m) return null;
  const cached = ctx.images?.get(url);
  if (cached) return cached;

  const node = await figma.getNodeByIdAsync(decodeURIComponent(m[1]!));
  if (!node || !("exportAsync" in node)) {
    ctx.warnings.push(`${url}: layer not found.`);
    return null;
  }
  const scene = node as SceneNode;
  const scale = Math.min(2, 4096 / Math.max(scene.width, scene.height, 1));
  const image = figma.createImage(
    await scene.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } }),
  );
  ctx.images?.set(url, image);
  return image;
}
