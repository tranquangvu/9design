import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  BASELINE_GRID,
  FONTS,
  GRID_STYLES,
  ICON_LIBRARIES,
  RADIUS_FACTORS,
  STYLE_PRESETS,
  THEME_TOKENS,
  radiusPx,
  iconPrefix,
  parseDesignSystem,
  resolveColors,
  TAILWIND_FONT_WEIGHT,
  TAILWIND_SHADOW,
  TAILWIND_SPACING,
  spacingVariable,
  TAILWIND_TEXT,
  TAILWIND_TRACKING,
  snapSpacing,
  type ApplyDesignSystemInput,
  type DesignSystem,
  type DesignSystemState,
  type FileDesignSystem,
  type ThemeColors,
} from "@9design/shared";
import { writePrivate } from "../config";
import { projectDir } from "../sessions";
import { ICON_COMPONENT_SIZE, ICON_REF, instanceResolver } from "./components";
import { KIT_REFERENCE, KITS, kitCss } from "./kit";
import type { Learned } from "./learn";
import { mobileKitCss, mobileKitReference } from "./mobile-kit";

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
    const icons = idMap(raw.icons);
    const shared = idMap(raw.shared);
    const components = Array.isArray(raw.components)
      ? raw.components.filter(
          (c) =>
            c &&
            typeof c.name === "string" &&
            typeof c.id === "string" &&
            c.properties &&
            typeof c.properties === "object",
        )
      : undefined;
    return {
      system,
      ...(typeof raw.appliedAt === "string" ? { appliedAt: raw.appliedAt } : {}),
      ...(typeof raw.styleGuideId === "string" ? { styleGuideId: raw.styleGuideId } : {}),
      ...(components?.length ? { components } : {}),
      ...(typeof raw.componentsId === "string" ? { componentsId: raw.componentsId } : {}),
      ...(icons ? { icons } : {}),
      ...(typeof raw.iconsId === "string" ? { iconsId: raw.iconsId } : {}),
      ...(shared ? { shared } : {}),
    };
  } catch {
    return null;
  }
}

/** A stored name → Figma id map, or null when it is missing or malformed. */
function idMap(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object") return null;
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    (e): e is [string, string] => typeof e[1] === "string" && e[0].length <= 120,
  );
  return entries.length ? Object.fromEntries(entries) : null;
}

export async function saveDesignSystem(projectId: string, state: DesignSystemState) {
  await writePrivate(file(projectId), JSON.stringify(state, null, 2) + "\n");
}

/** A design system that was saved but never written into the file (the apply was refused) is forgotten. */
export async function deleteDesignSystem(projectId: string) {
  await rm(file(projectId), { force: true });
}

/** A design system learned from the file's existing designs (no system yet), with what it was learned from. */
export interface LearnedDesignState {
  at: string;
  frames: number;
  learned: Learned;
}

const learnedFile = (projectId: string) => join(projectDir(projectId), "learned-design-system.json");

export async function loadLearnedDesign(projectId: string): Promise<LearnedDesignState | null> {
  try {
    const raw = JSON.parse(await readFile(learnedFile(projectId), "utf8")) as Partial<LearnedDesignState>;
    const system = parseDesignSystem(raw.learned?.system);
    if (!system || !raw.learned?.style || typeof raw.at !== "string") return null;
    return { at: raw.at, frames: Number(raw.frames) || 0, learned: { system, style: raw.learned.style } };
  } catch {
    return null;
  }
}

export async function saveLearnedDesign(projectId: string, state: LearnedDesignState | null) {
  if (!state) await rm(learnedFile(projectId), { force: true });
  else await writePrivate(learnedFile(projectId), JSON.stringify(state, null, 2) + "\n");
}

const fileChoice = (projectId: string) => join(projectDir(projectId), "file-design-system.json");

/** Whether the project designs with the file's own design system (null: not chosen, not detected). */
export async function loadFileDesignSystem(projectId: string): Promise<FileDesignSystem | null> {
  try {
    const raw = JSON.parse(await readFile(fileChoice(projectId), "utf8")) as Partial<FileDesignSystem>;
    if (typeof raw.since !== "string") return null;
    return { since: raw.since, detected: raw.detected === true, ...(raw.summary ? { summary: raw.summary } : {}) };
  } catch {
    return null;
  }
}

export async function saveFileDesignSystem(projectId: string, choice: FileDesignSystem | null) {
  if (!choice) await rm(fileChoice(projectId), { force: true });
  else await writePrivate(fileChoice(projectId), JSON.stringify(choice, null, 2) + "\n");
}

const fontKind = (family: string) => FONTS.find((f) => f.family === family)?.kind ?? "sans";
const stack = (family: string) => {
  const kind = fontKind(family);
  return `"${family}", ${kind === "mono" ? "ui-monospace, monospace" : kind === "serif" ? "ui-serif, Georgia, serif" : "ui-sans-serif, system-ui, sans-serif"}`;
};
const headingFont = (ds: DesignSystem) => ds.headingFont ?? ds.font;
/** A monospace body font doubles as the code font; otherwise code is in JetBrains Mono. */
const monoFont = (ds: DesignSystem) => (fontKind(ds.font) === "mono" ? ds.font : "JetBrains Mono");

export function colorsFor(ds: DesignSystem): ThemeColors {
  return resolveColors(ds)[ds.mode];
}

/** Radius scale in px for a base radius in rem (shadcn's: sm = r × 0.6, md = r × 0.8, lg = r, xl = r × 1.4, …). */
export function radiusScale(ds: DesignSystem): Record<string, number> {
  return Object.fromEntries(
    Object.keys(RADIUS_FACTORS).map((k) => [k, radiusPx(k as keyof typeof RADIUS_FACTORS, ds.radius)]),
  );
}

/** Tailwind input for render_html: theme colors, radius scale, fonts, base styles and the style's kit. */
export function designCss(ds: DesignSystem): string {
  const colors = colorsFor(ds);
  const vars = THEME_TOKENS.map((t) => `  --${t}: ${colors[t]};`).join("\n");
  const theme = THEME_TOKENS.map((t) => `  --color-${t}: var(--${t});`).join("\n");
  const radii = Object.entries(RADIUS_FACTORS)
    .map(([k, f]) => `  --radius-${k}: ${f === 1 ? "var(--radius)" : `calc(var(--radius) * ${f})`};`)
    .join("\n");
  const mono = monoFont(ds);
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
${kitCss(ds.style)}
${mobileKitCss()}`;
}

export interface TextStyleSpec {
  name: string;
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  textCase?: "none" | "upper" | "lower" | "title";
  description?: string;
  bind?: { fontSize?: string; fontWeight?: string; fontFamily?: string };
}

const TEXT_STYLE_SIZES = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl"] as const;
const TEXT_STYLE_WEIGHTS = ["normal", "medium", "semibold", "bold"] as const;
/** Sizes from here up are headings: heading font, plus a tracking-tight variant of the heavy weights. */
const HEADING_FROM = 5; // index of "2xl"

/**
 * Text styles named exactly like the Tailwind classes they stand for
 * ("text-sm/font-medium", "text-4xl/font-bold tracking-tight", "font-mono/text-sm"),
 * bound to the text/*, font-weight/* and font/* variables.
 */
export function textStyles(ds: DesignSystem): TextStyleSpec[] {
  const out: TextStyleSpec[] = [];
  const family = {
    sans: ds.font,
    heading: headingFont(ds),
    mono: monoFont(ds),
  };
  TEXT_STYLE_SIZES.forEach((size, i) => {
    const [fontSize, lineHeight] = TAILWIND_TEXT[size]!;
    const heading = i >= HEADING_FROM;
    const font = heading ? "heading" : "sans";
    for (const weight of TEXT_STYLE_WEIGHTS) {
      const fontWeight = TAILWIND_FONT_WEIGHT[weight]!;
      const variants = heading && (weight === "semibold" || weight === "bold") ? [false, true] : [false];
      for (const tight of variants) {
        const classes = `text-${size} font-${weight}${tight ? " tracking-tight" : ""}`;
        out.push({
          name: `text-${size}/font-${weight}${tight ? " tracking-tight" : ""}`,
          fontFamily: family[font],
          fontWeight,
          fontSize,
          lineHeight,
          ...(tight ? { letterSpacing: Math.round(fontSize * TAILWIND_TRACKING.tight! * 100) / 100 } : {}),
          description: `${classes}${heading ? " font-heading" : ""} · ${fontSize}/${lineHeight}px`,
          bind: { fontSize: `text/${size}`, fontWeight: `font-weight/${weight}`, fontFamily: `font/${font}` },
        });
      }
    }
  });
  for (const size of ["xs", "sm"] as const) {
    const [fontSize, lineHeight] = TAILWIND_TEXT[size]!;
    out.push({
      name: `font-mono/text-${size}`,
      fontFamily: family.mono,
      fontWeight: 400,
      fontSize,
      lineHeight,
      description: `font-mono text-${size} · ${fontSize}/${lineHeight}px`,
      bind: { fontSize: `text/${size}`, fontWeight: "font-weight/normal", fontFamily: "font/mono" },
    });
  }
  return out;
}

/** Text style names written by earlier versions, renamed in place on the next apply. */
const LEGACY_TEXT_STYLES: Record<string, string> = {
  Display: "text-5xl/font-bold tracking-tight",
  "Heading/H1": "text-4xl/font-bold tracking-tight",
  "Heading/H2": "text-3xl/font-semibold tracking-tight",
  "Heading/H3": "text-2xl/font-semibold tracking-tight",
  "Heading/H4": "text-xl/font-semibold",
  "Body/Large": "text-lg/font-normal",
  "Body/Default": "text-base/font-normal",
  "Body/Small": "text-sm/font-normal",
  Label: "text-sm/font-medium",
  Caption: "text-xs/font-normal",
  Code: "font-mono/text-sm",
};

/**
 * Input for the plugin's apply_design_system tool. Every token is named like
 * the Tailwind class it stands for, and carries its CSS variable as Dev Mode
 * code syntax and the classes in its description.
 */
/** The apply payload without `adopt`, which depends on the project (see writeDesignSystem). */
export function applyPayload(ds: DesignSystem): Omit<ApplyDesignSystemInput, "adopt"> {
  const { light, dark } = resolveColors(ds);
  // The chosen appearance is the collection's default (first) mode.
  const order = ds.mode === "dark" ? (["Dark", "Light"] as const) : (["Light", "Dark"] as const);
  const value = (m: string) => (m === "Dark" ? dark : light);
  const radius = radiusScale(ds);
  const fonts = {
    sans: ds.font,
    heading: headingFont(ds),
    mono: monoFont(ds),
  };
  return {
    collection: COLLECTION,
    modes: [...order],
    colors: THEME_TOKENS.map((t) => ({
      name: t,
      values: order.map((m) => value(m)[t]),
      codeSyntax: `var(--${t})`,
      description: `bg-${t} · text-${t} · border-${t}`,
    })),
    numbers: [
      ...Object.entries(TAILWIND_SPACING)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => ({
          name: spacingVariable(k),
          value: v,
          codeSyntax: `--spacing(${k === "px" ? "1px" : k})`,
          description: `p-${k} · m-${k} · gap-${k} · ${v}px`,
        })),
      ...Object.entries(radius).map(([k, v]) => ({
        name: `rounded/${k}`,
        value: v,
        codeSyntax: `var(--radius-${k})`,
        description: `rounded-${k} · ${v}px`,
      })),
      ...Object.entries(TAILWIND_TEXT).map(([k, [size, lh]]) => ({
        name: `text/${k}`,
        value: size,
        codeSyntax: `var(--text-${k})`,
        description: `text-${k} · ${size}px, line height ${lh}px`,
      })),
      ...Object.entries(TAILWIND_FONT_WEIGHT).map(([k, w]) => ({
        name: `font-weight/${k}`,
        value: w,
        codeSyntax: `var(--font-weight-${k})`,
        description: `font-${k} · ${w}`,
      })),
    ],
    strings: (["sans", "heading", "mono"] as const).map((k) => ({
      name: `font/${k}`,
      value: fonts[k],
      codeSyntax: `var(--font-${k})`,
      description: `font-${k} · ${fonts[k]}`,
    })),
    textStyles: textStyles(ds),
    effectStyles: Object.entries(TAILWIND_SHADOW).map(([k, shadows]) => ({
      name: `shadow/${k}`,
      description: `shadow-${k}`,
      shadows,
    })),
    gridStyles: [
      ...GRID_STYLES.map((g) => ({
        name: g.name,
        description: `${g.columns} columns, ${g.gutter}px gutter, ${g.margin}px margins — for ${g.width}px screens`,
        grids: [{ pattern: "columns" as const, count: g.columns, gutter: g.gutter, margin: g.margin }],
      })),
      {
        name: BASELINE_GRID.name,
        description: `${BASELINE_GRID.size}px baseline — spacing and type land on it`,
        grids: [{ pattern: "grid" as const, size: BASELINE_GRID.size }],
      },
    ],
    renames: {
      variables: Object.keys(radius).map((k) => ({ from: `radius/${k}`, to: `rounded/${k}` })),
      textStyles: Object.entries(LEGACY_TEXT_STYLES).map(([from, to]) => ({ from, to })),
    },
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
  // Surfaces that share a color with background and card in light mode: the class says which token it is.
  "ds-sidebar": "sidebar",
  "ds-menu": "popover",
  "ds-toast": "popover",
  "ds-dialog": "background",
  "ds-tooltip": "foreground",
  "ds-skeleton": "accent",
};

/**
 * render_html options for a project with a design system (and, once created, its components).
 * `app`: an app screen (render_html with a device), designed freely rather than with the web kit.
 */
export function htmlDesign(
  ds: DesignSystem,
  components: DesignSystemState["components"] = [],
  { app = false }: { app?: boolean } = {},
) {
  return {
    css: designCss(ds),
    tokens: { ...colorsFor(ds) } as Record<string, string>,
    classTokens: KIT_FILLS,
    textStyles: textStyles(ds),
    snapSpacing: true,
    effectStyles: true,
    // With components in the file, kit markup becomes instances and so do icons (of icon components made on demand).
    ...(components.length
      ? {
          instance: instanceResolver(components, { app }),
          iconInstances: { prefix: ICON_REF, size: ICON_COMPONENT_SIZE },
        }
      : {}),
  };
}

/** The design-system section of the system prompt. */
export function designSystemPrompt(ds: DesignSystem, components: DesignSystemState["components"] = []): string {
  const style = STYLE_PRESETS.find((s) => s.id === ds.style)!;
  const icons = ICON_LIBRARIES.find((i) => i.id === ds.icons)!;
  const colors = colorsFor(ds);
  const r = radiusScale(ds);
  const main = [
    "background",
    "foreground",
    "card",
    "primary",
    "primary-foreground",
    "secondary",
    "muted",
    "muted-foreground",
    "accent",
    "destructive",
    "border",
    "input",
    "ring",
  ] as const;
  const kit = KIT_REFERENCE.replace(/ICON\(([a-z-]+)\)/g, (_, name: string) => iconName(ds, name));
  return `# Design system (set up by the user for this project: follow it in every design)
Style (web pages): ${style.title}, ${style.description.toLowerCase()} ${KITS[ds.style].notes}
Colors: ${title(ds.baseColor)} base, ${accentLabel(ds)}${ds.overrides?.light || ds.overrides?.dark ? ", with hand-picked token values" : ""}. Appearance: ${ds.mode}. Radius: ${ds.radius}rem (sm ${r.sm}, md ${r.md}, lg ${r.lg}, xl ${r.xl}, 2xl ${r["2xl"]}px).
Fonts: ${ds.font}${ds.headingFont ? `, headings in ${ds.headingFont}` : ""}. Icons: ${icons.title} only (${icons.prefix}:<name>, e.g. ${icons.example}).
Every token in the file is named like its Tailwind class, so developers can map designs to code at a glance (collection "${COLLECTION}", modes Light/Dark):
- colors: ${THEME_TOKENS.slice(0, 6).join(", ")}, … (= bg-*/text-*/border-* names); spacing/<step> (p-4 → spacing/4 = 16px); rounded/sm…4xl; text/xs…9xl (font sizes); font-weight/normal…black; font/sans, font/heading, font/mono
- layout grid styles: ${GRID_STYLES.map((g) => `${g.name} (${g.columns} col)`).join(", ")}, ${BASELINE_GRID.name} — put the one for the screen's width on the screen element (data-grid-style="grid/desktop"; DSL gridStyle), so the designer can see the columns the layout follows
- text styles "text-<size>/font-<weight>" (+ " tracking-tight" for 2xl and up), e.g. text-sm/font-medium, text-4xl/font-bold tracking-tight, font-mono/text-sm; effect styles shadow/2xs…2xl
Use these exact Tailwind classes (text-*, font-*, tracking-tight, rounded-*, shadow-*, gap-*/p-*) and the layers bind to the matching tokens. A "${STYLE_GUIDE_PAGE}" page shows them.

With render_html (the theme and kit are preloaded):
- Colors: only semantic classes: bg-background text-foreground, bg-card text-card-foreground, bg-primary text-primary-foreground, bg-secondary text-secondary-foreground, bg-muted text-muted-foreground, bg-accent text-accent-foreground, text-destructive, border-border, border-input, ring-ring, bg-chart-1…5, bg-sidebar…; opacity modifiers are fine (bg-primary/10). No palette colors (bg-blue-500) or hex, except inside imagery. They become variable-bound fills.
- Radius: rounded-sm/md/lg/xl/2xl/3xl/4xl follow the theme radius. Type: font-sans, font-heading (h1–h6 use it), Tailwind sizes (text-4xl font-bold maps to Heading/H1, text-sm to Body/Small).
- Web pages: build controls with the kit classes, already styled for ${style.title}:
${kit}
- App screens (render_html with device) are not web pages: never use the ds-* kit or the ${style.title} style there. Design the app's own look freely, as a product designer would for this app and its platform, from the same theme: semantic colors, fonts, text sizes, rounded-*, the spacing scale and ${icons.title} icons. Give the app its own components: mark each reusable piece (buttons, inputs, cards, list rows, chips, navigation bar, tab bar, sheets) data-shared="App/<Name>" (App/Button, App/Card, App/Tab bar), with the same name and structure on every screen, so each becomes one component the screens share.${
    ds.platforms?.length
      ? `
  Native kits are there as a starting point, not a rule: use them where they fit the design (their buttons, switches and chips become the file's ${(ds.platforms ?? []).map((p) => (p === "ios" ? "iOS" : "M3")).join(" and ")} components):
${mobileKitReference(ds)}`
      : ""
  }
- Spacing follows the Tailwind scale only (gap-*, p-*, m-*, space-*: 1 = 4px, 2 = 8px, 3 = 12px, 4 = 16px, 6 = 24px, 8 = 32px, 12 = 48px, 16 = 64px, 24 = 96px); no arbitrary values like p-[18px]. Gaps and padding snap to the scale and bind to the file's spacing/* variables.
${
  components.length
    ? `- On web pages, the kit is also a set of real Figma components in the file: ${components.map((c) => c.name).join(", ")}. Every component on a page must be an instance of the design system, as a designer's file would be, so editing a component changes every design that uses it. Kit markup becomes instances automatically: buttons (a label with an icon before and/or after it, or one icon with ds-btn-icon), badges, inputs, checkboxes, switches, radios, chips, tabs, nav items and menu items (label with an optional icon before it), alerts and toasts (a title and a description), tooltips, skeletons, pagination, avatars (initials), kbd, separators. Icons become instances of icon components. A <button> drawn with plain classes in the kit's colors also becomes a Button. Write controls with the kit classes, never as hand-made look-alikes.
`
    : ""
}- Composed blocks are components too: put data-shared="<Name>" on every card (ds-card), table, dialog, empty state, menu and composed alert, on a block that appears on several pages (header / nav, footer, sidebar) and on each copy of a repeated item (pricing tier, product card, list row, testimonial, feature): every copy becomes an instance of one component kept on the "${STYLE_GUIDE_PAGE}" page, made the first time and reused on every later page, each with its own texts, images and icons. Keep every copy of a name the same structure (same layers, different content); a different structure needs a different name. Use the same names on every page of a product. render_html warns about kit blocks left without data-shared: fix them.
Graphics (${GRAPHIC_KINDS}): render_html with kind "graphic"; in this project they follow this design system like every design: its colors as tokens, its fonts and text styles, its radius and components.
With render (DSL): use $tokens ($primary, $background, $muted-foreground, …), textStyle names, gap/padding on the Tailwind scale (4, 8, 12, 16, 24, 32, 48, 64…)${components.length ? `, and instance nodes of the components (ids: ${components.map((c) => `${c.name} ${c.id}`).join(", ")}; properties as listed by get_design_context)` : ""}.

Token values (${ds.mode}): ${main.map((t) => `${t} ${colors[t]}`).join(", ")}.`;
}

/** What counts as a graphic: a one-off piece that needs no design system (render_html kind "graphic"). */
export const GRAPHIC_KINDS =
  "banners and ads, posters and flyers, social posts, stories and covers, video thumbnails, app store screenshots and promo images, illustrations and drawings, logos, icons and stickers, invitations, greeting cards, certificates and business cards, infographics, wallpapers and one-off slides";

/** How graphics are designed: their own palette and type, no tokens to bind. */
export const GRAPHICS_PROMPT = `Graphics need no design system: ${GRAPHIC_KINDS}. Call render_html with kind "graphic" (and plan without a designSystem). Choose the palette and type for the piece itself, from its message, audience and mood, as its designer would; any hex colors, fonts from the curated list (set_design_system's font choices).`;

/**
 * The design-system section for a project that has none yet: the model picks one that fits the
 * product before its first design, so that design and every later one bind to tokens.
 */
export const NO_DESIGN_SYSTEM_PROMPT = `# Design system (none yet)
This project has no design system yet. Set it up before the first new design, from what the user gives you:
1. Read everything first: the request, every attachment (view_attachment for images and PDF pages, read_attachment for files and a PDF's text) and any link to the brand's site (brand_from_url). A brand or style guide is the source of truth: take its exact values, never "something close" to them.
2. Choose the design system: brandColor (the brand's main color, its exact hex when given), font and headingFont (the brand's fonts, or the closest curated ones), radius (from its corners and buttons), mode (the appearance the brand lives in), style (web pages), icons (closest to its iconography), and platforms only when app screens should start from a native iOS or Material kit. Put every other exact color the brand prescribes in overrides for that appearance (background, foreground, muted-foreground, border, destructive, …). Attached design tokens (a Tailwind/shadcn CSS file or tokens JSON) go through import_tokens instead.
   With no brand materials (only a prompt), every choice is yours, the colors included: decide each one for this product as its designer would, from who uses it, the mood it needs and how it should stand out. Fonts, icons, styles, base colors and modes come from their lists; the brand color is any hex.
3. Set it: when you plan (plan_design or plan_flow), put these choices in the plan's designSystem with a one-line why; the user sees them with the plan, and they are applied before its first design, so do not call set_design_system for it yourself. Without a plan, call set_design_system. Either way, tell the user in one line what you chose and why (with materials: what you took from them and what you could not match).
4. When the materials say more than colors and type (the product, its audience, voice, logo use, imagery, layout and component rules, do's and don'ts), record them with write_project_brief so every later design follows them.
5. Then design.
It writes Theme variables (colors, spacing, radius, type), text styles and components into the file and tells you its tokens; every design after it binds to them. Skip it only to edit existing work, or for a graphic (below). There is no default: a new screen or page without one is refused until it is set up.
${GRAPHICS_PROMPT}`;

/**
 * The design-system section for a project that keeps the file's own system: the model designs with
 * its tokens, styles and components (get_design_context) and never adds a 9design system.
 */
export const FILE_DESIGN_SYSTEM_PROMPT = `# Design system (the file's own)
This Figma file has its own design system, and the user keeps it: never call set_design_system and never add a second system or a style guide. Before designing, call get_design_context and build with what it lists: color variables and styles as "$token" (data-fill, data-color and data-stroke in render_html; fill and color in DSL), text styles by name (data-text-style; textStyle), and the file's components as instances (<figma-instance>; instance nodes) instead of drawing look-alikes. When the file works from a team library, its components, text styles and paint styles carry "lib:<key>" ids (get_design_context's library and libraryCatalog): use them like local ones (component="lib:<key>", data-text-style="lib:<key>", data-fill="$lib:<key>"), and library variables by name ($name). Follow the file's conventions too: spacing and corner radius on its own number scale (numberVariables; matching values bind to them), its layout grid on screens (data-grid-style="<name>" on the screen element; gridStyle), and layer names in the style its screens use (get_page_overview). The ds-* kit classes do not exist here. Use raw values only where the file has no token for them. Graphics (banners, posters, social posts, …) follow this system too.`;

const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
const accentLabel = (ds: DesignSystem) =>
  ds.brandColor ? `brand color ${ds.brandColor}` : ds.accent ? `${title(ds.accent)} accent` : "neutral primary";

/**
 * The icon names the kit, the style guide and the default icon components use (Lucide's names), in
 * every other library, by Iconify prefix. Every name has an entry in every library (a test checks it):
 * a name missing here would fall through as-is and draw a placeholder where the library calls the
 * icon something else. Checked against Iconify's collections.
 */
export const KIT_ICON_NAMES = [
  "info",
  "circle-check",
  "circle-alert",
  "plus",
  "arrow-right",
  "arrow-left",
  "chevron-down",
  "chevron-right",
  "chevron-up",
  "check",
  "x",
  "search",
  "download",
  "external-link",
  "mail",
  "play",
  "settings",
  "user",
  "trash-2",
  "pencil",
  "copy",
  "menu",
  "ellipsis",
  "heart",
  "star",
  "share-2",
  "house",
] as const;

export const ICON_NAMES: Record<string, Record<(typeof KIT_ICON_NAMES)[number], string>> = {
  tabler: {
    info: "info-circle",
    "circle-check": "circle-check",
    "circle-alert": "alert-circle",
    plus: "plus",
    "arrow-right": "arrow-right",
    "arrow-left": "arrow-left",
    "chevron-down": "chevron-down",
    "chevron-right": "chevron-right",
    "chevron-up": "chevron-up",
    check: "check",
    x: "x",
    search: "search",
    download: "download",
    "external-link": "external-link",
    mail: "mail",
    play: "player-play",
    settings: "settings",
    user: "user",
    "trash-2": "trash",
    pencil: "pencil",
    copy: "copy",
    menu: "menu-2",
    ellipsis: "dots",
    heart: "heart",
    star: "star",
    "share-2": "share",
    house: "home",
  },
  hugeicons: {
    info: "information-circle",
    "circle-check": "checkmark-circle-02",
    "circle-alert": "alert-circle",
    plus: "add-01",
    "arrow-right": "arrow-right-01",
    "arrow-left": "arrow-left-01",
    "chevron-down": "arrow-down-01",
    "chevron-right": "arrow-right-01",
    "chevron-up": "arrow-up-01",
    check: "tick-02",
    x: "cancel-01",
    search: "search-01",
    download: "download-01",
    "external-link": "link-square-02",
    mail: "mail-01",
    play: "play",
    settings: "settings-01",
    user: "user",
    "trash-2": "delete-02",
    pencil: "pencil-edit-01",
    copy: "copy-01",
    menu: "menu-01",
    ellipsis: "more-horizontal",
    heart: "favourite",
    star: "star",
    "share-2": "share-08",
    house: "home-01",
  },
  ph: {
    info: "info",
    "circle-check": "check-circle",
    "circle-alert": "warning-circle",
    plus: "plus",
    "arrow-right": "arrow-right",
    "arrow-left": "arrow-left",
    "chevron-down": "caret-down",
    "chevron-right": "caret-right",
    "chevron-up": "caret-up",
    check: "check",
    x: "x",
    search: "magnifying-glass",
    download: "download-simple",
    "external-link": "arrow-square-out",
    mail: "envelope",
    play: "play",
    settings: "gear",
    user: "user",
    "trash-2": "trash",
    pencil: "pencil-simple",
    copy: "copy",
    menu: "list",
    ellipsis: "dots-three",
    heart: "heart",
    star: "star",
    "share-2": "share-network",
    house: "house",
  },
  ri: {
    info: "information-line",
    "circle-check": "checkbox-circle-line",
    "circle-alert": "error-warning-line",
    plus: "add-line",
    "arrow-right": "arrow-right-line",
    "arrow-left": "arrow-left-line",
    "chevron-down": "arrow-down-s-line",
    "chevron-right": "arrow-right-s-line",
    "chevron-up": "arrow-up-s-line",
    check: "check-line",
    x: "close-line",
    search: "search-line",
    download: "download-line",
    "external-link": "external-link-line",
    mail: "mail-line",
    play: "play-line",
    settings: "settings-3-line",
    user: "user-line",
    "trash-2": "delete-bin-line",
    pencil: "pencil-line",
    copy: "file-copy-line",
    menu: "menu-line",
    ellipsis: "more-line",
    heart: "heart-line",
    star: "star-line",
    "share-2": "share-line",
    house: "home-line",
  },
};

/** Best-effort icon name in the chosen library for a lucide-style name. */
export function iconName(ds: DesignSystem, name: string): string {
  const prefix = iconPrefix(ds);
  return `${prefix}:${ICON_NAMES[prefix]?.[name as (typeof KIT_ICON_NAMES)[number]] ?? name}`;
}

/** HTML of the style guide page (colors, type, components), rendered with render_html. */
export function styleGuideHtml(ds: DesignSystem, projectName: string): string {
  const style = STYLE_PRESETS.find((s) => s.id === ds.style)!;
  const colors = colorsFor(ds);
  const radii = radiusScale(ds);
  const icon = (n: string, cls = "size-4") => `<iconify-icon icon="${iconName(ds, n)}" class="${cls}"></iconify-icon>`;
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const swatch = (t: string) => `
      <div class="flex flex-col gap-2" data-name="${t}">
        <div class="h-16 rounded-lg ring-1 ring-foreground/10" style="background:${colors[t as keyof ThemeColors]}" data-fill="$${t}"></div>
        <div class="flex flex-col"><span class="text-sm font-medium">${t}</span><span class="text-xs text-muted-foreground font-mono">bg-${t}</span><span class="text-xs text-muted-foreground font-mono">${colors[t as keyof ThemeColors]}</span></div>
      </div>`;
  const groups: [string, string[]][] = [
    ["Surfaces", ["background", "foreground", "card", "card-foreground", "popover", "muted", "muted-foreground"]],
    [
      "Brand & actions",
      [
        "primary",
        "primary-foreground",
        "secondary",
        "secondary-foreground",
        "accent",
        "accent-foreground",
        "destructive",
      ],
    ],
    ["Lines & charts", ["border", "input", "ring", "chart-1", "chart-2", "chart-3", "chart-4", "chart-5"]],
  ];
  // One row per size (the style a designer reaches for first); every weight exists as a text style.
  const all = textStyles(ds);
  const shown = [
    "text-6xl/font-bold tracking-tight",
    "text-5xl/font-bold tracking-tight",
    "text-4xl/font-bold tracking-tight",
    "text-3xl/font-semibold tracking-tight",
    "text-2xl/font-semibold tracking-tight",
    "text-xl/font-semibold",
    "text-lg/font-normal",
    "text-base/font-normal",
    "text-sm/font-medium",
    "text-sm/font-normal",
    "text-xs/font-normal",
    "font-mono/text-sm",
  ];
  const type = shown
    .map((n) => all.find((t) => t.name === n)!)
    .map(
      (t) => `
      <div class="flex items-baseline gap-8 border-b border-border pb-4" data-name="${t.name}">
        <span class="w-72 shrink-0 text-xs text-muted-foreground font-mono">${t.description}</span>
        <span data-text-style="${t.name}" style="font-family:'${t.fontFamily}';font-size:${t.fontSize}px;line-height:${t.lineHeight}px;font-weight:${t.fontWeight};letter-spacing:${t.letterSpacing ?? 0}px;${t.textCase === "upper" ? "text-transform:uppercase;" : ""}">${t.name.startsWith("font-mono") ? "const theme = useTheme()" : t.fontSize >= 20 ? "Design systems that scale" : "The quick brown fox jumps over the lazy dog."}</span>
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
    <p class="text-sm text-muted-foreground">${all.length} text styles named like their classes: text-&lt;size&gt;/font-&lt;weight&gt; (normal, medium, semibold, bold), tracking-tight variants from text-2xl up, font-mono/text-xs|sm.</p>
    <div class="flex flex-col gap-4">${type}</div>
  </section>

  <section class="flex flex-col gap-6" data-name="Spacing">
    <h2 class="text-2xl font-semibold">Spacing</h2>
    <div class="flex flex-col gap-2">${["0.5", "1", "1.5", "2", "3", "4", "5", "6", "8", "10", "12", "16", "20", "24"]
      .map(
        (k) => `
      <div class="flex items-center gap-4" data-name="${spacingVariable(k)}">
        <span class="w-56 shrink-0 text-xs text-muted-foreground font-mono">${spacingVariable(k)} · p-${k} · ${TAILWIND_SPACING[k]}px</span>
        <div class="h-4 rounded-sm bg-primary" style="width:${TAILWIND_SPACING[k]}px"></div>
      </div>`,
      )
      .join("")}</div>
  </section>

  <section class="flex flex-col gap-6" data-name="Radius">
    <h2 class="text-2xl font-semibold">Radius</h2>
    <div class="flex flex-wrap gap-6">${["sm", "md", "lg", "xl", "2xl", "3xl", "4xl"]
      .map(
        (k) => `
      <div class="flex flex-col gap-2" data-name="rounded/${k}">
        <div class="size-20 bg-muted ring-1 ring-foreground/10 rounded-${k}"></div>
        <span class="text-xs text-muted-foreground font-mono">rounded-${k} · ${radii[k]}px</span>
      </div>`,
      )
      .join("")}</div>
  </section>

  <section class="flex flex-col gap-6" data-name="Shadows">
    <h2 class="text-2xl font-semibold">Shadows</h2>
    <div class="flex flex-wrap gap-8">${["2xs", "xs", "sm", "md", "lg", "xl", "2xl"]
      .map(
        (k) => `
      <div class="flex size-28 items-end rounded-lg bg-card p-3 shadow-${k}" data-name="shadow/${k}">
        <span class="text-xs text-muted-foreground font-mono">shadow-${k}</span>
      </div>`,
      )
      .join("")}</div>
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
    else if (Array.isArray(out.padding))
      out.padding = out.padding.map((v) => (typeof v === "number" ? snapSpacing(v) : v));
    return out;
  };
  if (!input || typeof input !== "object") return input;
  const i = input as Record<string, unknown>;
  if (tool === "render" && Array.isArray(i.nodes))
    return {
      ...i,
      nodes: i.nodes.map((n) => (n && typeof n === "object" ? snapProps(n as Record<string, unknown>) : n)),
    };
  if (tool === "update" && Array.isArray(i.changes)) {
    return {
      ...i,
      changes: i.changes.map((c) =>
        c && typeof c === "object" && (c as { set?: unknown }).set
          ? { ...c, set: snapProps((c as { set: Record<string, unknown> }).set) }
          : c,
      ),
    };
  }
  return input;
}

/** The project's components that still exist in the file (the user may delete them). */
export async function liveComponents(
  state: DesignSystemState,
  callTool: (name: "nodes_exist", input: unknown) => Promise<unknown>,
) {
  if (!state.components?.length) return [];
  try {
    const { existing } = (await callTool("nodes_exist", { ids: state.components.map((c) => c.id) })) as {
      existing: string[];
    };
    const alive = new Set(existing);
    return state.components.filter((c) => alive.has(c.id));
  } catch {
    return [];
  }
}
