import { HEX_COLOR } from "@9design/shared/constants";
import { solid } from "./color";
import { importLibraryStyle, LIB, libraryVariable } from "./libraries";

/**
 * Resolves "$name" color references to the file's local color variables or
 * paint styles, and text style names to TextStyles. Loaded lazily, once per tool call.
 */
export class Tokens {
  private variables?: Map<string, Variable>;
  private paintStyles?: Map<string, PaintStyle>;
  private textStyles?: Map<string, TextStyle>;
  private numbers?: { name: string; value: number; scopes: VariableScope[]; variable: Variable }[];

  /**
   * The FLOAT variable to bind a spacing, radius or font size to. 9design's own names come first
   * ("spacing/4", "rounded/md", "text-sm/…"); otherwise the file's own variable of that value, chosen by
   * its scopes (GAP, CORNER_RADIUS, FONT_SIZE) or, for variables open to every field, by its name. So a
   * file that calls its scale "space/16" or "radius/card" gets designs bound to that scale.
   */
  async number(kind: NumberKind, value: number): Promise<Variable | undefined> {
    if (!this.numbers) this.numbers = await loadNumbers();
    const same = this.numbers.filter((n) => Math.abs(n.value - value) < 0.01);
    const rule = NUMBER_KINDS[kind];
    return (
      same.find((n) => n.name.startsWith(rule.prefix)) ??
      same.find((n) => n.scopes.some((s) => rule.scopes.includes(s))) ??
      same.find((n) => n.scopes.includes("ALL_SCOPES") && rule.names.test(n.name))
    )?.variable;
  }

  private async loadColors() {
    if (this.variables) return;
    const vars = await figma.variables.getLocalVariablesAsync("COLOR");
    this.variables = new Map(vars.map((v) => [normalize(v.name), v]));
    const styles = await figma.getLocalPaintStylesAsync();
    this.paintStyles = new Map(styles.map((s) => [normalize(s.name), s]));
  }

  /** A color value becomes either concrete paints or a paint style to apply. */
  async color(value: string, warnings: string[], where: string): Promise<{ paints: Paint[] } | { styleId: string }> {
    if (HEX_COLOR.test(value)) {
      const p = solid(value);
      return { paints: p ? [p] : [] };
    }
    await this.loadColors();
    // "$lib:<key>": a library paint style.
    if (value.slice(1).startsWith(LIB)) {
      const style = await importLibraryStyle(value.slice(1));
      if (style?.type === "PAINT") return { styleId: style.id };
    }
    const key = normalize(value.slice(1));
    // "$primary/10": the token at 10% (Tailwind's opacity modifier), unless a token is named that way.
    const modifier = /^(.+)\/(\d{1,3})$/.exec(key);
    const opacity = modifier && Number(modifier[2]) <= 100 ? Number(modifier[2]) / 100 : undefined;
    const variable =
      this.variables!.get(key) ?? (opacity !== undefined ? this.variables!.get(modifier![1]!) : undefined);
    if (variable) {
      const exact = this.variables!.get(key) === variable;
      const base: SolidPaint = { type: "SOLID", color: { r: 0, g: 0, b: 0 } };
      const bound = figma.variables.setBoundVariableForPaint(base, "color", variable);
      // The paint carries the opacity; assign it with setPaints, which keeps it on the node.
      return { paints: [!exact && opacity !== undefined ? { ...bound, opacity } : bound] };
    }
    const style = this.paintStyles!.get(key);
    if (style) return { styleId: style.id };
    // Not in the file: a variable of an enabled team library with that name, imported and bound.
    const fromLibrary =
      (await libraryVariable(key, "COLOR")) ??
      (opacity !== undefined ? await libraryVariable(modifier![1]!, "COLOR") : undefined);
    if (fromLibrary) {
      const bound = figma.variables.setBoundVariableForPaint(
        { type: "SOLID", color: { r: 0, g: 0, b: 0 } },
        "color",
        fromLibrary,
      );
      const exact = fromLibrary.name.toLowerCase() === key;
      return { paints: [!exact && opacity !== undefined ? { ...bound, opacity } : bound] };
    }
    warnings.push(
      `Unknown color token "${value}" on "${where}"; left unfilled. Use get_design_context for valid names.`,
    );
    return { paints: [] };
  }

  private gridStyles?: Map<string, GridStyle>;

  /** A layout grid style by name (or a library's "lib:<key>"). */
  async gridStyle(name: string): Promise<GridStyle | undefined> {
    if (name.startsWith(LIB)) {
      const style = await importLibraryStyle(name);
      return style?.type === "GRID" ? (style as GridStyle) : undefined;
    }
    this.gridStyles ??= new Map((await figma.getLocalGridStylesAsync()).map((s) => [normalize(s.name), s]));
    return this.gridStyles.get(normalize(name));
  }

  private effectStyles?: Map<string, EffectStyle>;

  async effectStyle(name: string): Promise<EffectStyle | undefined> {
    if (name.startsWith(LIB)) {
      const style = await importLibraryStyle(name);
      return style?.type === "EFFECT" ? (style as EffectStyle) : undefined;
    }
    this.effectStyles ??= new Map((await figma.getLocalEffectStylesAsync()).map((s) => [normalize(s.name), s]));
    return this.effectStyles.get(normalize(name));
  }

  async textStyle(name: string): Promise<TextStyle | undefined> {
    if (name.startsWith(LIB)) {
      const style = await importLibraryStyle(name);
      return style?.type === "TEXT" ? (style as TextStyle) : undefined;
    }
    if (!this.textStyles) {
      const styles = await figma.getLocalTextStylesAsync();
      this.textStyles = new Map(styles.map((s) => [normalize(s.name), s]));
    }
    return this.textStyles.get(normalize(name));
  }
}

const normalize = (name: string) => name.trim().toLowerCase();

export type NumberKind = "spacing" | "radius" | "fontSize";

const NUMBER_KINDS: Record<NumberKind, { prefix: string; scopes: VariableScope[]; names: RegExp }> = {
  spacing: { prefix: "spacing/", scopes: ["GAP"], names: /spac|space|gap|gutter|padding|inset|margin/i },
  radius: { prefix: "rounded/", scopes: ["CORNER_RADIUS"], names: /radius|rounded|corner|round/i },
  fontSize: { prefix: "text/", scopes: ["FONT_SIZE"], names: /font|text|size|type/i },
};

/** The file's local FLOAT variables with their default values (aliases followed a few steps). */
async function loadNumbers() {
  const out: { name: string; value: number; scopes: VariableScope[]; variable: Variable }[] = [];
  const collections = new Map((await figma.variables.getLocalVariableCollectionsAsync()).map((c) => [c.id, c]));
  const variables = await figma.variables.getLocalVariablesAsync("FLOAT");
  const byId = new Map(variables.map((v) => [v.id, v]));
  const valueOf = async (v: Variable, depth: number): Promise<number | undefined> => {
    const c = collections.get(v.variableCollectionId);
    const raw = c ? v.valuesByMode[c.defaultModeId] : undefined;
    if (typeof raw === "number") return raw;
    if (depth < 3 && raw && typeof raw === "object" && "type" in raw && raw.type === "VARIABLE_ALIAS") {
      const target = byId.get(raw.id) ?? (await figma.variables.getVariableByIdAsync(raw.id));
      return target ? valueOf(target, depth + 1) : undefined;
    }
    return undefined;
  };
  for (const v of variables) {
    const value = await valueOf(v, 0);
    if (value !== undefined) out.push({ name: v.name, value, scopes: v.scopes, variable: v });
  }
  return out;
}

/** Apply a color value to fills or strokes, binding tokens when possible. */
export async function applyColor(
  node: SceneNode & MinimalFillsMixin & MinimalStrokesMixin,
  field: "fills" | "strokes",
  value: string,
  tokens: Tokens,
  warnings: string[],
): Promise<void> {
  const resolved = await tokens.color(value, warnings, node.name);
  if ("styleId" in resolved) {
    if (field === "fills") await node.setFillStyleIdAsync(resolved.styleId);
    else await node.setStrokeStyleIdAsync(resolved.styleId);
  } else {
    setPaints(node, field, resolved.paints);
  }
}

/**
 * Assign paints that may be bound to variables. Figma resets a bound paint's opacity to 1 when it is
 * assigned ("$primary/10"), but keeps it when set again on the paints the node already has.
 */
export function setPaints(node: MinimalFillsMixin & MinimalStrokesMixin, field: "fills" | "strokes", paints: Paint[]) {
  node[field] = paints;
  const now = node[field];
  if (Array.isArray(now) && lostOpacity(now, paints)) node[field] = withOpacity(now, paints);
}

/** setRangeFills with the same opacity fix, for text spans. */
export function setRangePaints(t: TextNode, start: number, end: number, paints: Paint[]) {
  t.setRangeFills(start, end, paints);
  const now = t.getRangeFills(start, end);
  if (Array.isArray(now) && lostOpacity(now, paints)) t.setRangeFills(start, end, withOpacity(now, paints));
}

const lostOpacity = (now: readonly Paint[], wanted: Paint[]) =>
  wanted.some((p, i) => Math.abs((now[i]?.opacity ?? 1) - (p.opacity ?? 1)) > 0.001);
const withOpacity = (now: readonly Paint[], wanted: Paint[]) =>
  now.map((p, i) => ({ ...p, opacity: wanted[i]?.opacity ?? p.opacity ?? 1 }));
