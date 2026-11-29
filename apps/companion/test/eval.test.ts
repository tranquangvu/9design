import { describe, expect, it } from "vitest";
import { summary } from "../src/eval";

describe("eval summary", () => {
  it("averages scores and compares with the previous run", () => {
    const base = { prompt: "p", turns: 3, tools: 10, tokens: 1000, costUsd: 0.5, seconds: 60 };
    const now = [
      { ...base, id: "a", score: 24, maxScore: 32, disposition: "ship", openIssues: ["P3 x"] },
      { ...base, id: "b", score: 16, maxScore: 32, disposition: "fix", openIssues: ["P1 y", "P2 z"] },
      { ...base, id: "c", error: "nothing was drawn" },
    ];
    const before = [
      { ...base, id: "a", score: 16, maxScore: 32 },
      { ...base, id: "b", score: 16, maxScore: 32 },
    ];
    const md = summary(now, before, { provider: "anthropic", model: "claude-opus-5-5" });
    expect(md).toContain("Average score: 63% (previous run 50%, +13)");
    expect(md).toContain("| a | 75% (+25) | ship | 0 |");
    expect(md).toContain("| b | 50% (+0) | fix | 2 |");
    expect(md).toContain("error: nothing was drawn");
  });
});
