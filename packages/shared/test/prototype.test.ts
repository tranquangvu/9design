import { describe, expect, it } from "vitest";
import { PrototypeInput } from "../src/dsl";

describe("prototype logic", () => {
  it("takes variables, bindings, changes and conditions", () => {
    const input = PrototypeInput.parse({
      variables: [
        { name: "cartCount", type: "number", value: 0 },
        { name: "isLoggedIn", type: "boolean", value: false },
      ],
      bind: [{ nodeId: "1:2", property: "text", variable: "cartCount" }],
      interactions: [
        { nodeId: "1:3", trigger: "click", action: "none", set: [{ variable: "cartCount", add: 1 }] },
        {
          nodeId: "1:4",
          trigger: "click",
          action: "navigate",
          targetId: "2:1",
          if: { variable: "isLoggedIn", op: "==", value: true },
          else: { action: "navigate", targetId: "3:1" },
        },
        { nodeId: "1:5", trigger: "click", action: "set-mode", mode: "Dark" },
      ],
    });
    expect(input.interactions[1]!.else?.targetId).toBe("3:1");
    expect(() =>
      PrototypeInput.parse({
        interactions: [{ nodeId: "1", trigger: "click", action: "none", if: { variable: "x", op: "~", value: 1 } }],
      }),
    ).toThrow();
  });
});
