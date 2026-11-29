import { describe, expect, it } from "vitest";

import {
  ACCENT_COLORS,
  BASE_COLORS,
  DEFAULT_DESIGN_SYSTEM,
  brandColors,
  contrast,
  contrastIssues,
  hexToOklch,
  iconPrefix,
  parseDesignSystem,
  radiusPx,
  resolveColors,
  type DesignSystem,
} from "../src";

const ds = (patch: Record<string, unknown> = {}) => ({ ...DEFAULT_DESIGN_SYSTEM, ...patch });

describe("radiusPx", () => {
  it("derives the scale from the base radius", () => {
    expect(radiusPx("lg", 0.625)).toBe(10);
    expect(radiusPx("md", 0.625)).toBe(8);
    expect(radiusPx("sm", 0.625)).toBe(6);
    expect(radiusPx("4xl", 0.625)).toBe(26);
    expect(radiusPx("sm", 0)).toBe(0);
    expect(radiusPx("none", 1)).toBe(0);
  });

  it("caps at half the height, and full is a pill", () => {
    expect(radiusPx("4xl", 1, 32)).toBe(16);
    expect(radiusPx("full", 1, 40)).toBe(20);
    expect(radiusPx("full", 1)).toBe(9999);
  });
});

describe("resolveColors", () => {
  it("layers base, accent and overrides", () => {
    const colors = resolveColors({
      baseColor: "zinc",
      accent: "blue",
      overrides: { dark: { border: "#123456" } },
    });

    expect(colors.light.background).toBe(BASE_COLORS.zinc.light.background);
    expect(colors.light.primary).toBe(ACCENT_COLORS.blue.light.primary);
    expect(colors.dark.border).toBe("#123456");
    expect(colors.light.border).toBe(BASE_COLORS.zinc.light.border);
  });

  it("prefers a brand color over the accent theme", () => {
    const colors = resolveColors({ baseColor: "neutral", accent: "blue", brandColor: "#10b981" });
    expect(colors.light.primary).toBe("#10B981");
  });

  it("falls back to neutral for an unknown base color", () => {
    const colors = resolveColors({ baseColor: "nope" as DesignSystem["baseColor"], accent: null });
    expect(colors).toEqual(resolveColors({ baseColor: "neutral", accent: null }));
  });
});

describe("brandColors", () => {
  it("returns nothing for an invalid color", () => {
    expect(brandColors("red", BASE_COLORS.neutral)).toEqual({ light: {}, dark: {} });
  });

  it("lightens a dark brand color in dark mode until it stands out", () => {
    const navy = brandColors("#1E3A8A", BASE_COLORS.neutral);
    expect(navy.light.primary).toBe("#1E3A8A");
    expect(contrast(navy.dark.primary!, BASE_COLORS.neutral.dark.background)).toBeGreaterThanOrEqual(3);
    expect(hexToOklch(navy.dark.primary!)!.l).toBeGreaterThan(hexToOklch("#1E3A8A")!.l);
  });

  it("picks the more readable foreground and keeps ring and sidebar in step", () => {
    for (const hex of ["#FACC15", "#1E3A8A", "#10B981", "#EF4444"]) {
      const { light, dark } = brandColors(hex, BASE_COLORS.neutral);
      for (const mode of [light, dark]) {
        expect(contrast(mode["primary-foreground"]!, mode.primary!)).toBeGreaterThan(3);
        expect(mode["sidebar-primary"]).toBe(mode.primary);
        expect(mode["sidebar-primary-foreground"]).toBe(mode["primary-foreground"]);
        expect(mode["sidebar-ring"]).toBe(mode.ring);
      }
      expect(light["chart-3"]).toBe(dark["chart-3"]);
    }
  });
});

describe("contrastIssues", () => {
  it("passes the default theme", () => {
    expect(contrastIssues(BASE_COLORS.neutral.light)).toEqual([]);
    expect(contrastIssues(BASE_COLORS.neutral.dark)).toEqual([]);
  });

  it("names the failing pair and ignores alpha", () => {
    const colors = { ...BASE_COLORS.neutral.light, "primary-foreground": "#222222FF", primary: "#000000" };
    expect(contrastIssues(colors)).toEqual([
      expect.stringMatching(/^primary-foreground on primary: 1\.\d\d:1 \(needs 4\.5\)$/),
    ]);
  });
});

describe("parseDesignSystem", () => {
  it("accepts the default and normalizes it", () => {
    expect(parseDesignSystem(DEFAULT_DESIGN_SYSTEM)).toEqual({ ...DEFAULT_DESIGN_SYSTEM, overrides: {} });
  });

  it("rejects non-objects and invalid nested values", () => {
    for (const bad of [null, undefined, 3, "vega"]) expect(parseDesignSystem(bad)).toBeNull();
    expect(parseDesignSystem(ds({ overrides: null }))).toBeNull();
    expect(parseDesignSystem(ds({ overrides: { light: "#000000" } }))).toBeNull();
    expect(parseDesignSystem(ds({ mode: "auto" }))).toBeNull();
    expect(parseDesignSystem(ds({ icons: "feather" }))).toBeNull();
    expect(parseDesignSystem(ds({ headingFont: "Comic Sans MS" }))).toBeNull();
    expect(parseDesignSystem(ds({ radius: -1 }))).toBeNull();
  });

  it("drops empty override modes, unknown fields and unknown platforms", () => {
    const parsed = parseDesignSystem(
      ds({
        overrides: { light: {}, dark: { primary: "#112233" } },
        platforms: ["android", "windows", "ios"],
        extra: "ignored",
      }),
    );

    expect(parsed?.overrides).toEqual({ dark: { primary: "#112233" } });
    expect(parsed?.platforms).toEqual(["ios", "android"]);
    expect(parsed).not.toHaveProperty("extra");
  });

  it("uppercases the brand color and clears the accent it replaces", () => {
    expect(parseDesignSystem(ds({ brandColor: "#10b981", accent: "blue" }))).toMatchObject({
      brandColor: "#10B981",
      accent: null,
    });
    expect(parseDesignSystem(ds({ brandColor: undefined }))?.brandColor).toBeNull();
  });
});

describe("iconPrefix", () => {
  it("maps a library to its Iconify prefix", () => {
    expect(iconPrefix({ icons: "phosphor" })).toBe("ph");
    expect(iconPrefix({ icons: "lucide" })).toBe("lucide");
  });
});
