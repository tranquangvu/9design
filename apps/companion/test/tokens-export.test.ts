import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN_SYSTEM, resolveColors, THEME_TOKENS } from "@9design/shared";
import { codeConnectFile, pascal, tokensCss, tokensJson, tokensReadme } from "../src/tokens-export";

/** The design system as files a codebase can use: Tailwind CSS, design tokens JSON, Code Connect. */

const ds = { ...DEFAULT_DESIGN_SYSTEM, font: "Inter", headingFont: "Playfair Display", radius: 0.5 };

describe("tokens.css", () => {
  const css = tokensCss(ds);

  it("writes both modes and names every token the designs use", () => {
    const { light, dark } = resolveColors(ds);
    expect(css).toContain('@import "tailwindcss";');
    expect(css).toMatch(/:root \{[\s\S]*--background: /);
    expect(css).toMatch(/\.dark \{[\s\S]*--background: /);
    expect(css).toContain(`--background: ${light.background};`);
    expect(css).toContain(`--background: ${dark.background};`);
    for (const token of THEME_TOKENS) expect(css).toContain(`--color-${token}: var(--${token});`);
  });

  it("carries the radius scale and the fonts, with fallbacks by kind", () => {
    expect(css).toContain("--radius: 0.5rem;");
    expect(css).toContain("--radius-lg: 8px;");
    expect(css).toContain('--font-sans: "Inter", ui-sans-serif, system-ui, sans-serif;');
    expect(css).toContain('--font-heading: "Playfair Display", ui-serif, Georgia, serif;');
  });

  it("takes the generic fallback from the curated list, not from the family name", () => {
    // "Newsreader" reads like neither, so guessing from the name used to fall back to a sans.
    expect(tokensCss({ ...ds, headingFont: "Newsreader" })).toContain(
      '--font-heading: "Newsreader", ui-serif, Georgia, serif;',
    );
    expect(tokensCss({ ...ds, font: "JetBrains Mono" })).toContain('--font-sans: "JetBrains Mono", ui-monospace,');
    // Display faces have no generic of their own: sans is the safest stand-in.
    expect(tokensCss({ ...ds, headingFont: "Bebas Neue" })).toContain(
      '--font-heading: "Bebas Neue", ui-sans-serif, system-ui, sans-serif;',
    );
    // A font from the user's own file is still guessed at by name.
    expect(tokensCss({ ...ds, headingFont: "Times New Roman" })).toContain(
      '--font-heading: "Times New Roman", ui-serif, Georgia, serif;',
    );
  });
});

describe("tokens.json", () => {
  it("is W3C design tokens, with the colors grouped by mode", () => {
    const parsed = JSON.parse(tokensJson(ds)) as Record<string, Record<string, Record<string, unknown>>>;
    expect(parsed.color!.light!.primary).toEqual({ $type: "color", $value: resolveColors(ds).light.primary });
    expect(parsed.color!.dark!.primary).toEqual({ $type: "color", $value: resolveColors(ds).dark.primary });
    expect(parsed.radius!.md).toEqual({ $type: "dimension", $value: "6.4px" });
    expect(parsed.spacing!["4"]).toEqual({ $type: "dimension", $value: "16px" });
    expect(parsed.fontFamily!.heading).toEqual({ $type: "fontFamily", $value: "Playfair Display" });
  });
});

describe("Code Connect", () => {
  const button = {
    id: "12:34",
    name: "Button",
    properties: {
      Variant: { type: "VARIANT", options: ["Default", "Outline", "Destructive"], default: "Default" },
      Size: { type: "VARIANT", options: ["Sm", "Default"], default: "Default" },
      "Label#9:2": { type: "TEXT", default: "Save" },
      "Show icon#9:3": { type: "BOOLEAN", default: false },
      "Icon#9:4": { type: "INSTANCE_SWAP", default: "9:5" },
    },
  };

  it("points at the Figma node and maps variants, text and booleans to props", () => {
    const file = codeConnectFile(button, "ABCdef123");

    expect(file).toContain('figma.connect(Button, "https://www.figma.com/design/ABCdef123?node-id=12-34"');
    expect(file).toContain('variant: figma.enum("Variant", {');
    expect(file).toContain('"Destructive": "destructive",');
    expect(file).toContain('label: figma.string("Label"),');
    expect(file).toContain('showIcon: figma.boolean("Show icon"),');
    // An instance swap has no Code Connect equivalent: left out instead of guessed at.
    expect(file).not.toContain("Icon#9:4");
    expect(file).not.toContain("INSTANCE_SWAP");
  });

  it("names the component and its file the way a codebase would", () => {
    expect(pascal("Nav item")).toBe("NavItem");
    expect(pascal("pagination-item")).toBe("PaginationItem");
    expect(pascal("Button")).toBe("Button");
    expect(codeConnectFile({ id: "1:2", name: "Card" }, "KEY")).toContain('import { Card } from "./Card";');
  });
});

describe("README", () => {
  it("explains publishing when the file is known, and how to get there when it is not", () => {
    expect(tokensReadme(["tokens.css"], "KEY")).toContain("npx figma connect publish");
    const without = tokensReadme(["tokens.css"], null);
    expect(without).toContain("No Figma file is set");
    expect(without).not.toContain("npx figma connect publish");
  });
});
