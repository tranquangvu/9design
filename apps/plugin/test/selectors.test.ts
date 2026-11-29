import { describe, expect, it } from "vitest";
import type { ProviderInfo } from "@9design/shared";
import { usableModel } from "../src/ui/store/selectors";

const provider = (id: string, ready: boolean, defaultModel: string) =>
  ({ id, ready, defaultModel, label: id, kind: "api", status: "", models: [], customModels: false }) as ProviderInfo;

describe("the model a prompt goes to", () => {
  const providers = [
    provider("anthropic", false, "claude-opus"),
    provider("claude-code", true, "default"),
    provider("openai", true, "gpt-5"),
  ];

  it("keeps the chosen model while its provider is ready", () => {
    expect(usableModel(providers, { provider: "openai", model: "gpt-5-mini" }, null)).toEqual({
      provider: "openai",
      model: "gpt-5-mini",
    });
  });

  it("never keeps or restores a model whose provider cannot answer", () => {
    // The key was removed: the saved default is no better, so the first ready provider is used.
    const removed = { provider: "anthropic" as const, model: "claude-opus" };
    expect(usableModel(providers, removed, removed)).toEqual({ provider: "claude-code", model: "default" });
    expect(usableModel(providers, removed, { provider: "openai", model: "gpt-5" })).toEqual({
      provider: "openai",
      model: "gpt-5",
    });
  });

  it("has no model when nothing is set up", () => {
    expect(usableModel([provider("anthropic", false, "claude-opus")], null, null)).toBeNull();
  });
});
