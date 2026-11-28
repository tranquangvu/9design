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
  type DesignSystem,
} from "@9design/shared";
import { componentsHtml, instanceResolver } from "../src/design/components";
import { applyPayload, designCss, designSystemPrompt, htmlDesign, iconName, loadDesignSystem, radiusScale, saveDesignSystem, styleGuideHtml } from "../src/design/system";
import { browserPool, findBrowser } from "../src/html/browser";
import { convert } from "../src/html/convert";
import type { RawEl } from "../src/html/extract";
import { htmlToDsl } from "../src/html";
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
    const mixed = resolveColors(ds({ accent: "blue", brandColor: "#10B981", overrides: { light: { primary: "#000000" } } }));
    expect(mixed.light.primary).toBe("#000000");
    expect(mixed.dark.primary).toBe("#10B981");
    expect(contrastIssues(resolveColors(ds({ overrides: { light: { "primary-foreground": "#222222" } } })).light)).toEqual([
      expect.stringMatching(/^primary-foreground on primary/),
    ]);
  });

  it("snaps spacing to the Tailwind scale", () => {
    expect([0, 1, 3, 5, 13, 18, 22, 30, 45, 70, 90, 500, -9].map(snapSpacing)).toEqual([0, 1, 2, 4, 12, 16, 20, 28, 44, 64, 96, 500, -8]);
    const payload = applyPayload(ds());
    expect(payload.numbers.find((n) => n.name === "spacing/4")).toMatchObject({ name: "spacing/4", value: 16 });
    expect(payload.numbers.find((n) => n.name === "spacing/0.5")).toMatchObject({ name: "spacing/0.5", value: 2 });
  });

  it("names every token like its Tailwind class, with the CSS variable as Dev Mode code syntax", () => {
    const p = applyPayload(ds({ headingFont: "Playfair Display" }));
    const num = (name: string) => p.numbers.find((n) => n.name === name);
    expect(num("spacing/4")).toEqual({ name: "spacing/4", value: 16, codeSyntax: "--spacing(4)", description: "p-4 · m-4 · gap-4 · 16px" });
    expect(num("rounded/md")).toMatchObject({ value: 8, codeSyntax: "var(--radius-md)", description: "rounded-md · 8px" });
    expect(num("text/sm")).toMatchObject({ value: 14, codeSyntax: "var(--text-sm)" });
    expect(num("font-weight/semibold")).toMatchObject({ value: 600, description: "font-semibold · 600" });
    expect(p.strings.find((s) => s.name === "font/heading")).toMatchObject({ value: "Playfair Display", codeSyntax: "var(--font-heading)" });
    expect(p.colors.find((c) => c.name === "muted-foreground")).toMatchObject({ codeSyntax: "var(--muted-foreground)", description: expect.stringContaining("text-muted-foreground") });
    const h1 = p.textStyles.find((t) => t.name === "text-4xl/font-bold tracking-tight")!;
    expect(h1).toMatchObject({ fontFamily: "Playfair Display", fontSize: 36, lineHeight: 40, fontWeight: 700, letterSpacing: -0.9 });
    expect(h1.bind).toEqual({ fontSize: "text/4xl", fontWeight: "font-weight/bold", fontFamily: "font/heading" });
    expect(p.textStyles.find((t) => t.name === "text-sm/font-medium")).toMatchObject({ fontFamily: "Inter", fontSize: 14, lineHeight: 20, fontWeight: 500 });
    expect(p.effectStyles.find((e) => e.name === "shadow/md")!.shadows).toHaveLength(2);
    expect(p.renames.variables).toContainEqual({ from: "radius/md", to: "rounded/md" });
    expect(p.renames.textStyles).toContainEqual({ from: "Heading/H1", to: "text-4xl/font-bold tracking-tight" });
  });

  it("offers a curated, unique set of Google Fonts with Vietnamese support flagged", () => {
    const families = FONTS.map((f) => f.family);
    expect(new Set(families).size).toBe(families.length);
    expect(FONTS.length).toBeGreaterThanOrEqual(80);
    for (const kind of ["sans", "serif", "display", "mono"] as const) expect(FONTS.some((f) => f.kind === kind)).toBe(true);
    expect(FONTS.find((f) => f.family === "Be Vietnam Pro")).toMatchObject({ kind: "sans", vietnamese: true });
    expect(FONTS.find((f) => f.family === "Bebas Neue")).toMatchObject({ kind: "display", weights: [400, 400] });
    expect(parseDesignSystem(ds({ font: "Be Vietnam Pro", headingFont: "Fraunces" }))).toMatchObject({ font: "Be Vietnam Pro" });
    // A display font for headings only, mono stacks for code.
    expect(designCss(ds({ headingFont: "Unbounded" }))).toContain('--font-heading: "Unbounded", ui-sans-serif');
  });

  it("validates untrusted settings", () => {
    expect(parseDesignSystem(ds({ style: "maia", accent: "violet", headingFont: "Playfair Display" }))).toMatchObject({ style: "maia" });
    expect(parseDesignSystem({ ...ds(), style: "nope" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), font: "Comic Sans MS" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), radius: 99 })).toBeNull();
    expect(parseDesignSystem({ ...ds(), brandColor: "red" })).toBeNull();
    expect(parseDesignSystem({ ...ds(), overrides: { light: { primary: "javascript:" } } })).toBeNull();
    expect(parseDesignSystem({ ...ds(), overrides: { light: { nope: "#000000" } } })).toBeNull();
    expect(parseDesignSystem({ ...ds(), accent: "blue", brandColor: "#10b981" })).toMatchObject({ accent: null, brandColor: "#10B981" });
  });

  it("derives the radius scale from the base radius", () => {
    expect(radiusScale(ds())).toMatchObject({ sm: 6, md: 8, lg: 10, xl: 14, "4xl": 26 });
    expect(radiusScale(ds({ radius: 0 }))).toMatchObject({ sm: 0, lg: 0, "4xl": 16 });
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
  });

  it("describes the system to the model with icons from the chosen library", () => {
    const prompt = designSystemPrompt(ds({ style: "sera", icons: "remix", accent: "orange" }));
    expect(prompt).toContain("Style: Sera");
    expect(prompt).toContain("ds-btn");
    expect(prompt).toContain("ri:arrow-down-s-line");
    expect(prompt).not.toContain("ICON(");
    expect(iconName(ds({ icons: "phosphor" }), "chevron-down")).toBe("ph:caret-down");
  });

  it("compiles the theme and component kit for every style", async () => {
    for (const s of STYLE_PRESETS) {
      const css = await tailwindCss(`<button class="ds-btn ds-btn-outline"></button><div class="ds-card bg-primary"></div>`, [designCss(ds({ style: s.id }))]);
      expect(css, s.id).toContain(".ds-btn-outline");
      expect(css, s.id).toContain("--primary: #171717");
    }
  });

  it("adds native iOS and Material 3 components for the chosen app platforms", async () => {
    const mobile = ds({ platforms: ["ios", "android"], brandColor: "#0A84FF" });
    const css = await tailwindCss(
      `<nav class="ios-tabbar"><a class="ios-tab ios-tab-active">Home</a></nav><button class="ios-btn ios-btn-tinted"></button><nav class="md-navbar"><a class="md-nav-item md-nav-item-active"><span class="md-nav-indicator"></span></a></nav><span class="md-switch md-switch-on"><span class="md-switch-thumb"></span></span>`,
      [designCss(mobile)],
    );
    for (const c of [".ios-tabbar", ".ios-tab-active", ".ios-btn-tinted", ".md-navbar", ".md-nav-item-active .md-nav-indicator", ".md-switch-on .md-switch-thumb"]) expect(css).toContain(c);
    expect(css.slice(css.indexOf(".ios-tabbar {"), css.indexOf(".ios-tabbar {") + 700)).toContain("padding-bottom: var(--safe-bottom)");
    const prompt = designSystemPrompt(mobile);
    expect(prompt).toContain('class="ios-navbar"');
    expect(prompt).toContain('class="md-appbar"');
    expect(designSystemPrompt(ds())).not.toContain("ios-navbar");
    const sheet = componentsHtml(mobile, "vega");
    for (const name of ["iOS Button", "iOS Switch", "iOS List row", "M3 Button", "M3 Chip", "M3 Switch", "M3 FAB"]) expect(sheet).toContain(`data-component="${name}"`);
    expect(componentsHtml(ds(), "vega")).not.toContain("iOS Button");
    expect(parseDesignSystem({ ...mobile, platforms: ["ios", "windows"] })?.platforms).toEqual(["ios"]);

    const prop = (opts: string[]) => ({ type: "VARIANT", options: opts });
    const resolve = instanceResolver([
      { name: "iOS Button", id: "1:1", properties: { Style: prop(["Filled", "Tinted", "Gray", "Plain"]), "Label#1:0": { type: "TEXT" } } },
      { name: "M3 Chip", id: "2:1", properties: { Selected: prop(["False", "True"]), "Label#2:0": { type: "TEXT" } } },
      { name: "M3 Switch", id: "3:1", properties: { Selected: prop(["False", "True"]) } },
    ] as any);
    expect(resolve({ classes: ["ios-btn", "ios-btn-tinted"], text: "Next" } as any)).toEqual({ componentId: "1:1", properties: { Style: "Tinted", "Label#1:0": "Next" } });
    expect(resolve({ classes: ["md-chip", "md-chip-selected"], text: "Open now" } as any)).toEqual({ componentId: "2:1", properties: { Selected: "True", "Label#2:0": "Open now" } });
    expect(resolve({ classes: ["md-switch"], text: "" } as any)).toEqual({ componentId: "3:1", properties: { Selected: "False" } });
    expect(resolve({ classes: ["ios-switch"], text: "" } as any)).toBeNull(); // no iOS Switch in the file
  });

  it("stores the design system per project", async () => {
    expect(await loadDesignSystem("proj-ds-store")).toBeNull();
    await saveDesignSystem("proj-ds-store", { system: ds({ style: "nova" }), appliedAt: "2026-01-01T00:00:00.000Z" });
    expect(await loadDesignSystem("proj-ds-store")).toEqual({ system: ds({ style: "nova" }), appliedAt: "2026-01-01T00:00:00.000Z" });
  });
});

describe("design system: binding converted layers to tokens", () => {
  const S = (over: Record<string, string>) => ({ display: "block", "background-color": "rgba(0, 0, 0, 0)", "background-image": "none", "box-shadow": "none", opacity: "1", "line-height": "20px", ...over });
  const el = (s: Record<string, string>, a: Record<string, string>, kids: RawEl["kids"] = [], y = 0): RawEl => ({ t: "el", tag: "div", x: 0, y, w: 200, h: 40, s, a, kids, autoW: false, autoH: false });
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
    const tokens = { background: "#FFFFFF", card: "#FFFFFF", primary: "#171717", "primary-foreground": "#FAFAFA", foreground: "#0A0A0A", border: "#E5E5E5", input: "#E5E5E5" };
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({ "background-color": "rgb(255, 255, 255)", "border-top-width": "1px", "border-top-style": "solid", "border-top-color": "rgb(229, 229, 229)" }), { class: "ds-card", "data-name": "Card" }, [], 0),
      el(S({ "background-color": "rgb(23, 23, 23)" }), { class: "ds-btn", "data-name": "Btn" }, [text("rgb(250, 250, 250)")], 50),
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

  it("binds text to the token its text-* class names, even when another token has the same color", () => {
    // In light mode primary and secondary-foreground share #171717; in dark mode they differ.
    const tokens = { background: "#FFFFFF", foreground: "#0A0A0A", primary: "#171717", "secondary-foreground": "#171717" };
    const run = (c?: string) => ({ ...text("rgb(23, 23, 23)"), runs: [{ text: "Save", s: { color: "rgb(23, 23, 23)", "font-family": "Inter", "font-size": "14px", "font-weight": "500" }, ...(c ? { c } : {}) }] });
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({}), { "data-name": "Named" }, [run("text-xs text-muted-foreground text-primary")], 0),
      el(S({}), { "data-name": "Guessed" }, [run()], 50),
    ]);
    body.h = 100;
    const { nodes } = convert(body, { width: 200, tokens });
    const color = (parent: string) => (nodes.find((n) => n.type === "text" && n.parent === nodes.find((p) => p.name === parent)?.id) as any)?.color;
    expect(color("Named")).toBe("$primary");
    expect(color("Guessed")).toBe("$secondary-foreground");
  });

  it("keeps opacity modifiers on the token (bg-primary/10 → $primary/10), not as hex", () => {
    const tokens = { background: "#FFFFFF", primary: "#171717", secondary: "#F5F5F5", border: "#FFFFFF1A" };
    const body = el(S({ "background-color": "rgb(255, 255, 255)" }), {}, [
      el(S({ "background-color": "rgba(23, 23, 23, 0.1)" }), { class: "bg-primary/10", "data-name": "Tint" }, [], 0),
      el(S({ "background-color": "rgba(245, 245, 245, 0.5)" }), { class: "bg-secondary/50", "data-name": "Half" }, [], 20),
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
    const { nodes, warnings } = await htmlToDsl({ html: styleGuideHtml(system, "Quill"), width: 1440, design: htmlDesign(system) });
    expect(warnings).toEqual([]);
    const fills = new Set(nodes.map((n: any) => n.fill).filter((f) => typeof f === "string" && f.startsWith("$")));
    for (const t of ["$primary", "$card", "$muted", "$chart-1", "$destructive"]) expect(fills).toContain(t);
    const styles = new Set(nodes.map((n: any) => n.textStyle).filter(Boolean));
    for (const t of ["text-5xl/font-bold tracking-tight", "text-4xl/font-bold tracking-tight", "text-base/font-normal", "text-sm/font-medium", "font-mono/text-sm"]) {
      expect(styles).toContain(t);
    }
    expect(new Set(nodes.map((n: any) => n.effectStyle).filter(Boolean))).toEqual(new Set(["shadow/2xs", "shadow/xs", "shadow/sm", "shadow/md", "shadow/lg", "shadow/xl", "shadow/2xl"]));
    // Maia buttons are pills: radius is half the 36px control height.
    const primary = nodes.find((n: any) => n.type === "text" && n.text === "Primary") as any;
    expect(nodes.find((n) => n.id === primary.parent)).toMatchObject({ fill: "$primary", height: 36, radius: 18 });
  });
});
