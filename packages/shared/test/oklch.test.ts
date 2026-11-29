import { describe, expect, it } from "vitest";

import { contrast, hexToOklch, hexToRgb, isHex, isHex6, luminance, oklchToHex } from "../src";

describe("hexToRgb", () => {
  it("reads #RGB, #RRGGBB and #RRGGBBAA, with or without #", () => {
    expect(hexToRgb("#fff")).toEqual([1, 1, 1]);
    expect(hexToRgb("000000")).toEqual([0, 0, 0]);
    expect(hexToRgb(" #FF000080 ")).toEqual([1, 0, 0]);
  });

  it("rejects anything else", () => {
    for (const bad of ["", "#ff", "#fffff", "#ggg", "red", "#1234567"]) expect(hexToRgb(bad)).toBeNull();
  });
});

describe("OKLCH", () => {
  it("converts known colors", () => {
    expect(hexToOklch("#FFFFFF")).toMatchObject({ l: expect.closeTo(1, 4), c: expect.closeTo(0, 4), h: 0 });
    expect(hexToOklch("#000000")).toMatchObject({ l: 0, c: 0, h: 0 });

    // Reference values from oklch.com.
    const red = hexToOklch("#FF0000")!;
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
  });

  it("round-trips sRGB colors", () => {
    for (const hex of ["#FFFFFF", "#000000", "#FF0000", "#00FF00", "#0000FF", "#10B981", "#7C3AED", "#808080"]) {
      expect(oklchToHex(hexToOklch(hex)!)).toBe(hex);
    }
  });

  it("maps out-of-gamut colors into sRGB by reducing chroma", () => {
    const hex = oklchToHex({ l: 0.7, c: 0.5, h: 150 });
    expect(hex).toMatch(/^#[0-9A-F]{6}$/);

    const mapped = hexToOklch(hex)!;
    expect(mapped.l).toBeCloseTo(0.7, 2);
    expect(Math.abs(mapped.h - 150)).toBeLessThan(2);
    expect(mapped.c).toBeLessThan(0.5);
  });

  it("clamps lightness and negative chroma", () => {
    expect(oklchToHex({ l: 1.5, c: 0, h: 0 })).toBe("#FFFFFF");
    expect(oklchToHex({ l: -1, c: -0.2, h: 0 })).toBe("#000000");
  });
});

describe("WCAG contrast", () => {
  it("matches the reference ratios", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
    expect(contrast("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
  });

  it("ignores alpha and treats invalid colors as black", () => {
    expect(luminance("#FFFFFF00")).toBeCloseTo(1, 5);
    expect(luminance("nope")).toBe(0);
  });
});

describe("hex guards", () => {
  it("isHex6 takes only #RRGGBB; isHex also takes #RRGGBBAA", () => {
    expect(isHex6("#10b981")).toBe(true);
    expect(isHex6("#10b98180")).toBe(false);
    expect(isHex6("#fff")).toBe(false);
    expect(isHex6(0x10b981)).toBe(false);

    expect(isHex("#10b98180")).toBe(true);
    expect(isHex("#10B981")).toBe(true);
    expect(isHex("#fff")).toBe(false);
  });
});
