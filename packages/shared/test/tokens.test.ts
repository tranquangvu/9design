import { describe, expect, it } from "vitest";

import { TAILWIND_SHADOW, TAILWIND_SPACING, matchShadow, snapSpacing, spacingVariable } from "../src";

describe("spacing scale", () => {
  it("snaps to the nearest step, ties to the smaller one", () => {
    expect(snapSpacing(0)).toBe(0);
    expect(snapSpacing(1)).toBe(1);
    expect(snapSpacing(3)).toBe(2);
    expect(snapSpacing(5)).toBe(4);
    expect(snapSpacing(15)).toBe(14);
    expect(snapSpacing(17)).toBe(16);
    expect(snapSpacing(18)).toBe(16);
    expect(snapSpacing(60)).toBe(56);
    expect(snapSpacing(384)).toBe(384);
  });

  it("keeps every scale value", () => {
    for (const px of Object.values(TAILWIND_SPACING)) expect(snapSpacing(px)).toBe(px);
  });

  it("snaps negative values symmetrically, without -0", () => {
    expect(snapSpacing(-9)).toBe(-8);
    expect(Object.is(snapSpacing(-0.2), 0)).toBe(true);
  });

  it("rounds beyond the scale to 4px", () => {
    expect(snapSpacing(401)).toBe(400);
    expect(snapSpacing(403)).toBe(404);
    expect(snapSpacing(-1000.5)).toBe(-1000);
  });

  it("names fractional steps without a dot (Figma refuses it)", () => {
    expect(spacingVariable("4")).toBe("spacing/4");
    expect(spacingVariable("0.5")).toBe("spacing/0_5");
    expect(spacingVariable("px")).toBe("spacing/px");
  });
});

describe("matchShadow", () => {
  it("finds the shadow-* step of identical layers, colors case-insensitively", () => {
    for (const [step, layers] of Object.entries(TAILWIND_SHADOW)) expect(matchShadow(layers)).toBe(step);

    const md = TAILWIND_SHADOW.md!.map((s) => ({ ...s, color: s.color.toLowerCase() }));
    expect(matchShadow(md)).toBe("md");
  });

  it("treats a missing spread as 0 and needs every layer in order", () => {
    expect(matchShadow([{ color: "#0000000D", x: 0, y: 1, blur: 2, spread: 0 }])).toBe("xs");
    expect(matchShadow([...TAILWIND_SHADOW.md!].reverse())).toBeUndefined();
    expect(matchShadow(TAILWIND_SHADOW.md!.slice(0, 1))).toBeUndefined();
    expect(matchShadow([{ ...TAILWIND_SHADOW.xs![0]!, inset: true }])).toBeUndefined();
    expect(matchShadow([])).toBeUndefined();
  });
});
