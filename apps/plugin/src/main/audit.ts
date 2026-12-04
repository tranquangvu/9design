import { tokenForUse, type ColorUse } from "@9design/shared/constants";
import type { AuditInput } from "@9design/shared";
import { toHex } from "./color";
import { loadFont } from "./fonts";

/**
 * Design-system drift: colors, type, spacing and radius that are not bound to
 * the file's variables and styles, and drawn layers that should be component
 * instances. With fix, exact matches are bound to their token in place.
 */

const MAX_NODES = 20_000;
const MAX_EXAMPLES = 12;

interface Drift {
  count: number;
  fixed: number;
  examples: { nodeId: string; layer: string; value: string }[];
}

const drift = (): Drift => ({ count: 0, fixed: 0, examples: [] });
const note = (d: Drift, node: BaseNode, value: string) => {
  d.count++;
  if (d.examples.length < MAX_EXAMPLES) d.examples.push({ nodeId: node.id, layer: node.name.slice(0, 50), value });
};

export async function auditDesignSystem(input: AuditInput) {
  // Tokens: color variables by hex (default mode), number variables by name prefix and value, text styles by metrics.
  // Every variable of a hex, not the first: shadcn's palette repeats colors across roles, and only the
  // use of a paint says which of them it is (see `tokenFor`).
  const colorVars = new Map<string, Variable[]>();
  const spacingVars = new Map<number, Variable>();
  const radiusVars = new Map<number, Variable>();
  // Collections once, not one lookup per variable (a design system has hundreds).
  const collections = new Map(
    (await figma.variables.getLocalVariableCollectionsAsync()).map((collection) => [collection.id, collection]),
  );
  for (const v of await figma.variables.getLocalVariablesAsync()) {
    const collection = collections.get(v.variableCollectionId);
    const value = collection ? v.valuesByMode[collection.defaultModeId] : undefined;
    if (v.resolvedType === "COLOR" && value && typeof value === "object" && "r" in value) {
      const rgba = value as RGBA;
      const hex = toHex(rgba, typeof rgba.a === "number" ? rgba.a : 1).toUpperCase();
      const same = colorVars.get(hex);
      if (same) same.push(v);
      else colorVars.set(hex, [v]);
    } else if (v.resolvedType === "FLOAT" && typeof value === "number") {
      if (v.name.startsWith("spacing/") && !spacingVars.has(value)) spacingVars.set(value, v);
      if (v.name.startsWith("rounded/") && !radiusVars.has(value)) radiusVars.set(value, v);
    }
  }
  /**
   * The variable a paint of this color should bind to. The hex alone is ambiguous — in light mode
   * `background`, `card`, `popover` and `primary-foreground` can all be white — so `tokenForUse`
   * decides from how the paint is used, the same rule the HTML converter binds with. Without it a
   * white label is bound to `background` and the auto-fix writes the wrong token into the file.
   *
   * `others` instead of a token: the color is a token color, but none of the tokens that have it
   * covers this use. Binding one anyway is what breaks the design in the other mode, so the paint is
   * reported as off-system and left alone.
   */
  const tokenFor = (hex: string, use: ColorUse): { token: Variable } | { others: string[] } | undefined => {
    const found = colorVars.get(hex);
    if (!found) return undefined;
    const name = tokenForUse(
      found.map((v) => v.name),
      use,
    );
    const token = name ? found.find((v) => v.name === name) : undefined;
    return token ? { token } : { others: found.map((v) => v.name) };
  };

  const textStyles = await figma.getLocalTextStylesAsync();
  const styleFor = (t: TextNode) => {
    if (typeof t.fontSize !== "number" || t.fontName === figma.mixed) return undefined;
    const font = t.fontName as FontName;
    const lh = t.lineHeight === figma.mixed ? null : t.lineHeight;
    return textStyles.find(
      (s) =>
        s.fontName.family === font.family &&
        s.fontName.style === font.style &&
        s.fontSize === t.fontSize &&
        (!lh ||
          lh.unit === "AUTO" ||
          s.lineHeight.unit === "AUTO" ||
          (s.lineHeight.unit === lh.unit && Math.abs(s.lineHeight.value - lh.value) < 0.5)),
    );
  };
  const componentNames = new Set(
    (
      await (async () => {
        await figma.loadAllPagesAsync();
        return figma.root.findAllWithCriteria({ types: ["COMPONENT_SET", "COMPONENT"] });
      })()
    )
      .filter((c) => !(c.type === "COMPONENT" && c.parent?.type === "COMPONENT_SET"))
      .map((c) => c.name.toLowerCase()),
  );

  // Scope: one frame, or every top-level frame of the current page.
  const roots: SceneNode[] = [];
  if (input.nodeId) {
    const n = await figma.getNodeByIdAsync(input.nodeId);
    if (!n || n.type === "PAGE" || n.type === "DOCUMENT") throw new Error(`Node ${input.nodeId} not found.`);
    roots.push(n as SceneNode);
  } else
    roots.push(
      ...figma.currentPage.children.filter((c) => c.name !== "Design System" && !c.name.startsWith("Components")),
    );
  const nodes: SceneNode[] = [];
  for (const r of roots) {
    nodes.push(r);
    if ("findAll" in r) nodes.push(...(r as FrameNode).findAll((n) => !insideInstance(n)));
    if (nodes.length > MAX_NODES) break;
  }

  const colors = drift(),
    offPalette = drift(),
    type = drift(),
    offScaleType = drift(),
    spacing = drift(),
    radius = drift(),
    drawn = drift();

  for (const node of nodes) {
    if (node.type === "INSTANCE" || node.type === "COMPONENT" || node.type === "COMPONENT_SET") continue;
    // Colors in fills and strokes.
    for (const field of ["fills", "strokes"] as const) {
      if (!(field in node)) continue;
      const paints = (node as GeometryMixin)[field];
      if (!Array.isArray(paints)) continue;
      let changed = false;
      const next = (paints as Paint[]).map((p) => {
        if (p.type !== "SOLID" || p.visible === false || p.boundVariables?.color) return p;
        if (node.type === "TEXT" && field === "fills" && (node as TextNode).fillStyleId) return p;
        if ("fillStyleId" in node && field === "fills" && typeof node.fillStyleId === "string" && node.fillStyleId)
          return p;
        const hex = toHex(p.color, p.opacity ?? 1).toUpperCase();
        const use = colorUse(node, field);
        const match = tokenFor(hex, use);
        if (!match) {
          note(offPalette, node, `${field} ${hex}`);
          return p;
        }
        if ("others" in match) {
          note(offPalette, node, `${field} ${hex} (${match.others.slice(0, 3).join(", ")}: no ${use} token)`);
          return p;
        }
        const token = match.token;
        note(colors, node, `${field} ${hex} → ${token.name}`);
        if (!input.fix) return p;
        changed = true;
        colors.fixed++;
        return figma.variables.setBoundVariableForPaint(p, "color", token);
      });
      if (changed) (node as GeometryMixin)[field] = next;
    }
    // Type.
    if (node.type === "TEXT") {
      const t = node as TextNode;
      if (!t.textStyleId || t.textStyleId === figma.mixed) {
        const style = t.textStyleId === figma.mixed ? undefined : styleFor(t);
        if (style) {
          note(type, t, `${String(t.fontSize)}px → ${style.name}`);
          if (input.fix) {
            try {
              await loadFont(style.fontName);
              await t.setTextStyleIdAsync(style.id);
              type.fixed++;
            } catch {
              // font unavailable: leave it
            }
          }
        } else
          note(
            offScaleType,
            t,
            `${t.fontName === figma.mixed ? "mixed" : (t.fontName as FontName).family} ${String(t.fontSize)}px`,
          );
      }
    }
    // Spacing and radius.
    if ("layoutMode" in node && (node as FrameNode).layoutMode !== "NONE") {
      const f = node as FrameNode;
      for (const key of ["itemSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const) {
        const value = f[key];
        if (!value || f.boundVariables?.[key]) continue;
        const token = spacingVars.get(value);
        if (!token) continue;
        note(spacing, f, `${key} ${value} → ${token.name}`);
        if (input.fix) {
          f.setBoundVariable(key, token);
          spacing.fixed++;
        }
      }
    }
    const r = "cornerRadius" in node ? (node as FrameNode).cornerRadius : 0;
    if (typeof r === "number" && r > 0) {
      const f = node as FrameNode;
      const bound = f.boundVariables?.topLeftRadius;
      const token = radiusVars.get(r);
      if (!bound && token) {
        note(radius, f, `radius ${r} → ${token.name}`);
        if (input.fix) {
          for (const k of ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"] as const)
            f.setBoundVariable(k, token);
          radius.fixed++;
        }
      }
    }
    // Drawn layers named like a component of the file.
    if (node.type === "FRAME" && componentNames.has(node.name.toLowerCase()) && node.parent?.type !== "PAGE")
      note(drawn, node, node.name);
  }

  const repeated = repeatedPatterns(nodes);
  const total = colors.count + type.count + spacing.count + radius.count;
  return {
    checkedNodes: nodes.length,
    fixable: { colors, type, spacing, radius },
    offSystem: { colors: offPalette, type: offScaleType },
    drawnComponents: drawn,
    repeated,
    summary: input.fix
      ? `Bound ${colors.fixed + type.fixed + spacing.fixed + radius.fixed} of ${total} values to tokens. ${offPalette.count} colors and ${offScaleType.count} text layers are outside the design system; ${drawn.count} drawn layers look like components.`
      : `${total} values match a token but are not bound (run with fix to bind them). ${offPalette.count} colors and ${offScaleType.count} text layers are outside the design system; ${drawn.count} drawn layers look like components.`,
  };
}

/**
 * Frames that repeat the same structure (layer types and nesting, similar size)
 * three or more times without being instances: candidates for a component.
 */
function repeatedPatterns(nodes: SceneNode[]) {
  const signature = (n: SceneNode, depth = 0): string => {
    if (depth > 3) return n.type[0]!;
    const kids = "children" in n ? (n as FrameNode).children.filter((c) => c.visible) : [];
    return `${n.type[0]}${kids.length ? `(${kids.map((k) => signature(k, depth + 1)).join(",")})` : ""}`;
  };
  const groups = new Map<string, FrameNode[]>();
  for (const n of nodes) {
    if (n.type !== "FRAME" || !("children" in n) || n.children.length < 2 || n.width < 60 || n.height < 32) continue;
    const key = `${signature(n)}|${Math.round(n.width / 16)}x${Math.round(n.height / 16)}`;
    if (key.length > 600) continue;
    const group = groups.get(key);
    if (group) group.push(n as FrameNode);
    else groups.set(key, [n as FrameNode]);
  }
  // Keep the outermost repeats (a card's inner rows repeat with the cards).
  const all = [...groups.values()].filter((g) => g.length >= 3);
  const ids = new Set(all.flatMap((g) => g.map((n) => n.id)));
  const outer = all.filter(
    (g) =>
      !g.some((n) => {
        for (let p = n.parent; p; p = p.parent) if (ids.has(p.id)) return true;
        return false;
      }),
  );
  return outer
    .sort((a, b) => b.length - a.length)
    .slice(0, 10)
    .map((g) => ({ name: g[0]!.name.slice(0, 50), count: g.length, ids: g.slice(0, 40).map((n) => n.id) }));
}

/**
 * How a paint is used, for `tokenFor`. Text and the vectors of an icon take a foreground token;
 * everything else is a surface or a border.
 */
function colorUse(node: SceneNode, field: "fills" | "strokes"): ColorUse {
  if (field === "strokes") return "stroke";
  return node.type === "TEXT" || node.type === "VECTOR" || node.type === "BOOLEAN_OPERATION" ? "text" : "fill";
}

function insideInstance(n: BaseNode): boolean {
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) if (p.type === "INSTANCE") return true;
  return false;
}
