import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DslNode, INTERNAL_TOOL_INPUTS, RenderInput, TOOL_INPUTS, UpdateInput } from "../src";
import { INTERNAL_TOOL_NAMES, isCanvasTool, TOOL_NAMES } from "../src/constants";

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
    expect(
      DslNode.safeParse({
        id: "p",
        type: "image",
        url: "https://picsum.photos/seed/a/200/100",
        width: 200,
        height: 100,
      }).success,
    ).toBe(true);
    expect(DslNode.safeParse({ id: "p", type: "image", url: "not a url", width: 200, height: 100 }).success).toBe(
      false,
    );
  });

  it("accepts gradients, image fills, effect lists, per-corner radius, per-side strokes and rich text", () => {
    const nodes = [
      {
        id: "card",
        type: "frame",
        fill: [
          "#FFFFFF",
          {
            type: "linear",
            angle: 135,
            stops: [
              { color: "#6366F1", position: 0 },
              { color: "#EC489900", position: 1 },
            ],
          },
        ],
        radius: [16, 16, 0, 0],
        stroke: { color: "$border", width: [0, 0, 1, 0], align: "inside", dash: [4, 4] },
        shadow: [
          { color: "#0000001A", x: 0, y: 10, blur: 15, spread: -3 },
          { color: "#FFFFFF", x: 0, y: 1, blur: 0, inset: true },
        ],
        backdropBlur: 12,
        gap: -8,
      },
      {
        id: "hero",
        parent: "card",
        type: "frame",
        fill: { type: "image", url: "https://example.com/a.jpg", fit: "fill" },
        position: "absolute",
        x: 0,
        y: 0,
      },
      {
        id: "title",
        parent: "card",
        type: "text",
        text: "Ship faster",
        italic: true,
        textCase: "upper",
        maxLines: 2,
        color: {
          type: "radial",
          stops: [
            { color: "#000", position: 0 },
            { color: "#fff", position: 1 },
          ],
        },
        spans: [{ start: 5, end: 11, fontWeight: 700, decoration: "underline" }],
      },
    ];
    expect(RenderInput.safeParse({ nodes }).success).toBe(true);
    expect(
      DslNode.safeParse({
        id: "x",
        type: "frame",
        fill: {
          type: "linear",
          stops: [
            { color: "$token", position: 0 },
            { color: "#fff", position: 1 },
          ],
        },
      }).success,
    ).toBe(false);
    expect(
      DslNode.safeParse({ id: "x", type: "text", text: "a", color: { type: "image", url: "https://a.b/c.png" } })
        .success,
    ).toBe(false);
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

describe("motion tools", () => {
  it("prototype interactions default to Smart Animate, 300ms, ease-out", () => {
    const parsed = TOOL_INPUTS.prototype.parse({
      interactions: [
        { nodeId: "1:2", trigger: "click", action: "navigate", targetId: "1:9", animation: {} },
        {
          nodeId: "1:3",
          trigger: "hover",
          action: "change-to",
          targetId: "4:1",
          animation: { durationMs: 150, easing: [0.2, 0, 0, 1] },
        },
      ],
    });
    expect(parsed.replace).toBe(true);
    expect(parsed.interactions[0]!.animation).toEqual({ type: "smart-animate", durationMs: 300, easing: "ease-out" });
    expect(parsed.interactions[1]!.animation!.easing).toEqual([0.2, 0, 0, 1]);
    expect(
      TOOL_INPUTS.prototype.safeParse({ interactions: [{ nodeId: "1:2", trigger: "wiggle", action: "navigate" }] })
        .success,
    ).toBe(false);
  });

  it("motion keyframes take numbers or hex colors and Figma animation styles by name", () => {
    const parsed = TOOL_INPUTS.motion.parse({
      tracks: [
        {
          nodeId: "1:2",
          property: "opacity",
          keyframes: [
            { at: 0, value: 0 },
            { at: 0.4, value: 1, easing: "ease-out" },
          ],
        },
        { nodeId: "1:3", property: "fill", keyframes: [{ at: 0, value: "#FF0000" }] },
      ],
      styles: [{ nodeId: "1:4", style: "Fade in", durationSec: 0.4 }],
    });
    expect(parsed.tracks).toHaveLength(2);
    expect(
      TOOL_INPUTS.motion.safeParse({ tracks: [{ nodeId: "1:2", property: "opacity", keyframes: [] }] }).success,
    ).toBe(false);
  });
});

describe("tool names without the schemas", () => {
  it("names exactly the canvas tools, so the plugin UI needs no Zod", () => {
    const sorted = (names: readonly string[]) => [...names].sort();
    expect(sorted(TOOL_NAMES)).toEqual(sorted(Object.keys(TOOL_INPUTS)));
    expect(sorted(INTERNAL_TOOL_NAMES)).toEqual(sorted(Object.keys(INTERNAL_TOOL_INPUTS)));
  });

  it("knows a canvas tool from anything else", () => {
    expect(isCanvasTool("render")).toBe(true);
    expect(isCanvasTool("nodes_exist")).toBe(true);
    expect(isCanvasTool("render_html")).toBe(false); // a companion tool, never run on the canvas
    expect(isCanvasTool("")).toBe(false);
  });
});
