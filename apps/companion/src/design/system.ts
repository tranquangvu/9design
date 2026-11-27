import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  FONTS,
  ICON_LIBRARIES,
  STYLE_PRESETS,
  THEME_TOKENS,
  iconPrefix,
  parseDesignSystem,
  resolveColors,
  TAILWIND_SPACING,
  snapSpacing,
  type ApplyDesignSystemInput,
  type DesignSystem,
  type DesignSystemState,
  type ThemeColors,
} from "@9design/shared";
import { writePrivate } from "../config";
import { projectDir } from "../sessions";
import { instanceResolver } from "./components";
import { KIT_REFERENCE, KITS, kitCss } from "./kit";

/**
 * A project's design system: stored in design-system.json, written into the
 * Figma file (variables + text styles + a style guide page), turned into the
 * Tailwind theme and kit that render_html compiles against, and described to
 * the model in the system prompt.
 */

export const COLLECTION = "Theme";
export const MODES = ["Light", "Dark"] as const;
export const STYLE_GUIDE_PAGE = "Design System";

const file = (projectId: string) => join(projectDir(projectId), "design-system.json");

export async function loadDesignSystem(projectId: string): Promise<DesignSystemState | null> {
  try {
    const raw = JSON.parse(await readFile(file(projectId), "utf8")) as Partial<DesignSystemState>;
    const system = parseDesignSystem(raw.system);
    if (!system) return null;
    const components = Array.isArray(raw.components)
      ? raw.components.filter((c) => c && typeof c.name === "string" && typeof c.id === "string" && c.properties && typeof c.properties === "object")
      : undefined;
    return {
      system,
      ...(typeof raw.appliedAt === "string" ? { appliedAt: raw.appliedAt } : {}),
      ...(typeof raw.styleGuideId === "string" ? { styleGuideId: raw.styleGuideId } : {}),
      ...(components?.length ? { components } : {}),
      ...(typeof raw.componentsId === "string" ? { componentsId: raw.componentsId } : {}),
    };
  } catch {
    return null;
  }
}

export async function saveDesignSystem(projectId: string, state: DesignSystemState) {
  await writePrivate(file(projectId), JSON.stringify(state, null, 2) + "\n");
}

const fontKind = (family: string) => FONTS.find((f) => f.family === family)?.kind ?? "sans";
const stack = (family: string) => {
  const kind = fontKind(family);
  return `"${family}", ${kind === "mono" ? "ui-monospace, monospace" : kind === "serif" ? "ui-serif, Georgia, serif" : "ui-sans-serif, system-ui, sans-serif"}`;
};
const headingFont = (ds: DesignSystem) => ds.headingFont ?? ds.font;

export function colorsFor(ds: DesignSystem): ThemeColors {
  return resolveColors(ds)[ds.mode];
}

/** Radius scale in px for a base radius in rem (shadcn: sm = r - 4px, md = r - 2px, lg = r, xl = r + 4px, …). */
export function radiusScale(ds: DesignSystem): Record<string, number> {
  const r = ds.radius * 16;
  const at = (delta: number) => Math.max(0, Math.round((r + delta) * 100) / 100);
  return { sm: at(-4), md: at(-2), lg: at(0), xl: at(4), "2xl": at(8), "3xl": at(12), "4xl": at(16) };
}

/** Tailwind input for render_html: theme colors, radius scale, fonts, base styles and the style's kit. */
export function designCss(ds: DesignSystem): string {
  const colors = colorsFor(ds);
  const vars = THEME_TOKENS.map((t) => `  --${t}: ${colors[t]};`).join("\n");
  const theme = THEME_TOKENS.map((t) => `  --color-${t}: var(--${t});`).join("\n");
  const radii = Object.entries({ sm: -4, md: -2, lg: 0, xl: 4, "2xl": 8, "3xl": 12, "4xl": 16 })
    .map(([k, d]) => `  --radius-${k}: max(0px, calc(var(--radius) + ${d}px));`)
    .join("\n");
  const mono = fontKind(ds.font) === "mono" ? ds.font : "JetBrains Mono";
  return `:root {
${vars}
  --radius: ${ds.radius}rem;
}
@theme inline {
${theme}
${radii}
  --font-sans: ${stack(ds.font)};
  --font-heading: ${stack(headingFont(ds))};
  --font-mono: ${stack(mono)};
}
@layer base {
  body { @apply bg-background text-foreground font-sans; }
  h1, h2, h3, h4, h5, h6 { font-family: var(--font-heading); }
}
${kitCss(ds.style)}`;
}

export interface TextStyleSpec {
  name: string;
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  textCase?: "none" | "upper" | "lower" | "title";
}

/** Type scale (Tailwind sizes), headings in the heading font. */
export function textStyles(ds: DesignSystem): TextStyleSpec[] {
  const h = headingFont(ds);
  const b = ds.font;
  const mono = fontKind(b) === "mono" ? b : "JetBrains Mono";
  const editorial = ds.style === "sera";
  return [
    { name: "Display", fontFamily: h, fontWeight: 700, fontSize: 48, lineHeight: 48, letterSpacing: -1.2 },
    { name: "Heading/H1", fontFamily: h, fontWeight: 700, fontSize: 36, lineHeight: 40, letterSpacing: -0.9 },
    { name: "Heading/H2", fontFamily: h, fontWeight: 600, fontSize: 30, lineHeight: 36, letterSpacing: -0.75 },
    { name: "Heading/H3", fontFamily: h, fontWeight: 600, fontSize: 24, lineHeight: 32, letterSpacing: -0.6 },
    { name: "Heading/H4", fontFamily: h, fontWeight: 600, fontSize: 20, lineHeight: 28 },
    { name: "Body/Large", fontFamily: b, fontWeight: 400, fontSize: 18, lineHeight: 28 },
    { name: "Body/Default", fontFamily: b, fontWeight: 400, fontSize: 16, lineHeight: 24 },
    { name: "Body/Small", fontFamily: b, fontWeight: 400, fontSize: 14, lineHeight: 20 },
    editorial
      ? { name: "Label", fontFamily: b, fontWeight: 600, fontSize: 12, lineHeight: 16, letterSpacing: 1.2, textCase: "upper" }
      : { name: "Label", fontFamily: b, fontWeight: 500, fontSize: 14, lineHeight: 20 },
    { name: "Caption", fontFamily: b, fontWeight: 400, fontSize: 12, lineHeight: 16 },
    { name: "Code", fontFamily: mono, fontWeight: 400, fontSize: 14, lineHeight: 20 },
  ];
}

/** Input for the plugin's apply_design_system tool. */
export function applyPayload(ds: DesignSystem): ApplyDesignSystemInput {
  const { light, dark } = resolveColors(ds);
  // The chosen appearance is the collection's default (first) mode.
  const order = ds.mode === "dark" ? (["Dark", "Light"] as const) : (["Light", "Dark"] as const);
  const value = (m: string) => (m === "Dark" ? dark : light);
  return {
    collection: COLLECTION,
    modes: [...order],
    colors: THEME_TOKENS.map((t) => ({ name: t, values: order.map((m) => value(m)[t]) })),
    numbers: [
      ...Object.entries(radiusScale(ds)).map(([k, v]) => ({ name: `radius/${k}`, value: v })),
      ...Object.entries(TAILWIND_SPACING)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => ({ name: `spacing/${k}`, value: v })),
    ],
    textStyles: textStyles(ds),
  };
}

/** Kit classes and the token their fill uses (for binding converted layers). */
const KIT_FILLS: Record<string, string> = {
  "ds-btn": "primary",
  "ds-btn-secondary": "secondary",
  "ds-btn-outline": "background",
  "ds-badge": "primary",
  "ds-badge-secondary": "secondary",
  "ds-card": "card",
  "ds-alert": "card",
  "ds-tabs": "muted",
  "ds-tab-active": "background",
  "ds-switch": "input",
  "ds-switch-on": "primary",
  "ds-switch-thumb": "background",
  "ds-checkbox-checked": "primary",
  "ds-avatar": "muted",
  "ds-separator": "border",
  "ds-kbd": "muted",
};

/** render_html options for a project with a design system (and, once created, its components). */
export function htmlDesign(ds: DesignSystem, components: DesignSystemState["components"] = []) {
  return {
    css: designCss(ds),
    tokens: { ...colorsFor(ds) } as Record<string, string>,
    classTokens: KIT_FILLS,
    textStyles: textStyles(ds),
    snapSpacing: true,
    ...(components.length ? { instance: instanceResolver(components) } : {}),
  };
}

/** The design-system section of the system prompt. */
export function designSystemPrompt(ds: DesignSystem, components: DesignSystemState["components"] = []): string {
  const style = STYLE_PRESETS.find((s) => s.id === ds.style)!;
  const icons = ICON_LIBRARIES.find((i) => i.id === ds.icons)!;
  const colors = colorsFor(ds);
  const r = radiusScale(ds);
  const main = ["background", "foreground", "card", "primary", "primary-foreground", "secondary", "muted", "muted-foreground", "accent", "destructive", "border", "input", "ring"] as const;
  const kit = KIT_REFERENCE.replace(/ICON\(([a-z-]+)\)/g, (_, name: string) => iconName(ds, name));
  return `# Design system (set up by the user for this project: follow it in every design)
Style: ${style.title}, ${style.description.toLowerCase()} ${KITS[ds.style].notes}
Colors: ${title(ds.baseColor)} base, ${accentLabel(ds)}${ds.overrides?.light || ds.overrides?.dark ? ", with hand-picked token values" : ""}. Appearance: ${ds.mode}. Radius: ${ds.radius}rem (sm ${r.sm}, md ${r.md}, lg ${r.lg}, xl ${r.xl}, 2xl ${r["2xl"]}px).
Fonts: ${ds.font}${ds.headingFont ? `, headings in ${ds.headingFont}` : ""}. Icons: ${icons.title} only (${icons.prefix}:<name>, e.g. ${icons.example}).
The file has these as Figma variables (collection "${COLLECTION}", modes Light/Dark: ${THEME_TOKENS.slice(0, 6).join(", ")}, …) and text styles (Display, Heading/H1–H4, Body/Large|Default|Small, Label, Caption, Code). A "${STYLE_GUIDE_PAGE}" page shows them.

With render_html (the theme and kit are preloaded):
- Colors: only semantic classes: bg-background text-foreground, bg-card text-card-foreground, bg-primary text-primary-foreground, bg-secondary text-secondary-foreground, bg-muted text-muted-foreground, bg-accent text-accent-foreground, text-destructive, border-border, border-input, ring-ring, bg-chart-1…5, bg-sidebar…; opacity modifiers are fine (bg-primary/10). No palette colors (bg-blue-500) or hex, except inside imagery. They become variable-bound fills.
- Radius: rounded-sm/md/lg/xl/2xl/3xl/4xl follow the theme radius. Type: font-sans, font-heading (h1–h6 use it), Tailwind sizes (text-4xl font-bold maps to Heading/H1, text-sm to Body/Small).
- Components: use the kit classes, already styled for ${style.title}:
${kit}
- Spacing follows the Tailwind scale only (gap-*, p-*, m-*, space-*: 1 = 4px, 2 = 8px, 3 = 12px, 4 = 16px, 6 = 24px, 8 = 32px, 12 = 48px, 16 = 64px, 24 = 96px); no arbitrary values like p-[18px]. Gaps and padding snap to the scale and bind to the file's spacing/* variables.
${components.length ? `- The kit is also a set of real Figma components in the file: ${components.map((c) => c.name).join(", ")}. Plain kit markup becomes instances of them automatically (keep a button's or badge's content to its text label; icon buttons and composed alerts stay drawn).
` : ""}With render (DSL): use $tokens ($primary, $background, $muted-foreground, …), textStyle names, gap/padding on the Tailwind scale (4, 8, 12, 16, 24, 32, 48, 64…)${components.length ? `, and instance nodes of the components (ids: ${components.map((c) => `${c.name} ${c.id}`).join(", ")}; properties as listed by get_design_context)` : ""}.

Token values (${ds.mode}): ${main.map((t) => `${t} ${colors[t]}`).join(", ")}.`;
}

const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
const accentLabel = (ds: DesignSystem) => (ds.brandColor ? `brand color ${ds.brandColor}` : ds.accent ? `${title(ds.accent)} accent` : "neutral primary");

/** Best-effort icon name in the chosen library for a lucide-style name. */
export function iconName(ds: DesignSystem, name: string): string {
  const prefix = iconPrefix(ds);
  const remix: Record<string, string> = { "chevron-down": "arrow-down-s-line", check: "check-line", info: "information-line", "arrow-right": "arrow-right-line", plus: "add-line", search: "search-line", star: "star-line", mail: "mail-line" };
  const huge: Record<string, string> = { "chevron-down": "arrow-down-01", check: "tick-02", info: "information-circle", "arrow-right": "arrow-right-01", plus: "add-01", search: "search-01", star: "star", mail: "mail-01" };
  const tabler: Record<string, string> = { info: "info-circle" };
  const phosphor: Record<string, string> = { "chevron-down": "caret-down", info: "info", mail: "envelope" };
  const map: Record<string, Record<string, string>> = { ri: remix, hugeicons: huge, tabler, ph: phosphor };
  return `${prefix}:${map[prefix]?.[name] ?? name}`;
}

/** HTML of the style guide page (colors, type, components), rendered with render_html. */
export function styleGuideHtml(ds: DesignSystem, projectName: string): string {
  const style = STYLE_PRESETS.find((s) => s.id === ds.style)!;
  const colors = colorsFor(ds);
  const icon = (n: string, cls = "size-4") => `<iconify-icon icon="${iconName(ds, n)}" class="${cls}"></iconify-icon>`;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const swatch = (t: string) => `
      <div class="flex flex-col gap-2" data-name="${t}">
        <div class="h-16 rounded-lg ring-1 ring-foreground/10" style="background:${colors[t as keyof ThemeColors]}" data-fill="$${t}"></div>
        <div class="flex flex-col"><span class="text-sm font-medium">${t}</span><span class="text-xs text-muted-foreground font-mono">${colors[t as keyof ThemeColors]}</span></div>
      </div>`;
  const groups: [string, string[]][] = [
    ["Surfaces", ["background", "foreground", "card", "card-foreground", "popover", "muted", "muted-foreground"]],
    ["Brand & actions", ["primary", "primary-foreground", "secondary", "secondary-foreground", "accent", "accent-foreground", "destructive"]],
    ["Lines & charts", ["border", "input", "ring", "chart-1", "chart-2", "chart-3", "chart-4", "chart-5"]],
  ];
  const type = textStyles(ds)
    .map(
      (t) => `
      <div class="flex items-baseline gap-8 border-b border-border pb-4" data-name="${t.name}">
        <span class="w-40 shrink-0 text-xs text-muted-foreground font-mono">${t.name} · ${t.fontSize}/${t.lineHeight}</span>
        <span data-text-style="${t.name}" style="font-family:'${t.fontFamily}';font-size:${t.fontSize}px;line-height:${t.lineHeight}px;font-weight:${t.fontWeight};letter-spacing:${t.letterSpacing ?? 0}px;${t.textCase === "upper" ? "text-transform:uppercase;" : ""}">${t.name.startsWith("Code") ? "const theme = useTheme()" : t.fontSize >= 20 ? "Design systems that scale" : "The quick brown fox jumps over the lazy dog."}</span>
      </div>`,
    )
    .join("");
  return `
<div class="flex w-[1440px] flex-col gap-16 bg-background p-16 text-foreground" data-name="Design System · ${esc(style.title)}">
  <header class="flex flex-col gap-3" data-name="Header">
    <span class="ds-badge ds-badge-secondary">${esc(style.title)} · ${title(ds.baseColor)} · ${esc(accentLabel(ds))}</span>
    <h1 class="text-5xl font-bold tracking-tight">${esc(projectName)} design system</h1>
    <p class="max-w-2xl text-lg text-muted-foreground">${esc(style.description)} ${esc(ds.font)}${ds.headingFont ? ` with ${esc(ds.headingFont)} headings` : ""}, ${ds.radius}rem radius, ${esc(ICON_LIBRARIES.find((i) => i.id === ds.icons)!.title)} icons.</p>
  </header>

  <section class="flex flex-col gap-8" data-name="Colors">
    <h2 class="text-2xl font-semibold">Colors</h2>
    ${groups.map(([name, tokens]) => `<div class="flex flex-col gap-4" data-name="${name}"><h3 class="text-sm font-medium text-muted-foreground">${name}</h3><div class="grid grid-cols-8 gap-4">${tokens.map(swatch).join("")}</div></div>`).join("")}
  </section>

  <section class="flex flex-col gap-6" data-name="Typography">
    <h2 class="text-2xl font-semibold">Typography</h2>
    <div class="flex flex-col gap-4">${type}</div>
  </section>

  <section class="flex flex-col gap-8" data-name="Components">
    <h2 class="text-2xl font-semibold">Components</h2>
    <div class="flex flex-col gap-3" data-name="Buttons">
      <h3 class="text-sm font-medium text-muted-foreground">Buttons</h3>
      <div class="flex flex-wrap items-center gap-3">
        <button class="ds-btn">Primary</button>
        <button class="ds-btn ds-btn-secondary">Secondary</button>
        <button class="ds-btn ds-btn-outline">Outline</button>
        <button class="ds-btn ds-btn-ghost">Ghost</button>
        <button class="ds-btn ds-btn-destructive">Destructive</button>
        <button class="ds-btn ds-btn-link">Link</button>
        <button class="ds-btn">${icon("plus")}With icon</button>
        <button class="ds-btn ds-btn-outline ds-btn-icon">${icon("search")}</button>
      </div>
      <div class="flex items-center gap-3">
        <button class="ds-btn ds-btn-sm">Small</button>
        <button class="ds-btn">Default</button>
        <button class="ds-btn ds-btn-lg">Large</button>
      </div>
    </div>
    <div class="flex flex-col gap-3" data-name="Badges">
      <h3 class="text-sm font-medium text-muted-foreground">Badges</h3>
      <div class="flex items-center gap-3">
        <span class="ds-badge">Default</span><span class="ds-badge ds-badge-secondary">Secondary</span><span class="ds-badge ds-badge-outline">Outline</span><span class="ds-badge ds-badge-destructive">Destructive</span>
      </div>
    </div>
    <div class="grid grid-cols-3 gap-8">
      <div class="flex flex-col gap-4" data-name="Form">
        <h3 class="text-sm font-medium text-muted-foreground">Form</h3>
        <div class="flex flex-col gap-2"><label class="ds-label">Email</label><input class="ds-input" placeholder="you@example.com"></div>
        <div class="flex flex-col gap-2"><label class="ds-label">Plan</label><div class="ds-input ds-select"><span>Pro</span>${icon("chevron-down", "size-4 text-muted-foreground")}</div></div>
        <div class="flex flex-col gap-2"><label class="ds-label">Message</label><textarea class="ds-textarea" placeholder="Tell us more…"></textarea></div>
        <div class="flex items-center gap-2"><span class="ds-checkbox ds-checkbox-checked">${icon("check", "size-3.5")}</span><span class="text-sm">Send me updates</span></div>
        <div class="flex items-center gap-2"><span class="ds-switch ds-switch-on"><span class="ds-switch-thumb"></span></span><span class="text-sm">Notifications</span></div>
      </div>
      <div class="flex flex-col gap-4" data-name="Card">
        <h3 class="text-sm font-medium text-muted-foreground">Card</h3>
        <div class="ds-card">
          <div class="ds-card-header"><div class="ds-card-title">Upgrade to Pro</div><div class="ds-card-description">Unlimited projects, priority support and advanced analytics.</div></div>
          <div class="ds-card-content flex flex-col gap-3">
            <div class="flex items-baseline gap-1"><span class="text-3xl font-bold">$12</span><span class="text-sm text-muted-foreground">/ month</span></div>
            <div class="ds-separator"></div>
            <div class="flex items-center gap-2 text-sm">${icon("check", "size-4 text-primary")}Unlimited projects</div>
            <div class="flex items-center gap-2 text-sm">${icon("check", "size-4 text-primary")}Priority support</div>
          </div>
          <div class="ds-card-footer"><button class="ds-btn w-full">Get started</button></div>
        </div>
      </div>
      <div class="flex flex-col gap-4" data-name="Navigation and feedback">
        <h3 class="text-sm font-medium text-muted-foreground">Navigation & feedback</h3>
        <div class="ds-tabs"><span class="ds-tab ds-tab-active">Overview</span><span class="ds-tab">Analytics</span><span class="ds-tab">Reports</span></div>
        <div class="ds-alert">${icon("info", "size-4 mt-0.5")}<div class="flex flex-col gap-0.5"><span class="font-medium">Heads up</span><span class="text-muted-foreground">You can change the theme at any time.</span></div></div>
        <div class="ds-alert ds-alert-destructive">${icon("info", "size-4 mt-0.5")}<div class="flex flex-col gap-0.5"><span class="font-medium">Payment failed</span><span>Update your card to keep your plan.</span></div></div>
        <div class="flex items-center gap-3"><span class="ds-avatar">AL</span><span class="ds-avatar">MK</span><span class="ds-avatar">JS</span><kbd class="ds-kbd">⌘K</kbd></div>
      </div>
    </div>
  </section>
</div>`;
}

/** Snap gap and padding in render/update input to the Tailwind spacing scale. */
export function snapDslSpacing(tool: "render" | "update", input: unknown): unknown {
  const snapProps = (p: Record<string, unknown>) => {
    const out = { ...p };
    if (typeof out.gap === "number") out.gap = snapSpacing(out.gap);
    if (typeof out.padding === "number") out.padding = snapSpacing(out.padding);
    else if (Array.isArray(out.padding)) out.padding = out.padding.map((v) => (typeof v === "number" ? snapSpacing(v) : v));
    return out;
  };
  if (!input || typeof input !== "object") return input;
  const i = input as Record<string, unknown>;
  if (tool === "render" && Array.isArray(i.nodes)) return { ...i, nodes: i.nodes.map((n) => (n && typeof n === "object" ? snapProps(n as Record<string, unknown>) : n)) };
  if (tool === "update" && Array.isArray(i.changes)) {
    return { ...i, changes: i.changes.map((c) => (c && typeof c === "object" && (c as { set?: unknown }).set ? { ...c, set: snapProps((c as { set: Record<string, unknown> }).set) } : c)) };
  }
  return input;
}

/** The project's components that still exist in the file (the user may delete them). */
export async function liveComponents(state: DesignSystemState, callTool: (name: "nodes_exist", input: unknown) => Promise<unknown>) {
  if (!state.components?.length) return [];
  try {
    const { existing } = (await callTool("nodes_exist", { ids: state.components.map((c) => c.id) })) as { existing: string[] };
    return state.components.filter((c) => existing.includes(c.id));
  } catch {
    return [];
  }
}
