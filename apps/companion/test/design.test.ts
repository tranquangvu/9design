import { afterAll, describe, expect, it } from "vitest";
import {
  ApplyDesignSystemInput,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  STYLE_PRESETS,
  contrast,
  contrastIssues,
  hexToOklch,
  parseDesignSystem,
  radiusPx,
  snapSpacing,
  resolveColors,
  TAILWIND_SPACING,
  type DesignSystem,
} from "@9design/shared";
import { componentsHtml, instanceResolver } from "../src/design/components";
import { DEFAULT_ICONS } from "../src/design/icons";
import { KIT_REFERENCE } from "../src/design/kit";
import {
  applyPayload,
  designCss,
  designSystemPrompt,
  htmlDesign,
  ICON_NAMES,
  iconName,
  KIT_ICON_NAMES,
  loadDesignSystem,
  radiusScale,
  saveDesignSystem,
  styleGuideHtml,
} from "../src/design/system";
import { browserPool, findBrowser } from "../src/html/browser";
import { convert } from "../src/html/convert";
import type { RawEl } from "../src/html/extract";
import { htmlToDsl } from "../src/html";
import { dslToHtml } from "../src/html/from-dsl";
import { tailwindCss } from "../src/html/tailwind";

const ds = (over: Partial<DesignSystem> = {}): DesignSystem => ({ ...DEFAULT_DESIGN_SYSTEM, ...over });

describe("design system: choices and tokens", () => {
  it("combines a base color with an accent theme (shadcn values as hex)", () => {
    const neutral = resolveColors(ds());
    expect(neutral.light.primary).toBe("#171717");
    expect(neutral.dark.border).toBe("#FFFFFF1A");
    const blue = resolveColors(ds({ accent: "blue" }));
    expect(blue.light.primary).toBe("#1447E6");
    expect(blue.light.background).toBe(neutral.light.background);
  });

  it("generates accent tokens from a custom brand color, readable in both appearances", () => {
    const yellow = resolveColors(ds({ brandColor: "#FACC15" }));
    expect(yellow.light.primary).toBe("#FACC15");
    expect(contrast(yellow.light.primary, yellow.light["primary-foreground"])).toBeGreaterThan(4.5); // dark text on yellow
    const navy = resolveColors(ds({ brandColor: "#111827" }));
    expect(navy.light["primary-foreground"]).toMatch(/^#F/); // light text on navy
    expect(contrast(navy.dark.primary, navy.dark.background)).toBeGreaterThanOrEqual(3); // lifted out of the dark background
    const charts = [1, 2, 3, 4, 5].map((i) => hexToOklch(navy.light[`chart-${i}` as "chart-1"])!.l);
    expect(charts).toEqual([...charts].sort((a, b) => b - a));
    // A brand color wins over an accent; overrides win over both.
    const mixed = resolveColors(
      ds({ accent: "blue", brandColor: "#10B981", overrides: { light: { primary: "#000000" } } }),
    );
    expect(mixed.light.primary).toBe("#000000");
    expect(mixed.dark.primary).toBe("#10B981");
    expect(
      contrastIssues(resolveColors(ds({ overrides: { light: { "primary-foreground": "#222222" } } })).light),
    ).toEqual([expect.stringMatching(/^primary-foreground on primary/)]);
  });

  it("snaps spacing to the Tailwind scale", () => {
    expect([0, 1, 3, 5, 13, 18, 22, 30, 45, 70, 90, 500, -9].map(snapSpacing)).toEqual([
      0, 1, 2, 4, 12, 16, 20, 28, 44, 64, 96, 500, -8,
    ]);
    const payload = applyPayload(ds());
    expect(payload.numbers.find((n) => n.name === "spacing/4")).toMatchObject({ name: "spacing/4", value: 16 });
    // Figma refuses "." in variable names: fractional steps use "_", their code syntax keeps the class.
    expect(payload.numbers.find((n) => n.name === "spacing/0_5")).toMatchObject({
      value: 2,
      codeSyntax: "--spacing(0.5)",
      description: expect.stringContaining("p-0.5"),
    });
    expect(payload.numbers.every((n) => !n.name.includes("."))).toBe(true);
  });

  it("names every token like its Tailwind class, with the CSS variable as Dev Mode code syntax", () => {
    const p = applyPayload(ds({ headingFont: "Playfair Display" }));
    const num = (name: string) => p.numbers.find((n) => n.name === name);
    expect(num("spacing/4")).toEqual({
      name: "spacing/4",
      value: 16,
      codeSyntax: "--spacing(4)",
      description: "p-4 · m-4 · gap-4 · 16px",
    });
    expect(num("rounded/md")).toMatchObject({
      value: 8,
      codeSyntax: "var(--radius-md)",
      description: "rounded-md · 8px",
    });
    expect(num("text/sm")).toMatchObject({ value: 14, codeSyntax: "var(--text-sm)" });
    expect(num("font-weight/semibold")).toMatchObject({ value: 600, description: "font-semibold · 600" });
    expect(p.strings.find((s) => s.name === "font/heading")).toMatchObject({
      value: "Playfair Display",
      codeSyntax: "var(--font-heading)",
    });
    expect(p.colors.find((c) => c.name === "muted-foreground")).toMatchObject({
      codeSyntax: "var(--muted-foreground)",
      description: expect.stringContaining("text-muted-foreground"),
    });
    const h1 = p.textStyles.find((t) => t.name === "text-4xl/font-bold tracking-tight")!;
    expect(h1).toMatchObject({
      fontFamily: "Playfair Display",
      fontSize: 36,
      lineHeight: 40,
      fontWeight: 700,
      letterSpacing: -0.9,
    });
    expect(h1.bind).toEqual({ fontSize: "text/4xl", fontWeight: "font-weight/bold", fontFamily: "font/heading" });
    expect(p.textStyles.find((t) => t.name === "text-sm/font-medium")).toMatchObject({
      fontFamily: "Inter",
      fontSize: 14,
      lineHeight: 20,
      fontWeight: 500,
    });
    expect(p.effectStyles.find((e) => e.name === "shadow/md")!.shadows).toHaveLength(2);
    expect(p.renames.variables).toContainEqual({ from: "radius/md", to: "rounded/md" });
    expect(p.renames.textStyles).toContainEqual({ from: "Heading/H1", to: "text-4xl/font-bold tracking-tight" });
  });

  it("offers a curated, unique set of Google Fonts with Vietnamese support flagged", () => {
    const families = FONTS.map((f) => f.family);
    expect(new Set(families).size).toBe(families.length);
    expect(FONTS.length).toBeGreaterThanOrEqual(80);
    for (const kind of ["sans", "serif", "display", "mono"] as const)
      expect(FONTS.some((f) => f.kind === kind)).toBe(true);
    expect(FONTS.find((f) => f.family === "Be Vietnam Pro")).toMatchObject({ kind: "sans", vietnamese: true });
    expect(FONTS.find((f) => f.family === "Bebas Neue")).toMatchObject({ kind: "display", weights: [400, 400] });
    expect(parseDesignSystem(ds({ font: "Be Vietnam Pro", headingFont: "Fraunces" }))).toMatchObject({
      font: "Be Vietnam Pro",
    });
    // A display font for headings only, mono stacks for code.
    expect(designCss(ds({ headingFont: "Unbounded" }))).toContain('--font-heading: "Unbounded", ui-sans-serif');
  });

  it("validates untrusted settings", () => {
    expect(parseDesignSystem(ds({ style: "maia", accent: "violet", headingFont: "Playfair Display" }))).toMatchObject({
      style: "maia",
    });
    expect(parseDesignSystem({ ...ds(), style: "nope" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), font: "Comic Sans MS" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), radius: 99 })).toBeNull();
    expect(parseDesignSystem({ ...ds(), brandColor: "red" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), overrides: { light: { primary: "javascript:" } } })).toBeNull();
    expect(parseDesignSystem({ ...ds(), overrides: { light: { nope: "#000000" } } })).toBeNull();
    expect(parseDesignSystem({ ...ds(), accent: "blue", brandColor: "#10b981" })).toMatchObject({
      accent: null,
      brandColor: "#10B981",
    });
  });

  it("derives the radius scale from the base radius, as shadcn does (multiples of --radius)", () => {
    expect(radiusScale(ds())).toMatchObject({ sm: 6, md: 8, lg: 10, xl: 14, "4xl": 26 });
    expect(radiusScale(ds({ radius: 0.5 }))).toMatchObject({ sm: 4.8, md: 6.4, lg: 8, xl: 11.2, "2xl": 14.4 });
    // No radius is square everywhere.
    expect(radiusScale(ds({ radius: 0 }))).toMatchObject({ sm: 0, lg: 0, "4xl": 0 });
    expect(designCss(ds())).toContain("--radius-sm: calc(var(--radius) * 0.6);");
    expect(designCss(ds())).toContain("--radius-lg: var(--radius);");
    expect(radiusPx("4xl", 0.625, 36)).toBe(18);
  });

  it("builds the plugin payload with the chosen appearance as the default mode", () => {
    const light = applyPayload(ds());
    expect(ApplyDesignSystemInput.safeParse(light).success).toBe(true);
    expect(light.modes).toEqual(["Light", "Dark"]);
    expect(light.colors).toHaveLength(31);
    expect(light.colors.find((c) => c.name === "primary")!.values).toEqual(["#171717", "#E5E5E5"]);
    expect(light.textStyles.map((t) => t.name)).toContain("text-4xl/font-bold tracking-tight");
    expect(applyPayload(ds({ mode: "dark" })).modes).toEqual(["Dark", "Light"]);

    // Layout grid styles: a column grid per viewport 9design draws at, plus the baseline grid.
    expect(light.gridStyles.map((g) => g.name)).toEqual([
      "grid/desktop",
      "grid/tablet",
      "grid/mobile",
      "grid/baseline",
    ]);
    expect(light.gridStyles[0]!.grids).toEqual([{ pattern: "columns", count: 12, gutter: 24, margin: 80 }]);
    expect(light.gridStyles.at(-1)!.grids).toEqual([{ pattern: "grid", size: 8 }]);
    // Margins and gutters stay on the Tailwind spacing scale, like every other measure in the system.
    const steps = Object.values(TAILWIND_SPACING);
    for (const g of light.gridStyles)
      for (const grid of g.grids)
        if (grid.pattern !== "grid") expect(steps).toEqual(expect.arrayContaining([grid.gutter, grid.margin]));
    // The model is told the names, so screens carry the grid their width belongs to.
    expect(designSystemPrompt(ds())).toContain('data-grid-style="grid/desktop"');
  });

  it("describes the system to the model with icons from the chosen library", () => {
    const prompt = designSystemPrompt(ds({ style: "sera", icons: "remix", accent: "orange" }));
    expect(prompt).toContain("Style (web pages): Sera");
    expect(prompt).toContain("ds-btn");
    expect(prompt).toContain("ri:arrow-down-s-line");
    expect(prompt).not.toContain("ICON(");
    expect(iconName(ds({ icons: "phosphor" }), "chevron-down")).toBe("ph:caret-down");
    expect(iconName(ds({ icons: "tabler" }), "circle-alert")).toBe("tabler:alert-circle");
  });

  it("names every icon the kit draws in every icon library", () => {
    // Every name the kit, the components, the style guide and the default icon components use.
    const used = new Set<string>(DEFAULT_ICONS);
    for (const [, name] of KIT_REFERENCE.matchAll(/ICON\(([a-z0-9-]+)\)/g)) used.add(name!);
    const drawn = [STYLE_PRESETS.map((s) => componentsHtml(ds(), s.id)).join(""), styleGuideHtml(ds(), "Kit")];
    for (const [, name] of drawn.join("").matchAll(/lucide:([a-z0-9-]+)/g)) used.add(name!);
    for (const name of used) expect(KIT_ICON_NAMES, name).toContain(name);
    // A name missing from a library falls through as Lucide's and draws a placeholder there.
    for (const library of Object.values(ICON_NAMES))
      expect(Object.keys(library).sort()).toEqual([...KIT_ICON_NAMES].sort());
  });

  it("compiles the theme and component kit for every style", async () => {
    for (const s of STYLE_PRESETS) {
      const css = await tailwindCss(
        `<button class="ds-btn ds-btn-outline"></button><div class="ds-card bg-primary"></div>
         <aside class="ds-sidebar"><div class="ds-sidebar-group-label"></div><div class="ds-sidebar-footer"></div></aside>
         <div class="ds-accordion"><div class="ds-accordion-item"><div class="ds-accordion-trigger"></div><div class="ds-accordion-content"></div></div></div>
         <div class="ds-slider"><div class="ds-slider-range"></div><span class="ds-slider-thumb"></span><div class="ds-slider-track"></div></div>
         <nav class="ds-breadcrumb"><a class="ds-breadcrumb-item"></a><span class="ds-breadcrumb-current"></span></nav>`,
        [designCss(ds({ style: s.id }))],
      );
      expect(css, s.id).toContain(".ds-btn-outline");
      expect(css, s.id).toContain("--primary: #171717");
      // Every kit class the prompt offers has a rule, and the sidebar is on its own tokens.
      for (const c of [
        ".ds-sidebar",
        ".ds-sidebar-group-label",
        ".ds-sidebar-footer",
        ".ds-accordion-item",
        ".ds-accordion-trigger",
        ".ds-accordion-content",
        ".ds-slider-range",
        ".ds-slider-track",
        ".ds-slider-thumb",
        ".ds-breadcrumb-item",
        ".ds-breadcrumb-current",
      ])
        expect(css, `${s.id} ${c}`).toContain(`${c} {`);
      expect(css.slice(css.indexOf(".ds-sidebar {"), css.indexOf(".ds-sidebar {") + 400), s.id).toContain(
        "var(--sidebar)",
      );
    }
  });

  it("adds native iOS and Material 3 components for the chosen app platforms", async () => {
    const mobile = ds({ platforms: ["ios", "android"], brandColor: "#0A84FF" });
    const css = await tailwindCss(
      `<nav class="ios-tabbar"><a class="ios-tab ios-tab-active">Home</a></nav><button class="ios-btn ios-btn-tinted"></button><nav class="md-navbar"><a class="md-nav-item md-nav-item-active"><span class="md-nav-indicator"></span></a></nav><span class="md-switch md-switch-on"><span class="md-switch-thumb"></span></span>`,
      [designCss(mobile)],
    );
    for (const c of [
      ".ios-tabbar",
      ".ios-tab-active",
      ".ios-btn-tinted",
      ".md-navbar",
      ".md-nav-item-active .md-nav-indicator",
      ".md-switch-on .md-switch-thumb",
    ])
      expect(css).toContain(c);
    expect(css.slice(css.indexOf(".ios-tabbar {"), css.indexOf(".ios-tabbar {") + 700)).toContain(
      "padding-bottom: var(--safe-bottom)",
    );
    const prompt = designSystemPrompt(mobile);
    expect(prompt).toContain('class="ios-navbar"');
    expect(prompt).toContain('class="md-appbar"');
    expect(designSystemPrompt(ds())).not.toContain("ios-navbar");
    // The web style is not the app's: app screens are designed freely, the native kits only a starting point.
    expect(prompt).toContain("Style (web pages): ");
    expect(prompt).toContain("not a rule");
    const free = designSystemPrompt(ds());
    expect(free).toContain("never use the ds-* kit");
    expect(free).toContain('data-shared="App/<Name>"');
    expect(free).not.toContain("not a rule");
    // iOS corners follow the theme radius (10pt list, 14pt button at the default 0.625rem).
    const ios = await tailwindCss(`<div class="ios-list"></div><button class="ios-btn"></button>`, [designCss(mobile)]);
    expect(ios).toMatch(/\.ios-list \{[^}]*border-radius: var\(--radius\)/);
    expect(ios).toMatch(/\.ios-btn \{[^}]*border-radius: calc\(var\(--radius\) \* 1\.4\)/);
    const sheet = componentsHtml(mobile, "vega");
    for (const name of ["iOS Button", "iOS Switch", "iOS List row", "M3 Button", "M3 Chip", "M3 Switch", "M3 FAB"])
      expect(sheet).toContain(`data-component="${name}"`);
    expect(componentsHtml(ds(), "vega")).not.toContain("iOS Button");
    expect(parseDesignSystem({ ...mobile, platforms: ["ios", "windows"] })?.platforms).toEqual(["ios"]);

    const prop = (opts: string[]) => ({ type: "VARIANT", options: opts });
    const resolve = instanceResolver([
      {
        name: "iOS Button",
        id: "1:1",
        properties: { Style: prop(["Filled", "Tinted", "Gray", "Plain"]), "Label#1:0": { type: "TEXT" } },
      },
      { name: "M3 Chip", id: "2:1", properties: { Selected: prop(["False", "True"]), "Label#2:0": { type: "TEXT" } } },
      { name: "M3 Switch", id: "3:1", properties: { Selected: prop(["False", "True"]) } },
    ] as any);
    expect(resolve({ classes: ["ios-btn", "ios-btn-tinted"], text: "Next" } as any)).toMatchObject({
      componentId: "1:1",
      properties: { Style: "Tinted", "Label#1:0": "Next" },
    });
    expect(resolve({ classes: ["md-chip", "md-chip-selected"], text: "Open now" } as any)).toMatchObject({
      componentId: "2:1",
      properties: { Selected: "True", "Label#2:0": "Open now" },
    });
    expect(resolve({ classes: ["md-switch"], text: "" } as any)).toMatchObject({
      componentId: "3:1",
      properties: { Selected: "False" },
    });
    expect(resolve({ classes: ["ios-switch"], text: "" } as any)).toBeNull(); // no iOS Switch in the file
  });

  it("turns buttons with icons, and plain buttons in the kit's colors, into Button instances", () => {
    const prop = (opts: string[]) => ({ type: "VARIANT", options: opts });
    const button = {
      name: "Button",
      id: "5:1",
      properties: {
        Variant: prop(["Default", "Secondary", "Outline", "Ghost", "Destructive", "Link"]),
        Size: prop(["Sm", "Default", "Lg", "Icon"]),
        State: prop(["Default", "Hover", "Pressed", "Focus", "Disabled"]),
        "Label#5:0": { type: "TEXT" },
        "Leading#5:1": { type: "INSTANCE_SWAP" },
        "Leading icon#5:2": { type: "BOOLEAN" },
        "Trailing#5:3": { type: "INSTANCE_SWAP" },
        "Trailing icon#5:4": { type: "BOOLEAN" },
        "Icon#5:5": { type: "INSTANCE_SWAP" },
      },
    };
    const resolve = instanceResolver([button] as any);
    // Label + trailing icon: the icon goes into the Trailing slot (resolved to a component later).
    expect(
      resolve({
        classes: ["ds-btn", "ds-btn-outline"],
        text: null,
        icons: { text: "Next", trailing: "lucide:arrow-right" },
      }),
    ).toMatchObject({
      componentId: "5:1",
      properties: {
        Variant: "Outline",
        Size: "Default",
        State: "Default",
        "Label#5:0": "Next",
        "Trailing#5:3": "icon:lucide:arrow-right",
        "Trailing icon#5:4": true,
      },
    });
    // Icon only.
    expect(
      resolve({
        classes: ["ds-btn", "ds-btn-ghost", "ds-btn-icon"],
        text: null,
        icons: { text: "", only: "lucide:x" },
      }),
    ).toMatchObject({
      componentId: "5:1",
      properties: { Variant: "Ghost", Size: "Icon", State: "Default", "Icon#5:5": "icon:lucide:x" },
    });
    // A <button> drawn with plain classes in the primary color is the Button; a custom color stays drawn.
    expect(
      resolve({ classes: ["bg-primary", "px-4"], text: "Book", look: { tag: "button", fill: "$primary", height: 36 } }),
    ).toMatchObject({ properties: { Variant: "Default", Size: "Default", "Label#5:0": "Book" } });
    expect(
      resolve({ classes: [], text: "Cancel", look: { tag: "button", stroke: "$border", height: 32 } }),
    ).toMatchObject({ properties: { Variant: "Outline", Size: "Sm" } });
    expect(
      resolve({ classes: ["bg-[#1F4D3A]"], text: "Book", look: { tag: "button", fill: "#1F4D3A", height: 36 } }),
    ).toBeNull();
    expect(resolve({ classes: [], text: "Read more", look: { tag: "a", height: 20 } })).toBeNull();
    // On app screens a button is the app's own design, never guessed into the web kit's Button.
    expect(
      instanceResolver([button] as any, { app: true })({
        classes: ["bg-primary", "px-4"],
        text: "Book",
        look: { tag: "button", fill: "$primary", height: 36 },
      } as any),
    ).toBeNull();
    // A Button made before icon slots existed keeps icon buttons drawn.
    const old = instanceResolver([
      {
        ...button,
        properties: {
          Variant: button.properties.Variant,
          Size: prop(["Sm", "Default", "Lg"]),
          "Label#5:0": { type: "TEXT" },
        },
      },
    ] as any);
    expect(old({ classes: ["ds-btn"], text: null, icons: { text: "New", leading: "lucide:plus" } })).toBeNull();
    expect(old({ classes: ["ds-btn"], text: "Save" })).toMatchObject({ properties: { "Label#5:0": "Save" } });
  });

  it("maps nav and menu items, alerts, toasts and skeletons onto their components", () => {
    const prop = (opts: string[]) => ({ type: "VARIANT", options: opts });
    const resolve = instanceResolver([
      {
        name: "Nav item",
        id: "6:1",
        properties: {
          State: prop(["Default", "Hover", "Active"]),
          "Label#6:0": { type: "TEXT" },
          "Icon#6:2": { type: "INSTANCE_SWAP" },
          "Show icon#6:3": { type: "BOOLEAN" },
        },
      },
      {
        name: "Menu item",
        id: "7:1",
        properties: {
          State: prop(["Default", "Hover", "Disabled"]),
          "Label#7:0": { type: "TEXT" },
          "Icon#7:2": { type: "INSTANCE_SWAP" },
          "Show icon#7:3": { type: "BOOLEAN" },
        },
      },
      {
        name: "Alert",
        id: "8:1",
        properties: {
          Variant: prop(["Default", "Destructive"]),
          "Title#8:0": { type: "TEXT" },
          "Description#8:2": { type: "TEXT" },
        },
      },
      {
        name: "Toast",
        id: "9:1",
        properties: {
          Variant: prop(["Default", "Success", "Destructive"]),
          "Title#9:0": { type: "TEXT" },
          "Description#9:2": { type: "TEXT" },
        },
      },
      { name: "Skeleton", id: "10:1", properties: { Shape: prop(["Line", "Circle", "Block"]) } },
    ] as any);
    expect(
      resolve({
        classes: ["ds-nav-item", "ds-nav-item-active"],
        text: null,
        icons: { text: "Inbox", leading: "lucide:inbox" },
      }),
    ).toMatchObject({
      componentId: "6:1",
      properties: { State: "Active", "Label#6:0": "Inbox", "Show icon#6:3": true, "Icon#6:2": "icon:lucide:inbox" },
    });
    expect(resolve({ classes: ["ds-menu-item"], text: "Profile" })).toMatchObject({
      componentId: "7:1",
      properties: { State: "Default", "Label#7:0": "Profile", "Show icon#7:3": false },
    });
    expect(
      resolve({
        classes: ["ds-alert", "ds-alert-destructive"],
        text: null,
        texts: ["Payment failed", "Update your card."],
      }),
    ).toMatchObject({
      componentId: "8:1",
      properties: { Variant: "Destructive", "Title#8:0": "Payment failed", "Description#8:2": "Update your card." },
    });
    expect(
      resolve({ classes: ["ds-toast", "ds-toast-success"], text: null, texts: ["Saved", "Your changes are live."] }),
    ).toMatchObject({ properties: { Variant: "Success" } });
    expect(resolve({ classes: ["ds-alert"], text: null, texts: ["Only a title"] })).toBeNull();
    expect(
      resolve({ classes: ["ds-skeleton", "rounded-full", "size-10"], text: "", look: { tag: "div", height: 40 } }),
    ).toMatchObject({ componentId: "10:1", properties: { Shape: "Circle" }, fixedHeight: true });
    expect(resolve({ classes: ["ds-skeleton", "h-4"], text: "", look: { tag: "div", height: 16 } })).toMatchObject({
      properties: { Shape: "Line" },
    });
  });

  it("adds the remaining fields and navigation rows as components and maps them back", () => {
    const prop = (opts: string[]) => ({ type: "VARIANT", options: opts });
    const sheet = componentsHtml(ds(), "vega");
    for (const name of ["Textarea", "Select", "Slider", "Breadcrumb item", "Accordion row"])
      expect(sheet).toContain(`data-component="${name}"`);
    expect(sheet).toContain('data-variant="State=Expanded"');

    const resolve = instanceResolver([
      {
        name: "Textarea",
        id: "11:1",
        properties: { State: prop(["Placeholder", "Filled"]), "Text#11:0": { type: "TEXT" } },
      },
      {
        name: "Select",
        id: "12:1",
        properties: { State: prop(["Placeholder", "Filled"]), "Label#12:0": { type: "TEXT" } },
      },
      {
        name: "Breadcrumb item",
        id: "13:1",
        properties: { State: prop(["Link", "Current"]), "Label#13:0": { type: "TEXT" } },
      },
      {
        name: "Accordion row",
        id: "14:1",
        properties: {
          State: prop(["Collapsed", "Expanded"]),
          "Label#14:0": { type: "TEXT" },
          "Answer#14:2": { type: "TEXT" },
        },
      },
    ] as any);
    // A textarea keeps the height the design gave it; the component's own min height would shrink it.
    const field = (over: Record<string, unknown>) => ({ text: "", placeholder: false, color: "", ...over });
    expect(
      resolve({
        classes: ["ds-textarea"],
        text: null,
        field: field({ type: "textarea", text: "Tell us more" }),
      } as any),
    ).toMatchObject({
      componentId: "11:1",
      properties: { State: "Filled", "Text#11:0": "Tell us more" },
      fixedHeight: true,
    });
    // The kit draws a select as a div with the chosen option and a chevron; a real <select> works too.
    expect(
      resolve({
        classes: ["ds-input", "ds-select"],
        text: null,
        icons: { text: "Monthly", trailing: "lucide:chevron-down" },
      } as any),
    ).toMatchObject({ componentId: "12:1", properties: { State: "Filled", "Label#12:0": "Monthly" } });
    expect(
      resolve({
        classes: ["ds-input", "ds-select"],
        text: null,
        field: field({ type: "select", text: "Pick one", placeholder: true }),
      } as any),
    ).toMatchObject({ properties: { State: "Placeholder", "Label#12:0": "Pick one" } });
    expect(resolve({ classes: ["ds-breadcrumb-current"], text: "Quill" } as any)).toMatchObject({
      componentId: "13:1",
      properties: { State: "Current", "Label#13:0": "Quill" },
    });
    expect(resolve({ classes: ["ds-breadcrumb-item"], text: "Projects" } as any)).toMatchObject({
      properties: { State: "Link" },
    });
    expect(
      resolve({ classes: ["ds-accordion-item"], text: null, texts: ["Can I cancel?", "Any time."] } as any),
    ).toMatchObject({
      componentId: "14:1",
      properties: { State: "Expanded", "Label#14:0": "Can I cancel?", "Answer#14:2": "Any time." },
    });
    expect(resolve({ classes: ["ds-accordion-item"], text: null, texts: ["Can I cancel?"] } as any)).toMatchObject({
      properties: { State: "Collapsed", "Label#14:0": "Can I cancel?" },
    });
    // A row holding more than a question and an answer stays drawn, and so does a slider (like Progress).
    expect(resolve({ classes: ["ds-accordion-item"], text: null, texts: ["Q", "a", "b"] } as any)).toBeNull();
    expect(resolve({ classes: ["ds-slider"], text: "" } as any)).toBeNull();
  });

  it("makes icons instances of icon components with a design system, and reports kit blocks left drawn", () => {
    const S = (over: Record<string, string>) => ({
      display: "block",
      "background-color": "rgba(0, 0, 0, 0)",
      "background-image": "none",
      "box-shadow": "none",
      opacity: "1",
      ...over,
    });
    const icon: RawEl = {
      t: "el",
      tag: "iconify-icon",
      x: 10,
      y: 10,
      w: 24,
      h: 24,
      s: S({ color: "rgb(23, 23, 23)" }),
      a: {},
      kids: [],
      autoW: false,
      autoH: false,
      icon: "lucide:zap",
    } as any;
    const card: RawEl = {
      t: "el",
      tag: "div",
      x: 0,
      y: 0,
      w: 200,
      h: 60,
      s: S({ "background-color": "rgb(255, 255, 255)" }),
      a: { class: "ds-card" },
      kids: [icon],
      autoW: false,
      autoH: false,
    };
    const body: RawEl = {
      t: "el",
      tag: "body",
      x: 0,
      y: 0,
      w: 200,
      h: 60,
      s: S({}),
      a: {},
      kids: [card],
      autoW: false,
      autoH: false,
    };
    const { nodes, warnings } = convert(body, {
      width: 200,
      tokens: { foreground: "#171717", card: "#FFFFFF" },
      instance: () => null,
      iconInstances: { prefix: "icon:", size: 16 },
    });
    expect(nodes.find((n: any) => n.componentId === "icon:lucide:zap")).toMatchObject({
      type: "instance",
      scale: 1.5,
      color: "$foreground",
    });
    expect(warnings.join(" ")).toContain("ds-card ×1");
    // Inside a shared block the card is part of that component: no warning.
    const shared = convert(
      { ...body, kids: [{ ...card, a: { class: "ds-card", "data-shared": "Feature" } }] },
      { width: 200, instance: () => null },
    );
    expect(shared.warnings.join(" ")).not.toContain("ds-card");
    expect(shared.shared).toEqual([{ id: expect.any(String), name: "Feature" }]);
  });

  it("writes icon instances and button icon slots back as iconify markup", () => {
    const [html] = dslToHtml(
      [
        { id: "1:1", parent: null, type: "frame", layout: "horizontal", width: "hug", height: "hug" },
        { id: "1:2", parent: "1:1", type: "instance", componentId: "40:1", width: 24, height: 24 },
        {
          id: "1:3",
          parent: "1:1",
          type: "instance",
          componentId: "5:1",
          properties: {
            Variant: "Outline",
            Size: "Default",
            "Label#5:0": "Next",
            "Trailing icon#5:4": true,
            "Trailing#5:3": "40:2",
          },
        },
      ] as any,
      { components: [{ id: "5:1", name: "Button" }], icons: { "40:1": "lucide:zap", "40:2": "lucide:arrow-right" } },
    );
    expect(html!.html).toContain('<iconify-icon class="size-6" data-figma-id="1:2" icon="lucide:zap"></iconify-icon>');
    expect(html!.html).toContain('Next<iconify-icon icon="lucide:arrow-right"></iconify-icon></button>');
  });

  it("gives the Button sheet icon slots and icon-only variants when icon components exist", () => {
    const sheet = componentsHtml(ds(), "vega", { leading: "7:1", trailing: "7:2", only: "7:3" });
    expect(sheet).toContain(
      '<figma-instance component="7:1" class="size-4 shrink-0" data-name="Leading icon" data-swap="Leading" data-toggle="Leading icon" data-hidden>',
    );
    expect(sheet).toContain('data-variant="Variant=Ghost, Size=Icon, State=Default"');
    expect(componentsHtml(ds(), "vega")).not.toContain("data-swap");
  });

  it("stores the design system per project", async () => {
    expect(await loadDesignSystem("proj-ds-store")).toBeNull();
    await saveDesignSystem("proj-ds-store", { system: ds({ style: "nova" }), appliedAt: "2026-01-01T00:00:00.000Z" });
    expect(await loadDesignSystem("proj-ds-store")).toEqual({
      system: ds({ style: "nova" }),
      appliedAt: "2026-01-01T00:00:00.000Z",
    });
  });
});

describe("design system: binding converted layers to tokens", () => {
  const S = (over: Record<string, string>) => ({
    display: "block",
    "background-color": "rgba(0, 0, 0, 0)",
    "background-image": "none",
    "box-shadow": "none",
    opacity: "1",
    "line-height": "20px",
    ...over,
  });
  const el = (s: Record<string, string>, a: Record<string, string>, kids: RawEl["kids"] = [], y = 0): RawEl => ({
    t: "el",
    tag: "div",
    x: 0,
    y,
    w: 200,
    h: 40,
    s,
    a,
    kids,
    autoW: false,
    autoH: false,
  });
  const text = (color: string): RawEl["kids"][number] => ({
    t: "text",
    x: 10,
    y: 10,
    w: 60,
    h: 20,
    lines: 1,
    runs: [{ text: "Save", s: { color, "font-family": "Inter", "font-size": "14px", "font-weight": "500" } }],
  });

  it("prefers the class's token, then the usual token for that use, and matches text styles", () => {
    const tokens = {
      background: "#FFFFFF",
      card: "#FFFFFF",
      primary: "#171717",
      "primary-foreground": "#FAFAFA",
      foreground: "#0A0A0A",
      border: "#E5E5E5",
      input: "#E5E5E5",
    };
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(
        S({
          "background-color": "rgb(255, 255, 255)",
          "border-top-width": "1px",
          "border-top-style": "solid",
          "border-top-color": "rgb(229, 229, 229)",
        }),
        { class: "ds-card", "data-name": "Card" },
        [],
        0,
      ),
      el(
        S({ "background-color": "rgb(23, 23, 23)" }),
        { class: "ds-btn", "data-name": "Btn" },
        [text("rgb(250, 250, 250)")],
        50,
      ),
    ]);
    body.h = 100;
    const { nodes } = convert(body, {
      width: 200,
      tokens,
      classTokens: { "ds-card": "card", "ds-btn": "primary" },
      textStyles: [{ name: "Label", fontFamily: "Inter", fontWeight: 500, fontSize: 14, lineHeight: 20 }],
    });
    expect(nodes[0]).toMatchObject({ fill: "$background" });
    expect(nodes.find((n) => n.name === "Card")).toMatchObject({ fill: "$card", stroke: { color: "$border" } });
    expect(nodes.find((n) => n.name === "Btn")).toMatchObject({ fill: "$primary" });
    expect(nodes.find((n) => n.type === "text")).toMatchObject({ color: "$primary-foreground", textStyle: "Label" });
  });

  it("warns about solid colors that bind to no token, but not about black, white or imagery", () => {
    const tokens = { background: "#FFFFFF", foreground: "#0A0A0A", primary: "#171717" };
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({ "background-color": "rgb(37, 99, 235)" }), { "data-name": "Blue" }, [text("rgb(0, 0, 0)")], 0),
      el(S({ "background-color": "rgb(23, 23, 23)" }), { "data-name": "Primary" }, [], 50),
    ]);
    body.h = 100;
    const { warnings } = convert(body, { width: 200, tokens });
    expect(warnings.filter((w) => w.startsWith("Colors outside the design system"))).toEqual([
      expect.stringContaining("#2563EB"),
    ]);
    expect(warnings.join(" ")).not.toContain("#000000");
    // No design system: nothing to bind to, nothing to warn about.
    expect(convert(body, { width: 200 }).warnings.join(" ")).not.toContain("outside the design system");
  });

  it("binds popover, sidebar and tooltip surfaces by their kit class, not to background", () => {
    // In light mode background, card, popover and sidebar can all be white: only the class tells them apart.
    const tokens = {
      background: "#FFFFFF",
      card: "#FFFFFF",
      popover: "#FFFFFF",
      sidebar: "#FFFFFF",
      foreground: "#0A0A0A",
    };
    const white = { "background-color": "rgb(255, 255, 255)" };
    const body = el(S(white), {}, [
      el(S(white), { class: "ds-menu", "data-name": "Menu" }, [], 0),
      el(S(white), { class: "ds-sidebar", "data-name": "Sidebar" }, [], 30),
      el(S({ "background-color": "rgb(10, 10, 10)" }), { class: "ds-tooltip", "data-name": "Tip" }, [], 60),
    ]);
    body.h = 100;
    const { nodes } = convert(body, { width: 200, tokens, classTokens: htmlDesign(ds()).classTokens });
    expect(nodes.find((n) => n.name === "Menu")).toMatchObject({ fill: "$popover" });
    expect(nodes.find((n) => n.name === "Sidebar")).toMatchObject({ fill: "$sidebar" });
    expect(nodes.find((n) => n.name === "Tip")).toMatchObject({ fill: "$foreground" });
  });

  it("binds text to the token its text-* class names, even when another token has the same color", () => {
    // In light mode primary and secondary-foreground share #171717; in dark mode they differ.
    const tokens = {
      background: "#FFFFFF",
      foreground: "#0A0A0A",
      primary: "#171717",
      "secondary-foreground": "#171717",
    };
    const run = (c?: string) => ({
      ...text("rgb(23, 23, 23)"),
      runs: [
        {
          text: "Save",
          s: { color: "rgb(23, 23, 23)", "font-family": "Inter", "font-size": "14px", "font-weight": "500" },
          ...(c ? { c } : {}),
        },
      ],
    });
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({}), { "data-name": "Named" }, [run("text-xs text-muted-foreground text-primary")], 0),
      el(S({}), { "data-name": "Guessed" }, [run()], 50),
    ]);
    body.h = 100;
    const { nodes } = convert(body, { width: 200, tokens });
    const color = (parent: string) =>
      (nodes.find((n) => n.type === "text" && n.parent === nodes.find((p) => p.name === parent)?.id) as any)?.color;
    expect(color("Named")).toBe("$primary");
    expect(color("Guessed")).toBe("$secondary-foreground");
  });

  it("keeps opacity modifiers on the token (bg-primary/10 → $primary/10), not as hex", () => {
    const tokens = { background: "#FFFFFF", primary: "#171717", secondary: "#F5F5F5", border: "#FFFFFF1A" };
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({ "background-color": "rgba(23, 23, 23, 0.1)" }), { class: "bg-primary/10", "data-name": "Tint" }, [], 0),
      el(
        S({ "background-color": "rgba(245, 245, 245, 0.5)" }),
        { class: "bg-secondary/50", "data-name": "Half" },
        [],
        20,
      ),
      // A token that itself has alpha matches exactly, without a modifier.
      el(S({ "background-color": "rgba(255, 255, 255, 0.1)" }), { "data-name": "Border" }, [], 40),
      el(S({ "background-color": "rgba(0, 0, 0, 0)" }), { "data-name": "Clear" }, [], 60),
    ]);
    body.h = 100;
    const { nodes } = convert(body, { width: 200, tokens });
    expect(nodes.find((n) => n.name === "Tint")).toMatchObject({ fill: "$primary/10" });
    expect(nodes.find((n) => n.name === "Half")).toMatchObject({ fill: "$secondary/50" });
    expect(nodes.find((n) => n.name === "Border")).toMatchObject({ fill: "$border" });
    expect(String((nodes.find((n) => n.name === "Clear") as any)?.fill ?? "")).not.toMatch(/^\$/);
  });
});

const browser = await findBrowser();

describe.skipIf(!browser)("design system: style guide in headless Chrome", () => {
  afterAll(() => browserPool.close());

  it("draws a style guide bound to the theme variables and text styles", async () => {
    const system = ds({ style: "maia", accent: "violet" });
    const { nodes, warnings } = await htmlToDsl({
      html: styleGuideHtml(system, "Quill"),
      width: 1440,
      design: htmlDesign(system),
    });
    expect(warnings).toEqual([]);
    const fills = new Set(nodes.map((n: any) => n.fill).filter((f) => typeof f === "string" && f.startsWith("$")));
    for (const t of ["$primary", "$card", "$muted", "$chart-1", "$destructive"]) expect(fills).toContain(t);
    const styles = new Set(nodes.map((n: any) => n.textStyle).filter(Boolean));
    for (const t of [
      "text-5xl/font-bold tracking-tight",
      "text-4xl/font-bold tracking-tight",
      "text-base/font-normal",
      "text-sm/font-medium",
      "font-mono/text-sm",
    ]) {
      expect(styles).toContain(t);
    }
    expect(new Set(nodes.map((n: any) => n.effectStyle).filter(Boolean))).toEqual(
      new Set(["shadow/2xs", "shadow/xs", "shadow/sm", "shadow/md", "shadow/lg", "shadow/xl", "shadow/2xl"]),
    );
    // Maia buttons are pills: radius is half the 36px control height.
    const primary = nodes.find((n: any) => n.type === "text" && n.text === "Primary") as any;
    expect(nodes.find((n) => n.id === primary.parent)).toMatchObject({ fill: "$primary", height: 36, radius: 18 });
  });

  it("lays out a sidebar shell, an accordion and the new fields as instances", async () => {
    const prop = (options: string[]) => ({ type: "VARIANT", options });
    const components = [
      {
        id: "c:Select",
        name: "Select",
        properties: { State: prop(["Placeholder", "Filled"]), "Label#1": { type: "TEXT" } },
      },
      {
        id: "c:Textarea",
        name: "Textarea",
        properties: { State: prop(["Placeholder", "Filled"]), "Text#1": { type: "TEXT" } },
      },
      {
        id: "c:Breadcrumb item",
        name: "Breadcrumb item",
        properties: { State: prop(["Link", "Current"]), "Label#1": { type: "TEXT" } },
      },
      {
        id: "c:Accordion row",
        name: "Accordion row",
        properties: {
          State: prop(["Collapsed", "Expanded"]),
          "Label#1": { type: "TEXT" },
          "Answer#2": { type: "TEXT" },
        },
      },
    ] as any;
    const { nodes, warnings } = await htmlToDsl({
      html: `<div class="flex h-[600px] w-[900px] bg-background text-foreground">
  <aside class="ds-sidebar" data-shared="Sidebar">
    <div class="ds-sidebar-group">
      <div class="ds-sidebar-group-label">Workspace</div>
      <a class="ds-nav-item ds-nav-item-active">Home</a>
    </div>
  </aside>
  <main class="flex flex-1 flex-col gap-6 p-8">
    <nav class="ds-breadcrumb"><a class="ds-breadcrumb-item">Projects</a><iconify-icon icon="lucide:chevron-right" class="size-3.5"></iconify-icon><span class="ds-breadcrumb-current">Quill</span></nav>
    <div class="ds-input ds-select w-64">Monthly<iconify-icon icon="lucide:chevron-down" class="size-4"></iconify-icon></div>
    <textarea class="ds-textarea h-24 w-64" placeholder="Tell us more"></textarea>
    <div class="ds-slider w-64"><div class="ds-slider-range w-[40%]"></div><span class="ds-slider-thumb"></span><div class="ds-slider-track"></div></div>
    <div class="ds-accordion w-[28rem]">
      <div class="ds-accordion-item"><div class="ds-accordion-trigger">Can I change plans later?<iconify-icon icon="lucide:chevron-up" class="size-4"></iconify-icon></div><span class="ds-accordion-content">Yes, any time from billing.</span></div>
      <div class="ds-accordion-item"><div class="ds-accordion-trigger">Is there a free plan?<iconify-icon icon="lucide:chevron-down" class="size-4"></iconify-icon></div></div>
    </div>
  </main>
</div>`,
      width: 900,
      design: htmlDesign(ds(), components),
    });
    expect(warnings).toEqual([]); // the sidebar is the only kit block here, and it is shared
    const instance = (id: string) => nodes.filter((n: any) => n.componentId === id);
    expect(instance("c:Breadcrumb item").map((n: any) => n.properties.State)).toEqual(["Link", "Current"]);
    expect(instance("c:Select")[0]).toMatchObject({ properties: { State: "Filled", "Label#1": "Monthly" } });
    // The textarea keeps the 96px the design gave it, not the component's min height.
    expect(instance("c:Textarea")[0]).toMatchObject({ height: 96, properties: { State: "Placeholder" } });
    expect(instance("c:Accordion row").map((n: any) => n.properties)).toEqual([
      { State: "Expanded", "Label#1": "Can I change plans later?", "Answer#2": "Yes, any time from billing." },
      { State: "Collapsed", "Label#1": "Is there a free plan?" },
    ]);
    // The sidebar is a column on its own token; the slider's filled range is 40% of its width.
    expect(nodes.find((n: any) => n.name === "Sidebar")).toMatchObject({
      type: "frame",
      layout: "vertical",
      width: 256,
      height: "fill",
      fill: "$sidebar",
    });
    const rails = nodes.filter((n: any) => n.height === 6);
    expect(rails.map((n: any) => n.fill)).toEqual(["$primary", "$primary/20"]);
    expect(Math.round((rails[0] as any).width)).toBe(102);
  });
});
