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
