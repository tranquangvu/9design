import { TAILWIND_FONT_WEIGHT, TAILWIND_SPACING, TAILWIND_TEXT, THEME_TOKENS } from "@9design/shared";
import { unrotatedTopLeft } from "./convert-items";

/**
 * Canvas → HTML + Tailwind: the inverse of render_html, for editing a
 * selection in the format models write best. Input is get_selection's flat
 * DSL (Figma ids). Output keeps what render_html maps back: auto layout as
 * flex, spacing as Tailwind steps, theme tokens as semantic classes, other
 * tokens as data-fill/data-color, text styles, icons, images, and instances
 * (kit components back to ds-* markup, others as <figma-instance>).
 * Every element carries data-figma-id so the model can still target it with update.
 */

// get_selection's DSL is untyped JSON from the plugin (with read-only extras such as figmaType);
// every field is checked where it is used, so a precise type would only add casts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- see above
type N = Record<string, any>;

export interface FromDslOptions {
  /** The design system's radius scale (px by step), to write rounded-md instead of rounded-[8px]. */
  radius?: Record<string, number>;
  /** Kit components (id → name) to turn instances back into ds-* markup. */
  components?: { id: string; name: string }[];
  /** The design system's font families: text in them needs no font-family. */
  fonts?: string[];
  /** Icon components (component id → Iconify id): their instances, and the icons swapped into buttons, become <iconify-icon>. */
  icons?: Record<string, string>;
}

/** px → the first Tailwind spacing step of that size (looked up for every gap, padding and size). */
const STEP_BY_PX = new Map<number, string>();
for (const [name, value] of Object.entries(TAILWIND_SPACING)) if (!STEP_BY_PX.has(value)) STEP_BY_PX.set(value, name);
const step = (v: number) => STEP_BY_PX.get(v);

const spacing = (prefix: string, v: number) => {
  const s = step(Math.abs(v));
  const neg = v < 0 ? "-" : "";
  return s !== undefined ? `${neg}${prefix}-${s}` : `${prefix}-[${v}px]`;
};
const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/** Grid tracks: equal columns as grid-cols-<n>, anything else as an explicit track list. */
function gridClasses(n: N): string[] {
  const out: string[] = [];
  const columns = Math.max(1, typeof n.columns === "number" ? n.columns : 2);
  const track = (v: unknown) => (typeof v === "number" ? px(v) : v === "hug" ? "auto" : "minmax(0,1fr)");
  const sizes: unknown[] = Array.isArray(n.columnSizes) ? n.columnSizes : [];
  const cols = Array.from({ length: columns }, (_, i) => track(sizes[i] ?? "fill"));
  out.push(cols.every((c) => c === "minmax(0,1fr)") ? `grid-cols-${columns}` : `grid-cols-[${cols.join("_")}]`);
  // All-hug rows are CSS's own default (auto), so they need no class.
  const rows: unknown[] = Array.isArray(n.rowSizes) ? n.rowSizes : [];
  if (rows.length && rows.some((r) => r !== "hug")) out.push(`grid-rows-[${rows.map(track).join("_")}]`);
  return out;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const isToken = (v: unknown): v is string => typeof v === "string" && v.startsWith("$");
/** A theme color, alone or with Tailwind's opacity modifier ("$primary/10"). */
const themeToken = (v: string) => (THEME_TOKENS as readonly string[]).includes(v.slice(1).replace(/\/\d{1,3}$/, ""));

/** Colors: theme tokens as classes, other tokens as data attributes, hex as arbitrary values. */
function color(
  prefix: "bg" | "text" | "border" | "ring",
  value: string,
  attrs: Record<string, string>,
  attr: string,
): string {
  if (isToken(value)) {
    if (themeToken(value)) return `${prefix}-${value.slice(1)}`;
    attrs[attr] = value;
    return "";
  }
  return `${prefix}-[${value}]`;
}

function gradientCss(g: N): string {
  const stops = (g.stops as N[]).map((s) => `${s.color} ${Math.round(s.position * 100)}%`).join(", ");
  return g.type === "radial" ? `radial-gradient(${stops})` : `linear-gradient(${g.angle ?? 180}deg, ${stops})`;
}

function shadowCss(s: N[]): string {
  return s
    .map((x) => `${x.inset ? "inset " : ""}${x.x}px ${x.y}px ${x.blur}px ${x.spread ?? 0}px ${x.color}`)
    .join(", ");
}

/** Selection DSL → one HTML snippet per selected root. */
export function dslToHtml(nodes: N[], opts: FromDslOptions = {}): { id: string; name: string; html: string }[] {
  const byParent = new Map<string | null, N[]>();
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    const parent = n.parent && ids.has(n.parent) ? n.parent : null;
    const siblings = byParent.get(parent);
    if (siblings) siblings.push(n);
    else byParent.set(parent, [n]);
  }

  const radiusByPx = new Map<number, string>();
  for (const [name, value] of Object.entries(opts.radius ?? {}))
    if (!radiusByPx.has(value)) radiusByPx.set(value, name);
  const radiusClass = (r: number, corner = "") => {
    const named = radiusByPx.get(r);
    return named ? `rounded${corner}-${named}` : r >= 9999 ? `rounded${corner}-full` : `rounded${corner}-[${px(r)}]`;
  };
  const kit = new Map((opts.components ?? []).map((c) => [c.id, c.name]));
  const icons = opts.icons ?? {};
  const sizeClass = (size: number) => {
    const s = step(Math.round(size));
    return s !== undefined ? `size-${s}` : `size-[${Math.round(size)}px]`;
  };

  const render = (n: N, parent: N | null, depth: number): string => {
    const pad = "  ".repeat(depth);
    const cls: string[] = [];
    const attrs: Record<string, string> = { "data-figma-id": n.id };
    const style: string[] = [];
    if (n.name && n.type !== "text") attrs["data-name"] = n.name;
    // Component internals, written back the way convert.ts reads them.
    if (n.visible === false) attrs["data-hidden"] = "";
    if (typeof n.toggle === "string") attrs["data-toggle"] = n.toggle;
    if (typeof n.link === "string" && n.link) attrs["data-link"] = n.link;
    if (typeof n.swap === "string") attrs["data-swap"] = n.swap;
    const parentDir = parent?.layout ?? "vertical";

    // Sizing inside the parent (Figma fill/hug/fixed → flex rules).
    const size = (axis: "width" | "height", value: unknown) => {
      const main = (axis === "width") === (parentDir === "horizontal");
      if (typeof value === "number")
        cls.push(`${axis === "width" ? "w" : "h"}-[${px(value)}]`, ...(parent && main ? ["shrink-0"] : []));
      else if (value === "fill")
        cls.push(
          parent && parentDir !== "none"
            ? main
              ? "flex-1 min-w-0"
              : "self-stretch"
            : axis === "width"
              ? "w-full"
              : "h-full",
        );
      else if (value === "hug") {
        if (axis === "width" && n.type !== "text") cls.push("w-fit");
        // Figma never shrinks hugging children; CSS would, in a fixed-size or scrolling frame with more content.
        if (parent && main && parentDir !== "none" && (parent.scroll || typeof parent[axis] === "number"))
          cls.push("shrink-0");
      }
    };
    const turn = typeof n.rotation === "number" && Math.abs(n.rotation) > 0.01 ? n.rotation : 0;
    if (n.position === "absolute" || (parent && parent.layout === "none" && typeof n.x === "number")) {
      // CSS turns the box around its center, Figma around the corner x/y names: left/top is the
      // box before the rotation, so the browser lays it out where Figma draws it.
      const at =
        turn && typeof n.width === "number" && typeof n.height === "number"
          ? unrotatedTopLeft(n.x ?? 0, n.y ?? 0, n.width, n.height, turn)
          : { x: n.x ?? 0, y: n.y ?? 0 };
      // Fixed layers of the screen (the root) are position: fixed; elsewhere they stay absolute.
      cls.push(n.fixed && parent && !parent.parent ? "fixed" : "absolute", `left-[${px(at.x)}]`, `top-[${px(at.y)}]`);
    }
    if (turn) cls.push(`rotate-[${Math.round(turn * 100) / 100}deg]`);
    if (parent?.layout === "grid" && n.position !== "absolute") {
      // Tailwind counts grid lines from 1; the DSL counts cells from 0.
      if (typeof n.column === "number") cls.push(`col-start-${n.column + 1}`);
      if (typeof n.row === "number") cls.push(`row-start-${n.row + 1}`);
      if (typeof n.columnSpan === "number" && n.columnSpan > 1) cls.push(`col-span-${n.columnSpan}`);
      if (typeof n.rowSpan === "number" && n.rowSpan > 1) cls.push(`row-span-${n.rowSpan}`);
    }
    if (typeof n.opacity === "number" && n.opacity < 1) style.push(`opacity:${n.opacity}`);
    if (n.visible === false) cls.push("hidden");

    const attrText = () =>
      Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${esc(v)}"`)
        .join("");
    const open = (tag: string) => {
      const classes = cls.filter(Boolean);
      return `<${tag}${classes.length ? ` class="${classes.join(" ")}"` : ""}${style.length ? ` style="${esc(style.join(";"))}"` : ""}${attrText()}>`;
    };

    switch (n.type) {
      case "text": {
        size("width", n.width ?? "hug");
        textClasses(n, cls, attrs, style, opts.fonts ?? []);
        if (n.width === "hug" || !n.width) cls.push("whitespace-nowrap");
        return `${pad}${open("p")}${textContent(n)}</p>`;
      }
      case "icon":
        cls.push(`size-[${px(n.size ?? 24)}]`);
        if (n.color) cls.push(color("text", n.color, attrs, "data-color"));
        attrs.icon = n.icon;
        return `${pad}${open("iconify-icon")}</iconify-icon>`;
      case "image": {
        size("width", n.width);
        size("height", n.height);
        cls.push(n.fit === "fit" ? "object-contain" : "object-cover");
        if (typeof n.radius === "number") cls.push(radiusClass(n.radius));
        attrs.src = n.url;
        return `${pad}${open("img")}`;
      }
      case "instance": {
        const iconId = icons[n.componentId as string];
        if (iconId) {
          cls.push(typeof n.width === "number" ? sizeClass(n.width) : "size-4");
          attrs.icon = iconId;
          return `${pad}${open("iconify-icon")}</iconify-icon>`;
        }
        size("width", n.width);
        if (typeof n.height === "number") size("height", n.height);
        const kitName = kit.get(n.componentId);
        const kitHtml = kitName ? kitMarkup(kitName, n.properties ?? {}) : null;
        if (kitHtml) {
          const [tag, classes, inner] = kitHtml;
          cls.unshift(classes);
          return `${pad}${open(tag)}${inner}</${tag}>`;
        }
        attrs.component = n.componentId;
        if (n.properties) attrs.props = JSON.stringify(n.properties);
        return `${pad}${open("figma-instance")}</figma-instance>`;
      }
      case "frame":
      case "rect":
      case "ellipse": {
        const kids = byParent.get(n.id) ?? [];
        const layout = n.type === "frame" ? (n.layout ?? "vertical") : "none";
        if (layout === "vertical") cls.push("flex flex-col");
        else if (layout === "horizontal") cls.push("flex", ...(n.wrap ? ["flex-wrap"] : []));
        else if (layout === "grid") cls.push("grid", ...gridClasses(n));
        if (layout === "grid") {
          if (typeof n.gap === "number" && n.gap) cls.push(spacing("gap-y", n.gap));
          const columnGap = typeof n.columnGap === "number" ? n.columnGap : n.gap;
          if (typeof columnGap === "number" && columnGap) cls.push(spacing("gap-x", columnGap));
          if (n.padding !== undefined) cls.push(...paddingClasses(n.padding));
        } else if (layout !== "none") {
          cls.push(n.crossAlign === "center" ? "items-center" : n.crossAlign === "end" ? "items-end" : "items-start");
          if (n.mainAlign === "center") cls.push("justify-center");
          else if (n.mainAlign === "end") cls.push("justify-end");
          else if (n.mainAlign === "space-between") cls.push("justify-between");
          if (typeof n.gap === "number" && n.gap)
            cls.push(
              n.gap < 0 ? spacing(layout === "horizontal" ? "space-x" : "space-y", n.gap) : spacing("gap", n.gap),
            );
          if (n.padding !== undefined) cls.push(...paddingClasses(n.padding));
        }
        // A positioned frame already anchors its absolute children (and relative would override it).
        if (
          (layout === "none" || kids.some((k) => k.position === "absolute")) &&
          !cls.includes("absolute") &&
          !cls.includes("fixed")
        )
          cls.push("relative");
        size("width", n.width ?? "hug");
        size("height", n.height ?? (layout === "none" ? undefined : "hug"));
        if (n.type === "ellipse") cls.push("rounded-full");
        paint(n, cls, attrs, style);
        if (typeof n.radius === "number" && n.radius) cls.push(radiusClass(n.radius));
        else if (Array.isArray(n.radius))
          ["-tl", "-tr", "-br", "-bl"].forEach((c, i) => n.radius[i] && cls.push(radiusClass(n.radius[i], c)));
        stroke(n, cls, attrs);
        if (n.effectStyle?.startsWith("shadow/")) cls.push(`shadow-${n.effectStyle.slice(7)}`);
        else if (n.shadow) style.push(`box-shadow:${shadowCss(Array.isArray(n.shadow) ? n.shadow : [n.shadow])}`);
        if (n.blur) cls.push(`blur-[${px(n.blur)}]`);
        if (n.backdropBlur) cls.push(`backdrop-blur-[${px(n.backdropBlur)}]`);
        const scroll = { vertical: "overflow-y-auto", horizontal: "overflow-x-auto", both: "overflow-auto" }[
          n.scroll as string
        ];
        if (scroll) cls.push(scroll);
        else if (n.clip) cls.push("overflow-hidden");
        if (n.note) attrs["data-note"] = n.note;
        if (typeof n.gridStyle === "string" && n.gridStyle) attrs["data-grid-style"] = n.gridStyle;
        const inner = kids.map((k) => render(k, n, depth + 1)).join("\n");
        return inner ? `${pad}${open("div")}\n${inner}\n${pad}</div>` : `${pad}${open("div")}</div>`;
      }
      default:
        // Nodes the DSL cannot express (vectors, groups of shapes…): keep their box; edit around them with update.
        size("width", n.width);
        size("height", n.height);
        attrs["data-unsupported"] = n.figmaType ?? n.type;
        return `${pad}${open("div")}</div>`;
    }
  };

  function paddingClasses(p: number | number[]): string[] {
    if (typeof p === "number") return p ? [spacing("p", p)] : [];
    const [t, r, b, l] = p as number[];
    if (t === b && l === r && t === l) return t ? [spacing("p", t!)] : [];
    if (t === b && l === r) return [...(t ? [spacing("py", t!)] : []), ...(l ? [spacing("px", l!)] : [])];
    return [
      ...(t ? [spacing("pt", t!)] : []),
      ...(r ? [spacing("pr", r!)] : []),
      ...(b ? [spacing("pb", b!)] : []),
      ...(l ? [spacing("pl", l!)] : []),
    ];
  }

  function paint(n: N, cls: string[], attrs: Record<string, string>, style: string[]) {
    if (n.fill === undefined) return;
    const fills: unknown[] = Array.isArray(n.fill) ? n.fill : [n.fill];
    const images: string[] = [];
    for (const f of fills) {
      if (typeof f === "string") cls.push(color("bg", f, attrs, "data-fill"));
      else if ((f as N).type === "image") images.push(`url("${(f as N).url}")`);
      else images.push(gradientCss(f as N));
    }
    if (images.length)
      style.push(
        `background-image:${images.reverse().join(", ")}`,
        "background-size:cover",
        "background-position:center",
      );
  }

  function stroke(n: N, cls: string[], attrs: Record<string, string>) {
    const s = n.stroke as N | undefined;
    if (!s) return;
    if (s.align === "outside" && typeof s.width === "number") {
      cls.push(s.width === 1 ? "ring-1" : `ring-[${px(s.width)}]`, color("ring", s.color, attrs, "data-stroke"));
      return;
    }
    // Figma strokes outside layout (the default) draw inside the box without taking space: an inset ring.
    if (!n.strokeInLayout && typeof s.width === "number") {
      cls.push(`ring-[${px(s.width)}]`, "ring-inset", color("ring", s.color, attrs, "data-stroke"));
      return;
    }
    if (typeof s.width === "number") cls.push(s.width === 1 ? "border" : `border-[${px(s.width)}]`);
    else
      ["t", "r", "b", "l"].forEach(
        (side, i) => s.width[i] && cls.push(s.width[i] === 1 ? `border-${side}` : `border-${side}-[${px(s.width[i])}]`),
      );
    cls.push(color("border", s.color, attrs, "data-stroke"));
    if (s.dash) cls.push("border-dashed");
  }

  function kitMarkup(name: string, props: N): [string, string, string] | null {
    const variant = (props.Variant as string | undefined)?.toLowerCase();
    // Text properties are keyed "Label#1:2" in Figma: match on the name before the "#".
    const propKey = (key: string) => Object.keys(props).find((p) => p.split("#")[0] === key);
    const label = (key: string) => {
      const k = propKey(key);
      return k ? esc(String(props[k])) : "";
    };
    const v = (base: string) => (variant && variant !== "default" ? ` ${base}-${variant}` : "");
    const prop = (key: string) => props[propKey(key) ?? ""];
    // An icon slot that is shown: the swapped-in icon component as <iconify-icon>.
    const slot = (swap: string, toggle?: string) => {
      if (toggle && prop(toggle) !== true) return "";
      const icon = icons[String(prop(swap) ?? "")];
      return icon ? `<iconify-icon icon="${esc(icon)}"></iconify-icon>` : "";
    };
    const state = (props.State as string | undefined)?.toLowerCase();
    switch (name) {
      case "Button": {
        const size = (props.Size as string | undefined)?.toLowerCase();
        if (size === "icon") return ["button", `ds-btn${v("ds-btn")} ds-btn-icon`, slot("Icon")];
        return [
          "button",
          `ds-btn${v("ds-btn")}${size && size !== "default" ? ` ds-btn-${size}` : ""}`,
          `${slot("Leading", "Leading icon")}${label("Label")}${slot("Trailing", "Trailing icon")}`,
        ];
      }
      case "Nav item":
        return [
          "a",
          `ds-nav-item${state === "active" ? " ds-nav-item-active" : ""}`,
          `${slot("Icon", "Show icon")}${label("Label")}`,
        ];
      case "Menu item":
        return [
          "div",
          `ds-menu-item${state === "disabled" ? " ds-menu-item-disabled" : state === "hover" ? " ds-menu-item-hover" : ""}`,
          `${slot("Icon", "Show icon")}${label("Label")}`,
        ];
      case "Alert":
      case "Toast": {
        const base = name === "Alert" ? "ds-alert" : "ds-toast";
        return [
          "div",
          `${base}${v(base)}`,
          `${slot("Icon")}<div class="flex flex-col gap-0.5"><span class="font-medium">${label("Title")}</span><span>${label("Description")}</span></div>`,
        ];
      }
      // The chevrons of a select and an accordion row live in the component, not in a property:
      // leaving them out of the markup is what makes these round-trip (the instance draws them again).
      case "Select":
        return ["div", "ds-input ds-select", label("Label")];
      case "Breadcrumb item":
        return ["span", state === "current" ? "ds-breadcrumb-current" : "ds-breadcrumb-item", label("Label")];
      case "Accordion row": {
        const answer = label("Answer");
        const isOpen = state === "expanded" && answer;
        return [
          "div",
          "ds-accordion-item",
          `<div class="ds-accordion-trigger">${label("Label")}</div>${isOpen ? `<span class="ds-accordion-content">${answer}</span>` : ""}`,
        ];
      }
      case "Skeleton":
        return ["div", `ds-skeleton${props.Shape === "Circle" ? " rounded-full" : ""}`, ""];
      case "Badge":
        return ["span", `ds-badge${v("ds-badge")}`, label("Label")];
      case "Checkbox":
        return ["span", `ds-checkbox${props.Checked === "True" ? " ds-checkbox-checked" : ""}`, ""];
      case "Switch":
        return [
          "span",
          `ds-switch${props.Checked === "True" ? " ds-switch-on" : ""}`,
          `<span class="ds-switch-thumb"></span>`,
        ];
      case "Avatar":
        return ["span", "ds-avatar", label("Initials")];
      case "Kbd":
        return ["kbd", "ds-kbd", label("Keys")];
      case "Separator":
        return ["div", "ds-separator", ""];
      default:
        return null;
    }
  }

  return (byParent.get(null) ?? []).map((root) => ({
    id: root.id,
    name: root.name ?? root.id,
    html: render(root, null, 0),
  }));
}

const WEIGHT_NAME = Object.fromEntries(Object.entries(TAILWIND_FONT_WEIGHT).map(([k, v]) => [v, k]));

function textClasses(n: N, cls: string[], attrs: Record<string, string>, style: string[], fonts: string[]) {
  const named = /^text-([a-z0-9]+)\/font-([a-z]+)( tracking-tight)?$/.exec(n.textStyle ?? "");
  const mono = /^font-mono\/text-([a-z0-9]+)$/.exec(n.textStyle ?? "");
  if (named) cls.push(`text-${named[1]}`, `font-${named[2]}`, ...(named[3] ? ["tracking-tight"] : []));
  else if (mono) cls.push("font-mono", `text-${mono[1]}`);
  else {
    if (n.textStyle) attrs["data-text-style"] = n.textStyle;
    const size = Object.entries(TAILWIND_TEXT).find(
      ([, [s, lh]]) => s === n.fontSize && (n.lineHeight === undefined || lh === n.lineHeight),
    )?.[0];
    if (size) cls.push(`text-${size}`);
    else if (n.fontSize)
      cls.push(`text-[${px(n.fontSize)}]`, ...(n.lineHeight ? [`leading-[${px(n.lineHeight)}]`] : []));
    if (n.fontWeight && n.fontWeight !== 400)
      cls.push(WEIGHT_NAME[n.fontWeight] ? `font-${WEIGHT_NAME[n.fontWeight]}` : `font-[${n.fontWeight}]`);
    if (typeof n.letterSpacing === "number" && n.letterSpacing) {
      const tight = n.fontSize && Math.abs(n.letterSpacing - n.fontSize * -0.025) < 0.05;
      cls.push(tight ? "tracking-tight" : `tracking-[${px(n.letterSpacing)}]`);
    }
  }
  if (n.fontFamily && !fonts.includes(n.fontFamily) && !named && !mono) style.push(`font-family:'${n.fontFamily}'`);
  if (n.italic) cls.push("italic");
  if (n.decoration === "underline") cls.push("underline");
  if (n.decoration === "strikethrough") cls.push("line-through");
  if (n.textCase === "upper") cls.push("uppercase");
  if (n.textCase === "lower") cls.push("lowercase");
  if (n.textCase === "title") cls.push("capitalize");
  if (n.align === "center") cls.push("text-center");
  if (n.align === "right") cls.push("text-right");
  if (n.maxLines) cls.push(n.maxLines === 1 ? "truncate" : `line-clamp-${n.maxLines}`);
  if (typeof n.color === "string") cls.push(color("text", n.color, attrs, "data-color"));
  else if (n.color && typeof n.color === "object") {
    cls.push("bg-clip-text", "text-transparent");
    style.push(`background-image:${gradientCss(n.color)}`);
  }
}

/** Text with spans for styled ranges. */
function textContent(n: N): string {
  const text: string = n.text ?? "";
  const spans: N[] = (n.spans ?? []).filter((s: N) => s.start < s.end).sort((a: N, b: N) => a.start - b.start);
  const out: string[] = [];
  let at = 0;
  const br = (s: string) => esc(s).replace(/\n/g, "<br>");
  for (const s of spans) {
    if (s.start < at) continue;
    out.push(br(text.slice(at, s.start)));
    const cls: string[] = [];
    const attrs: Record<string, string> = {};
    const style: string[] = [];
    if (s.fontWeight)
      cls.push(WEIGHT_NAME[s.fontWeight] ? `font-${WEIGHT_NAME[s.fontWeight]}` : `font-[${s.fontWeight}]`);
    if (s.fontSize) cls.push(`text-[${px(s.fontSize)}]`);
    if (s.italic) cls.push("italic");
    if (s.italic === false) cls.push("not-italic");
    if (s.decoration === "underline") cls.push("underline");
    if (s.decoration === "strikethrough") cls.push("line-through");
    if (s.fontFamily) style.push(`font-family:'${s.fontFamily}'`);
    if (typeof s.color === "string") cls.push(color("text", s.color, attrs, "data-color"));
    else if (s.color) {
      cls.push("bg-clip-text", "text-transparent");
      style.push(`background-image:${gradientCss(s.color)}`);
    }
    const a = Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${esc(v)}"`)
      .join("");
    out.push(
      `<span class="${cls.join(" ")}"${style.length ? ` style="${esc(style.join(";"))}"` : ""}${a}>${br(text.slice(s.start, s.end))}</span>`,
    );
    at = s.end;
  }
  out.push(br(text.slice(at)));
  return out.join("");
}
