import type { ApplyDesignSystemInput, SwapComponentsInput } from "@9design/shared";
import { parseHex } from "./color";
import { resolveFont } from "./fonts";

/**
 * Writes a design system into the file: one variable collection (colors with a
 * value per mode, plus number variables) and local text styles. Existing
 * variables and styles with the same names are updated, so re-applying after a
 * change keeps every binding.
 */

const TEXT_CASE = { none: "ORIGINAL", upper: "UPPER", lower: "LOWER", title: "TITLE" } as const;

export interface ApplyResult {
  collectionId: string;
  modes: string[];
  variables: number;
  textStyles: number;
  warnings: string[];
}

export async function applyDesignSystem(input: ApplyDesignSystemInput): Promise<ApplyResult> {
  const warnings: string[] = [];
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  let collection = collections.find((c) => c.name === input.collection);
  const created = !collection;
  collection ??= figma.variables.createVariableCollection(input.collection);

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
        warnings.push(`Could not add the "${name}" mode (${err instanceof Error ? err.message : err}); its values were skipped.`);
      }
    }
    modeIds[i] = mode?.modeId;
  });

  const existing = new Map(
    (await figma.variables.getLocalVariablesAsync()).filter((v) => v.variableCollectionId === collection!.id).map((v) => [v.name, v]),
  );
  const variable = (name: string, type: VariableResolvedDataType) => {
    const found = existing.get(name);
    if (found && found.resolvedType === type) return found;
    return figma.variables.createVariable(name, collection!, type);
  };

  let count = 0;
  for (const { name, values } of input.colors) {
    try {
      const v = variable(name, "COLOR");
      modeIds.forEach((modeId, i) => {
        const c = parseHex(values[i] ?? values[0]!);
        if (modeId && c) v.setValueForMode(modeId, c);
      });
      count++;
    } catch (err) {
      warnings.push(`Variable ${name}: ${err instanceof Error ? err.message : err}`);
    }
  }
  for (const { name, value } of input.numbers) {
    try {
      const v = variable(name, "FLOAT");
      for (const modeId of modeIds) if (modeId) v.setValueForMode(modeId, value);
      if (name.startsWith("radius")) v.scopes = ["CORNER_RADIUS"];
      if (name.startsWith("spacing")) v.scopes = ["GAP"];
      count++;
    } catch (err) {
      warnings.push(`Variable ${name}: ${err instanceof Error ? err.message : err}`);
    }
  }

  const styles = new Map((await figma.getLocalTextStylesAsync()).map((s) => [s.name, s]));
  let textStyles = 0;
  for (const t of input.textStyles) {
    try {
      const style = styles.get(t.name) ?? figma.createTextStyle();
      style.name = t.name;
      style.fontName = await resolveFont(t.fontFamily, t.fontWeight, warnings);
      style.fontSize = t.fontSize;
      style.lineHeight = { value: t.lineHeight, unit: "PIXELS" };
      style.letterSpacing = { value: t.letterSpacing ?? 0, unit: "PIXELS" };
      style.textCase = TEXT_CASE[t.textCase ?? "none"];
      textStyles++;
    } catch (err) {
      warnings.push(`Text style ${t.name}: ${err instanceof Error ? err.message : err}`);
    }
  }

  return { collectionId: collection.id, modes: collection.modes.map((m) => m.name), variables: count, textStyles, warnings };
}

/** Render roots in a named mode of every collection that has it (e.g. "Dark"). */
export async function applyMode(node: SceneNode, mode: string, warnings: string[]) {
  if (!("setExplicitVariableModeForCollection" in node)) return;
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
export async function swapComponents(input: SwapComponentsInput) {
  await figma.loadAllPagesAsync();
  const load = async (ids: string[]) =>
    (await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)))).filter(
      (n): n is ComponentSetNode | ComponentNode => !!n && (n.type === "COMPONENT_SET" || n.type === "COMPONENT"),
    );
  const olds = await load(input.from);
  const byName = new Map((await load(input.to)).map((n) => [n.name, n]));
  const oldIds = new Set(olds.flatMap((o) => (o.type === "COMPONENT_SET" ? [o.id, ...o.children.map((c) => c.id)] : [o.id])));
  let swapped = 0;
  for (const inst of figma.root.findAllWithCriteria({ types: ["INSTANCE"] })) {
    const main = await inst.getMainComponentAsync();
    if (!main || !oldIds.has(main.id)) continue;
    const owner = main.parent?.type === "COMPONENT_SET" ? main.parent : main;
    const target = byName.get(owner.name);
    if (!target) continue;
    const variant = target.type === "COMPONENT_SET" ? ((target.children.find((c) => c.name === main.name) as ComponentNode | undefined) ?? target.defaultVariant) : target;
    inst.swapComponent(variant);
    swapped++;
  }
  let removed = 0;
  for (const node of [...olds, ...(await Promise.all(input.removeIds.map((id) => figma.getNodeByIdAsync(id))))]) {
    if (node && !node.removed && node.type !== "DOCUMENT" && node.type !== "PAGE") {
      node.remove();
      removed++;
    }
  }
  return { swapped, removed };
}
