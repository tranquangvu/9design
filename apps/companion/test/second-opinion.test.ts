import type { ProviderInfo } from "@9design/shared";
import { describe, expect, it } from "vitest";
import { pickSecondOpinion } from "../src/server/second-opinion";

const provider = (id: ProviderInfo["id"], ready: boolean, models: string[], extra: Partial<ProviderInfo> = {}) =>
  ({
    id,
    label: id,
    kind: id === "claude-code" || id === "codex" ? "cli" : "api",
    ready,
    status: "",
    models: models.map((m) => ({ id: m, label: m })),
    defaultModel: models[0]!,
    customModels: id !== "claude-code" && id !== "codex",
    ...extra,
  }) as ProviderInfo;

const providers = [
  provider("anthropic", true, ["claude-opus-5-5", "claude-sonnet-5-5"]),
  provider("openai", true, ["gpt-5.5", "gpt-5.5-mini"]),
  provider("gemini", false, ["gemini-3-pro"]),
  provider("claude-code", true, ["default", "opus", "sonnet"]),
  provider("codex", true, ["default"]),
];

describe("second opinion", () => {
  it("asks another vendor than the one that drew", () => {
    expect(pickSecondOpinion(providers, { provider: "claude-code", model: "opus" })).toEqual({
      provider: "openai",
      model: "gpt-5.5",
    });
    expect(pickSecondOpinion(providers, { provider: "openai", model: "gpt-5.5" })).toEqual({
      provider: "anthropic",
      model: "claude-opus-5-5",
    });
  });

  it("takes the model the user names, and only ready ones", () => {
    // An exact model id wins; words find a model by part of its name.
    expect(pickSecondOpinion(providers, null, "sonnet")).toEqual({ provider: "claude-code", model: "sonnet" });
    expect(pickSecondOpinion(providers, null, "claude-sonnet")).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
    });
    expect(pickSecondOpinion(providers, null, "codex")).toEqual({ provider: "codex", model: "default" });
    expect(pickSecondOpinion(providers, null, "gpt-5.5-mini")).toEqual({ provider: "openai", model: "gpt-5.5-mini" });
    expect(pickSecondOpinion(providers, null, "gpt-6")).toEqual({ provider: "openai", model: "gpt-6" });
    expect(pickSecondOpinion(providers, null, "gemini")).toBeNull();
  });

  it("falls back to another model of the same vendor, and to nothing", () => {
    const onlyClaude = [provider("claude-code", true, ["default", "opus", "sonnet"])];
    expect(pickSecondOpinion(onlyClaude, { provider: "claude-code", model: "opus" })).toEqual({
      provider: "claude-code",
      model: "sonnet",
    });
    expect(
      pickSecondOpinion([provider("codex", true, ["default"])], { provider: "codex", model: "default" }),
    ).toBeNull();
  });
});
