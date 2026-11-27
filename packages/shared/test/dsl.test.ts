import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DslNode, RenderInput, TOOL_INPUTS, UpdateInput } from "../src";

describe("DSL schema", () => {
  it("accepts hex colors and $tokens", () => {
    expect(DslNode.safeParse({ id: "a", type: "frame", fill: "#fff" }).success).toBe(true);
    expect(DslNode.safeParse({ id: "a", type: "frame", fill: "#11223344" }).success).toBe(true);
    expect(DslNode.safeParse({ id: "a", type: "frame", fill: "$color/brand/primary" }).success).toBe(true);
  });

  it("rejects malformed colors", () => {
    expect(DslNode.safeParse({ id: "a", type: "frame", fill: "red" }).success).toBe(false);
    expect(DslNode.safeParse({ id: "a", type: "frame", fill: "$" }).success).toBe(false);
  });

  it("validates icon ids and image urls", () => {
    expect(DslNode.safeParse({ id: "i", type: "icon", icon: "lucide:check" }).success).toBe(true);
    expect(DslNode.safeParse({ id: "i", type: "icon", icon: "check" }).success).toBe(false);
    expect(DslNode.safeParse({ id: "p", type: "image", url: "https://picsum.photos/seed/a/200/100", width: 200, height: 100 }).success).toBe(true);
    expect(DslNode.safeParse({ id: "p", type: "image", url: "not a url", width: 200, height: 100 }).success).toBe(false);
  });

  it("accepts gradients, image fills, effect lists, per-corner radius, per-side strokes and rich text", () => {
    const nodes = [
      {
        id: "card",
        type: "frame",
        fill: ["#FFFFFF", { type: "linear", angle: 135, stops: [{ color: "#6366F1", position: 0 }, { color: "#EC489900", position: 1 }] }],
        radius: [16, 16, 0, 0],
        stroke: { color: "$border", width: [0, 0, 1, 0], align: "inside", dash: [4, 4] },
        shadow: [{ color: "#0000001A", x: 0, y: 10, blur: 15, spread: -3 }, { color: "#FFFFFF", x: 0, y: 1, blur: 0, inset: true }],
        backdropBlur: 12,
        gap: -8,
      },
      { id: "hero", parent: "card", type: "frame", fill: { type: "image", url: "https://example.com/a.jpg", fit: "fill" }, position: "absolute", x: 0, y: 0 },
      {
        id: "title",
        parent: "card",
        type: "text",
        text: "Ship faster",
        italic: true,
        textCase: "upper",
        maxLines: 2,
        color: { type: "radial", stops: [{ color: "#000", position: 0 }, { color: "#fff", position: 1 }] },
        spans: [{ start: 5, end: 11, fontWeight: 700, decoration: "underline" }],
      },
    ];
    expect(RenderInput.safeParse({ nodes }).success).toBe(true);
    expect(DslNode.safeParse({ id: "x", type: "frame", fill: { type: "linear", stops: [{ color: "$token", position: 0 }, { color: "#fff", position: 1 }] } }).success).toBe(false);
    expect(DslNode.safeParse({ id: "x", type: "text", text: "a", color: { type: "image", url: "https://a.b/c.png" } }).success).toBe(false);
  });

  it("requires at least one node in render", () => {
    expect(RenderInput.safeParse({ nodes: [] }).success).toBe(false);
  });

  it("defaults update changes to an empty list", () => {
    expect(UpdateInput.parse({ delete: ["1:2"] })).toEqual({ changes: [], delete: ["1:2"] });
  });

  it("produces an object JSON Schema for every tool", () => {
    for (const [name, schema] of Object.entries(TOOL_INPUTS)) {
      const json = z.toJSONSchema(schema, { io: "input" }) as { type?: string };
      expect(json.type, name).toBe("object");
    }
  });
});
