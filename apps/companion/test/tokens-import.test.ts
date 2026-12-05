import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN_SYSTEM, resolveColors } from "@9design/shared";
import { tokensCss, tokensJson } from "../src/tokens-export";
import { designSystemFrom, importReport, parseTokens, themeToken } from "../src/tokens-import";

/** A design system that already lives in code, read back into the project's. */

const ds = { ...DEFAULT_DESIGN_SYSTEM, font: "Inter", headingFont: "Playfair Display", radius: 0.5 };

describe("tokens: import", () => {
  it("reads back what the exporter writes, token for token", () => {
    const { light, dark } = resolveColors(ds);
    const result = designSystemFrom(parseTokens(tokensCss(ds)));
    // The exported CSS is the shape every shadcn project has: :root plus .dark.
    expect(result.tokens.format).toBe("css");
    expect(result.system.overrides?.light).toEqual(light);
    expect(result.system.overrides?.dark).toEqual(dark);
    expect(result.system.radius).toBe(0.5);
    expect(result.system.font).toBe("Inter");
    // An import must not leave an accent or brand color on top: either would generate its own primary.
    expect(result.system.accent).toBeNull();
    expect(result.system.brandColor).toBeNull();
    expect(resolveColors(result.system)).toEqual({ light, dark });
  });

  it("reads the design tokens JSON it writes too", () => {
    const { light, dark } = resolveColors(ds);
    const result = designSystemFrom(parseTokens(tokensJson(ds)));
    expect(result.tokens.format).toBe("json");
    expect(result.system.overrides?.light).toEqual(light);
    expect(result.system.overrides?.dark).toEqual(dark);
    expect(result.system.radius).toBe(0.5);
    // Spacing and the type scale are 9design's own: they are reported, not dropped in silence.
    expect(result.tokens.ignored.join(" ")).toMatch(/spacing/);
  });

  it("takes oklch, a dark media query and a codebase's own token names", () => {
    const css = `
      :root {
        --bg: oklch(1 0 0);
        --text: #101828;
        --brand: rgb(37 99 235);
        --outline: hsl(214 32% 91%);
        --radius: 12px;
        --font-family-sans: 'Helvetica Neue', sans-serif;
        --color-primary-500: #2563EB;
        --spacing-4: 1rem;
        --muted: var(--gray-100);
      }
      @media (prefers-color-scheme: dark) {
        :root { --bg: #0B0B0C; --text: #FAFAFA; }
      }`;
    const { tokens, system, unavailableFonts } = designSystemFrom(parseTokens(css));
    expect(tokens.colors.light).toEqual({
      background: "#FFFFFF",
      foreground: "#101828",
      primary: "#2563EB",
      border: "#E1E7EF",
    });
    // Inside the dark media query, `:root` is the dark appearance.
    expect(tokens.colors.dark).toEqual({ background: "#0B0B0C", foreground: "#FAFAFA" });
    expect(system.radius).toBe(0.75);
    // A font 9design cannot load is reported instead of applied (fonts must be on Google Fonts).
    expect(unavailableFonts).toEqual(["Helvetica Neue"]);
    expect(system.font).toBe(DEFAULT_DESIGN_SYSTEM.font);
    // A ramp step, a spacing scale and an alias to another variable have no slot here.
    expect(tokens.ignored).toContain("color-primary-500");
    expect(tokens.ignored).toContain("spacing-4");
    expect(tokens.ignored).not.toContain("muted");
  });

  it("reads Tokens Studio nesting and $value leaves", () => {
    const json = JSON.stringify({
      global: {
        color: {
          light: { background: { $type: "color", $value: "#FFFFFF" }, primary: { $value: "#111111" } },
          dark: { background: { $value: "#000000" } },
        },
        radius: { DEFAULT: { $value: "0.5rem" } },
        fontFamily: { sans: { $value: "Inter" }, heading: { $value: "Lora" } },
      },
    });
    const { tokens, system } = designSystemFrom(parseTokens(json));
    expect(tokens.colors.light).toEqual({ background: "#FFFFFF", primary: "#111111" });
    expect(tokens.colors.dark).toEqual({ background: "#000000" });
    expect(system.radius).toBe(0.5);
    expect(system.font).toBe("Inter");
    expect(system.headingFont).toBe("Lora");
  });

  it("falls back to the nearest base palette and says what is missing", () => {
    // Only a background and a foreground: a dark-first product.
    const result = designSystemFrom(parseTokens(":root { --background: #0A0A0A; --foreground: #FAFAFA; }"));
    const report = importReport(result);
    expect(result.baseColor).toBeTruthy();
    expect(report).toMatch(/Read 2 light and 0 dark color tokens from the CSS/);
    expect(report).toContain(`fall back to the ${result.baseColor} palette`);
    expect(report).toMatch(/Not in the file \(29\)/);
    // Unimported tokens still resolve, so every design stays bound to a full theme.
    expect(resolveColors(result.system).light.primary).toBeTruthy();
  });

  it("maps token spellings a codebase uses, and refuses the rest", () => {
    expect(themeToken("--card-foreground")).toBe("card-foreground");
    expect(themeToken("color-sidebar-border")).toBe("sidebar-border");
    expect(themeToken("sidebarAccent")).toBe("sidebar-accent");
    expect(themeToken("chart1")).toBe("chart-1");
    expect(themeToken("chart-03")).toBe("chart-3");
    expect(themeToken("danger")).toBe("destructive");
    expect(themeToken("on-primary")).toBe("primary-foreground");
    expect(themeToken("blue-500")).toBeNull();
    expect(themeToken("success")).toBeNull();
  });

  it("says a token is aliased instead of claiming a value it never read", () => {
    // The shape shadcn's own v4 globals.css has: semantic tokens, charts pointing into Tailwind's palette.
    const css = `
      @theme inline { --color-primary: var(--primary); --font-sans: var(--font-sans); }
      :root {
        --background: oklch(1 0 0);
        --primary: oklch(0.21 0.006 285.9);
        --chart-1: var(--color-blue-300);
        --chart-2: var(--color-blue-500);
      }`;
    const result = designSystemFrom(parseTokens(css));
    expect(result.tokens.aliased).toEqual(["chart-1", "chart-2"]);
    const report = importReport(result);
    expect(report).toContain("Set through a var() alias with no value in the file (2): chart-1, chart-2");
    // An alias is not "not in the file", and a font the file never gave is not reported as read.
    expect(report).toMatch(/Not in the file \(27\)/);
    expect(report).not.toContain("Font:");
  });

  it("refuses what is not a token file", () => {
    expect(() => parseTokens("{ not json")).toThrow(/not valid JSON/);
    expect(parseTokens("body { color: red }").colors.light).toEqual({});
  });
});
