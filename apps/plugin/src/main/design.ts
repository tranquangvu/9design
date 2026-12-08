import type { ApplyDesignSystemInput, FileDesignSummary, SwapComponentsInput } from "@9design/shared";
import { parseHex } from "./color";
import { resolveFont } from "./fonts";
import { forgetLibraryComponentsInUse, libraryVariables } from "./libraries";

/**
 * Writes a design system into the file: one variable collection (colors with a
 * value per mode, plus number variables) and local text styles. Existing
 * variables and styles with the same names are updated, so re-applying after a
 * change keeps every binding.
 *
 * Only 9design's own: what it writes is marked (plugin data), and a same-named collection or style
 * the user made is never overwritten. The first apply in a project stops instead (`adopt` false);
 * later ones adopt unmarked same-named nodes, which an older version wrote before the mark existed.
 */

const OWNER = "owner";
const OURS = "9design";
/** Did 9design write this collection, variable or style itself? */
export const isOurs = (n: PluginDataMixin) => n.getPluginData(OWNER) === OURS;
const markOurs = (n: PluginDataMixin) => n.setPluginData(OWNER, OURS);

const TEXT_CASE = { none: "ORIGINAL", upper: "UPPER", lower: "LOWER", title: "TITLE" } as const;

/** Figma's own grid red, at the opacity it uses for a new grid. */
const GRID_COLOR = { r: 1, g: 0, b: 0, a: 0.1 };

export interface ApplyResult {
  collectionId: string;
  modes: string[];
  variables: number;
  textStyles: number;
  effectStyles: number;
  gridStyles: number;
  warnings: string[];
}

export async function applyDesignSystem(input: ApplyDesignSystemInput): Promise<ApplyResult> {
  const warnings: string[] = [];
  const fail = (what: string, err: unknown) => warnings.push(`${what}: ${err instanceof Error ? err.message : err}`);
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  if (!input.adopt) {
    const clashes = await foreignClashes(input, collections);
    if (clashes.length)
      throw new Error(
        `This file already has its own ${clashes.slice(0, 4).join(", ")}${clashes.length > 4 ? ` and ${clashes.length - 4} more` : ""} with the names 9design uses, and 9design does not overwrite them. Keep designing with the file's own design system, or rename those first.`,
      );
  }
  let collection = collections.find((c) => c.name === input.collection && (input.adopt || isOurs(c)));
  const created = !collection;
  collection ??= figma.variables.createVariableCollection(input.collection);
  markOurs(collection);

  // Modes: a new collection's default mode becomes the first one; others are added (plans can limit modes).
  const modeIds: (string | undefined)[] = [];
  input.modes.forEach((name, i) => {
    let mode = collection!.modes.find((m) => m.name === name);
    if (!mode && i === 0 && (created || collection!.modes.length === 1)) {
      collection!.renameMode(collection!.modes[0]!.modeId, name);
      mode = collection!.modes[0];
    }
    if (!mode) {
      try {
        const id = collection!.addMode(name);
        mode = { modeId: id, name };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Figma's Free (Starter) plan allows one mode per collection: say so in the user's terms.
        warnings.push(
          /limited to \d+ modes?/i.test(message)
            ? `This file's Figma plan allows one mode per variable collection, so "${input.collection}" has ${input.modes[0]} only and the ${name} values were not added (a paid plan keeps both).`
            : `Could not add the "${name}" mode (${message}); its values were skipped.`,
        );
      }
    }
    modeIds[i] = mode?.modeId;
  });

  const existing = new Map(
    (await figma.variables.getLocalVariablesAsync())
      .filter((v) => v.variableCollectionId === collection!.id)
      .map((v) => [v.name, v]),
  );
  // Earlier names move to the new ones in place, so layers bound to them stay bound.
  for (const { from, to } of input.renames.variables) {
    const v = existing.get(from);
    if (v && !existing.has(to)) {
      v.name = to;
      existing.delete(from);
      existing.set(to, v);
    }
  }
  const variable = (name: string, type: VariableResolvedDataType) => {
    const found = existing.get(name);
    if (found && found.resolvedType === type) {
      markOurs(found);
      return found;
    }
    const v = figma.variables.createVariable(name, collection!, type);
    markOurs(v);
    existing.set(name, v);
    return v;
  };
  const meta = (v: Variable, t: { codeSyntax?: string; description?: string }, scopes?: VariableScope[]) => {
    if (t.codeSyntax) v.setVariableCodeSyntax("WEB", t.codeSyntax);
    if (t.description !== undefined) v.description = t.description;
    if (scopes) v.scopes = scopes;
  };
  const scopesFor = (name: string): VariableScope[] | undefined =>
    name.startsWith("spacing/")
      ? ["GAP"]
      : name.startsWith("rounded/")
        ? ["CORNER_RADIUS"]
        : name.startsWith("text/")
          ? ["FONT_SIZE"]
          : name.startsWith("font-weight/")
            ? ["FONT_WEIGHT"]
            : name.startsWith("font/")
              ? ["FONT_FAMILY"]
              : undefined;

  let count = 0;
  for (const t of input.colors) {
    try {
      const v = variable(t.name, "COLOR");
      modeIds.forEach((modeId, i) => {
        const c = parseHex(t.values[i] ?? t.values[0]!);
        if (modeId && c) v.setValueForMode(modeId, c);
      });
      meta(v, t);
      count++;
    } catch (err) {
      fail(`Variable ${t.name}`, err);
    }
  }
  for (const t of input.numbers) {
    try {
      const v = variable(t.name, "FLOAT");
      for (const modeId of modeIds) if (modeId) v.setValueForMode(modeId, t.value);
      meta(v, t, scopesFor(t.name));
      count++;
    } catch (err) {
      fail(`Variable ${t.name}`, err);
    }
  }
  for (const t of input.strings) {
    try {
      const v = variable(t.name, "STRING");
      for (const modeId of modeIds) if (modeId) v.setValueForMode(modeId, t.value);
      meta(v, t, scopesFor(t.name));
      count++;
    } catch (err) {
      fail(`Variable ${t.name}`, err);
    }
  }

  const styles = new Map((await figma.getLocalTextStylesAsync()).map((s) => [s.name, s]));
  for (const { from, to } of input.renames.textStyles) {
    const s = styles.get(from);
    if (s && !styles.has(to)) {
      s.name = to;
      styles.delete(from);
      styles.set(to, s);
    }
  }
  let textStyles = 0;
  for (const t of input.textStyles) {
    try {
      const style = styles.get(t.name) ?? figma.createTextStyle();
      markOurs(style);
      style.name = t.name;
      style.fontName = await resolveFont(t.fontFamily, t.fontWeight, warnings);
      style.fontSize = t.fontSize;
      style.lineHeight = { value: t.lineHeight, unit: "PIXELS" };
      style.letterSpacing = { value: t.letterSpacing ?? 0, unit: "PIXELS" };
      style.textCase = TEXT_CASE[t.textCase ?? "none"];
      if (t.description !== undefined) style.description = t.description;
      for (const field of ["fontSize", "fontWeight", "fontFamily"] as const) {
        const name = t.bind?.[field];
        const v = name ? existing.get(name) : undefined;
        if (v) {
          try {
            style.setBoundVariable(field, v);
          } catch (err) {
            fail(`Text style ${t.name} ${field}`, err);
          }
        }
      }
      textStyles++;
    } catch (err) {
      fail(`Text style ${t.name}`, err);
    }
  }

  const effects = new Map((await figma.getLocalEffectStylesAsync()).map((s) => [s.name, s]));
  let effectStyles = 0;
  for (const t of input.effectStyles) {
    try {
      const style = effects.get(t.name) ?? figma.createEffectStyle();
      markOurs(style);
      style.name = t.name;
      if (t.description !== undefined) style.description = t.description;
      style.effects = shadowEffects(t.shadows);
      effectStyles++;
    } catch (err) {
      fail(`Effect style ${t.name}`, err);
    }
  }

  const grids = new Map((await figma.getLocalGridStylesAsync()).map((s) => [s.name, s]));
  let gridStyles = 0;
  for (const g of input.gridStyles) {
    try {
      const style = grids.get(g.name) ?? figma.createGridStyle();
      markOurs(style);
      style.name = g.name;
      if (g.description !== undefined) style.description = g.description;
      style.layoutGrids = g.grids.map(layoutGrid);
      gridStyles++;
    } catch (err) {
      fail(`Grid style ${g.name}`, err);
    }
  }

  return {
    collectionId: collection.id,
    modes: collection.modes.map((m) => m.name),
    variables: count,
    textStyles,
    effectStyles,
    gridStyles,
    warnings,
  };
}

/**
 * A grid of the design system as Figma's own. Columns and rows stretch between the margins
 * (`offset`), which is how a designer lays a screen out: the tracks follow the frame's width.
 * Hidden by default: every screen carries the style, and shown grids cover the designs in
 * colored stripes. The designer turns them on with the eye in the Layout guide section.
 */
function layoutGrid(g: ApplyDesignSystemInput["gridStyles"][number]["grids"][number]): LayoutGrid {
  if (g.pattern === "grid") return { pattern: "GRID", sectionSize: g.size, visible: false, color: GRID_COLOR };
  return {
    pattern: g.pattern === "rows" ? "ROWS" : "COLUMNS",
    alignment: "STRETCH",
    count: g.count,
    gutterSize: g.gutter,
    offset: g.margin,
    visible: false,
    color: GRID_COLOR,
  };
}

/**
 * What the user made that a first apply would overwrite: a collection with the system's name, and text
 * or effect styles with its names (or the older names it renames). Checked before anything is written.
 */
async function foreignClashes(input: ApplyDesignSystemInput, collections: VariableCollection[]): Promise<string[]> {
  const clashes: string[] = [];
  if (collections.some((c) => c.name === input.collection && !isOurs(c)))
    clashes.push(`"${input.collection}" variable collection`);

  const textNames = new Set(input.textStyles.map((t) => t.name).concat(input.renames.textStyles.map((r) => r.from)));
  for (const s of await figma.getLocalTextStylesAsync())
    if (textNames.has(s.name) && !isOurs(s)) clashes.push(`text style "${s.name}"`);
  const effectNames = new Set(input.effectStyles.map((t) => t.name));
  for (const s of await figma.getLocalEffectStylesAsync())
    if (effectNames.has(s.name) && !isOurs(s)) clashes.push(`effect style "${s.name}"`);
  const gridNames = new Set(input.gridStyles.map((g) => g.name));
  for (const s of await figma.getLocalGridStylesAsync())
    if (gridNames.has(s.name) && !isOurs(s)) clashes.push(`grid style "${s.name}"`);
  return clashes;
}

/** How much of a design system the file holds already, for a project that has none from 9design. */
export async function fileDesignSystem(): Promise<FileDesignSummary> {
  const [variables, paints, texts] = await Promise.all([
    figma.variables.getLocalVariablesAsync("COLOR"),
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
  ]);

  await figma.loadAllPagesAsync(); // dynamic-page access: other pages are not loaded by default
  const components = figma.root
    .findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] })
    .filter((c) => !(c.type === "COMPONENT" && c.parent?.type === "COMPONENT_SET")).length;

  // Library components are not listed anywhere; instances on the current page show which are in use.
  const library = new Set<string>();
  const instances = figma.currentPage.findAllWithCriteria({ types: ["INSTANCE"] }).slice(0, 300);
  const mains = await Promise.all(instances.map((i) => i.getMainComponentAsync().catch(() => null)));
  for (const main of mains)
    if (main?.remote) library.add(main.parent?.type === "COMPONENT_SET" ? main.parent.key : main.key);

  // Colors of the team libraries enabled for this file count too: a team that works from a library keeps it.
  const libraryColors = (await libraryVariables()).filter((v) => v.type === "COLOR").length;

  return {
    colors: variables.length + paints.length + libraryColors,
    textStyles: texts.length,
    components,
    libraryComponents: library.size,
  };
}

/** DSL shadows (top first) → Figma effects (bottom to top). */
export function shadowEffects(
  shadows: { color: string; x: number; y: number; blur: number; spread?: number; inset?: boolean }[],
): Effect[] {
  return [...shadows].reverse().flatMap((s): Effect[] => {
    const c = parseHex(s.color);
    if (!c) return [];
    return [
      {
        type: s.inset ? "INNER_SHADOW" : "DROP_SHADOW",
        color: c,
        offset: { x: s.x, y: s.y },
        radius: s.blur,
        spread: s.spread ?? 0,
        visible: true,
        blendMode: "NORMAL",
      },
    ];
  });
}

/** Render roots in a named mode of every collection that has it (e.g. "Dark"). */
export async function applyMode(node: SceneNode, mode: string, warnings: string[]) {
  if (!("setExplicitVariableModeForCollection" in node)) return;
  // Switching modes resets the opacity of every variable-bound paint below the node to 100%
  // ("$primary/10" would turn solid), so it is noted first and set again afterwards.
  const keep = boundOpacities(node);
  let applied = false;
  for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
    const m = c.modes.find((x) => x.name.toLowerCase() === mode.toLowerCase());
    if (!m) continue;
    try {
      (node as FrameNode).setExplicitVariableModeForCollection(c, m.modeId);
      applied = true;
    } catch (err) {
      warnings.push(`Could not use mode "${mode}" of ${c.name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (!applied) warnings.push(`No variable collection has a "${mode}" mode.`);
  restoreOpacities(keep);
}

type Painted = SceneNode & MinimalFillsMixin & MinimalStrokesMixin;
/** A node's fills or strokes that are bound to a variable and not fully opaque, with their opacities. */
export type BoundOpacity = { field: "fills" | "strokes"; opacities: number[] };
type Kept = BoundOpacity & { node: SceneNode };

/** The fills and strokes of one node that are bound to a variable and not fully opaque. */
export function boundOpacitiesOf(node: SceneNode): BoundOpacity[] {
  const kept: BoundOpacity[] = [];
  for (const field of ["fills", "strokes"] as const) {
    const paints = (node as Partial<Painted>)[field];
    if (!Array.isArray(paints)) continue;
    if (paints.some((p: Paint) => p.type === "SOLID" && p.boundVariables?.color && (p.opacity ?? 1) < 1)) {
      kept.push({ field, opacities: paints.map((p: Paint) => p.opacity ?? 1) });
    }
  }
  return kept;
}

/** Set noted opacities again (Figma reset them to 100%), where the paints still line up and differ. */
export function restoreOpacitiesOf(node: SceneNode, kept: BoundOpacity[]) {
  for (const { field, opacities } of kept) {
    const now = (node as Partial<Painted>)[field];
    if (!Array.isArray(now) || now.length !== opacities.length) continue;
    if (now.every((p: Paint, i) => Math.abs((p.opacity ?? 1) - opacities[i]!) < 0.001)) continue;
    (node as Painted)[field] = now.map((p, i) => ({ ...p, opacity: opacities[i] }));
  }
}

const childAt = (node: SceneNode, i: number): SceneNode | undefined =>
  "children" in node ? (node as ChildrenMixin & SceneNode).children[i] : undefined;

/**
 * Note the bound opacities of a subtree, to set them again on the node that replaces it
 * (createComponentFromNode resets them to 100%). Layers are matched by their place in the tree.
 */
export function keepOpacities(root: SceneNode): (after: SceneNode) => void {
  const kept: { path: number[]; k: BoundOpacity[] }[] = [];
  const walk = (node: SceneNode, path: number[]) => {
    const k = boundOpacitiesOf(node);
    if (k.length) kept.push({ path, k });
    if ("children" in node) (node as ChildrenMixin).children.forEach((c, i) => walk(c, [...path, i]));
  };
  walk(root, []);
  return (after) => {
    for (const { path, k } of kept) {
      let node: SceneNode | undefined = after;
      for (const i of path) node = node && childAt(node, i);
      if (node) restoreOpacitiesOf(node, k);
    }
  };
}

/**
 * A new instance (or one switched to another variant) comes with its bound paints at 100% opacity:
 * give each layer the opacities of the same layer in its main component ("$destructive/10" stays a tint).
 */
export function matchMainOpacities(inst: SceneNode, main: SceneNode) {
  restoreOpacitiesOf(inst, boundOpacitiesOf(main));
  if (!("children" in inst)) return;
  (inst as ChildrenMixin).children.forEach((c, i) => {
    const m = childAt(main, i);
    if (m) matchMainOpacities(c, m);
  });
}

/** Fills and strokes in the subtree that are bound to a variable and not fully opaque. */
function boundOpacities(root: SceneNode): Kept[] {
  const nodes = [root, ...("findAll" in root ? (root as FrameNode).findAll(() => true) : [])];
  return nodes.flatMap((node) => boundOpacitiesOf(node).map((k) => ({ ...k, node })));
}

function restoreOpacities(kept: Kept[]) {
  for (const { node, ...k } of kept) restoreOpacitiesOf(node, [k]);
}

/** Switch to a page by name, creating it when missing. */
export async function usePage(name: string) {
  let page = figma.root.children.find((p) => p.name === name);
  if (!page) {
    page = figma.createPage();
    page.name = name;
  }
  if (page.id !== figma.currentPage.id) await figma.setCurrentPageAsync(page);
}

/**
 * Re-applying a design system regenerates its components. Existing instances
 * anywhere in the file are pointed at the new sets (same set name, same
 * variant name; overrides are kept), then the old sets are deleted.
 */
/**
 * The same-named variant of the new set; when the new set added a property
 * (e.g. State), the variant that has all the old properties, preferring the
 * Default value of the new ones.
 */
function matchVariant(set: ComponentSetNode, oldName: string): ComponentNode {
  const exact = set.children.find((c) => c.name === oldName) as ComponentNode | undefined;
  if (exact) return exact;
  const parts = oldName.split(",").map((p) => p.trim());
  const candidates = set.children.filter((c) => {
    const own = c.name.split(",").map((p) => p.trim());
    return parts.every((p) => own.includes(p));
  }) as ComponentNode[];
  return (
    candidates.find((c) =>
      /=Default\b/.test(
        c.name
          .split(",")
          .filter((p) => !parts.includes(p.trim()))
          .join(","),
      ),
    ) ??
    candidates[0] ??
    set.defaultVariant
  );
}

export async function swapComponents(input: SwapComponentsInput) {
  const load = async (ids: string[]) =>
    (await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter(
      (n): n is ComponentSetNode | ComponentNode => !!n && (n.type === "COMPONENT_SET" || n.type === "COMPONENT"),
    );
  const olds = await load(input.from);
  const byName = new Map((await load(input.to)).map((n) => [n.name, n]));

  // The old components list their own instances: on a large file that is far less than resolving the
  // main component of every instance in the document.
  const mains = olds.flatMap((o) => (o.type === "COMPONENT_SET" ? (o.children as ComponentNode[]) : [o]));
  // With dynamic-page access, instances on pages not loaded yet may be missing from the lists: load
  // them once (cheap next to resolving every instance's main component, which this no longer does).
  await figma.loadAllPagesAsync();
  const found = await Promise.all(mains.map((m) => m.getInstancesAsync().catch(() => [] as InstanceNode[])));
  let swapped = 0;
  mains.forEach((main, i) => {
    const owner = main.parent?.type === "COMPONENT_SET" ? main.parent : main;
    const target = byName.get(owner.name);
    if (!target) return;
    const variant = target.type === "COMPONENT_SET" ? matchVariant(target, main.name) : target;
    for (const inst of found[i]!) {
      // Instances inside other instances ("I…;…" ids) follow their main component, which is swapped on its own;
      // swapping an outer instance also rebuilds them, so they may be gone by the time the loop gets there.
      if (inst.removed || inst.id.startsWith("I")) continue;
      try {
        inst.swapComponent(variant);
        swapped++;
      } catch {
        // A node that changed under us; the rest still move over.
      }
    }
  });
  if (swapped) forgetLibraryComponentsInUse();
  let removed = 0;
  for (const node of [...olds, ...(await Promise.all(input.removeIds.map((id) => figma.getNodeByIdAsync(id))))]) {
    if (node && !node.removed && node.type !== "DOCUMENT" && node.type !== "PAGE") {
      node.remove();
      removed++;
    }
  }
  return { swapped, removed };
}
