import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codexArgs } from "../src/cli/codex";
import type { Config } from "../src/config";
import { closest, effortFor, evalScores, setModelEffort } from "../src/model-tuning";

const config = (extra: Partial<Config> = {}) =>
  ({ token: "t", model: "m", effort: "high", port: 0, ...extra }) as Config;

describe("model tuning", () => {
  it("uses the effort chosen for a model, within what its provider takes", () => {
    const c = config();
    setModelEffort(c, { provider: "anthropic", model: "claude-opus-5-5" }, "max");
    setModelEffort(c, { provider: "codex", model: "default" }, "low");
    expect(effortFor(c, { provider: "anthropic", model: "claude-opus-5-5" })).toBe("max");
    expect(effortFor(c, { provider: "anthropic", model: "claude-sonnet-5-5" })).toBe("high");
    expect(effortFor(c, { provider: "codex", model: "default" })).toBe("low");
    // Gemini and Codex keep their own default unless chosen; Claude Code has no effort here.
    expect(effortFor(c, { provider: "gemini", model: "gemini-3-pro" })).toBeUndefined();
    expect(effortFor(c, { provider: "claude-code", model: "opus" })).toBeUndefined();
    // The global effort maps down to what OpenAI takes.
    expect(effortFor(config({ effort: "max" }), { provider: "openai", model: "gpt-5.5" })).toBe("high");
    expect(closest(["low", "high"], "medium")).toBe("low");

    expect(() => setModelEffort(c, { provider: "gemini", model: "x" }, "medium")).toThrow(/does not take/);
    setModelEffort(c, { provider: "anthropic", model: "claude-opus-5-5" }, null);
    setModelEffort(c, { provider: "codex", model: "default" }, null);
    expect(c.modelEffort).toBeUndefined();
  });

  it("passes a chosen effort to Codex with its public config flag", () => {
    const args = codexArgs({ systemPrompt: "s", effort: "low" });
    expect(args.join(" ")).toContain('-c model_reasoning_effort="low"');
    expect(codexArgs({ systemPrompt: "s" }).join(" ")).not.toContain("model_reasoning_effort");
  });

  it("scores each model by its newest eval run", async () => {
    const root = mkdtempSync(join(tmpdir(), "evals-"));
    const run = (stamp: string, model: unknown, results: unknown[]) => {
      mkdirSync(join(root, stamp));
      writeFileSync(join(root, stamp, "results.json"), JSON.stringify({ model, results }));
    };
    run("2026-01-01T00-00-00", { provider: "openai", model: "gpt-5.5" }, [{ score: 2, maxScore: 10 }]);
    run("2026-02-01T00-00-00", { provider: "openai", model: "gpt-5.5" }, [
      { score: 8, maxScore: 10 },
      { score: 6, maxScore: 10 },
      { error: "x" },
    ]);
    run("2026-02-02T00-00-00", { provider: "anthropic", model: "claude-opus-5-5" }, [{ score: 9, maxScore: 10 }]);
    const scores = await evalScores(root);
    expect(Object.fromEntries(scores)).toEqual({ "openai/gpt-5.5": 70, "anthropic/claude-opus-5-5": 90 });
  });
});
