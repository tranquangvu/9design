import { describe, expect, it } from "vitest";
import { parseHex, toHex } from "../src/main/color";

describe("color", () => {
  it("parses short, long and alpha hex", () => {
    expect(parseHex("#fff")).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(parseHex("#000000")).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseHex("#ff000080")?.a).toBeCloseTo(128 / 255);
    expect(parseHex("nope")).toBeNull();
  });

  it("round-trips to hex", () => {
    expect(toHex({ r: 1, g: 0.5, b: 0 })).toBe("#ff8000");
    expect(toHex({ r: 0, g: 0, b: 0 }, 0.5)).toBe("#00000080");
  });
});
