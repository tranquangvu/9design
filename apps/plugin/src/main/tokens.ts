import { HEX_COLOR } from "@9design/shared/constants";
import { solid } from "./color";

/**
 * Resolves "$name" color references to the file's local color variables or
 * paint styles, and text style names to TextStyles. Loaded lazily, once per tool call.
 */
export class Tokens {
  private variables?: Map<string, Variable>;
  private paintStyles?: Map<string, PaintStyle>;
  private textStyles?: Map<string, TextStyle>;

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
    const key = normalize(value.slice(1));
    const variable = this.variables!.get(key);
    if (variable) {
      const base: SolidPaint = { type: "SOLID", color: { r: 0, g: 0, b: 0 } };
      return { paints: [figma.variables.setBoundVariableForPaint(base, "color", variable)] };
    }
    const style = this.paintStyles!.get(key);
    if (style) return { styleId: style.id };
    warnings.push(`Unknown color token "${value}" on "${where}"; left unfilled. Use get_design_context for valid names.`);
    return { paints: [] };
  }

  async textStyle(name: string): Promise<TextStyle | undefined> {
    if (!this.textStyles) {
      const styles = await figma.getLocalTextStylesAsync();
      this.textStyles = new Map(styles.map((s) => [normalize(s.name), s]));
    }
    return this.textStyles.get(normalize(name));
  }
}

const normalize = (name: string) => name.trim().toLowerCase();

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
    node[field] = resolved.paints;
  }
}
