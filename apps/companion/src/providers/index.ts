import {
  API_PROVIDERS,
  CLI_PROVIDERS,
  MODEL_ID,
  isApiProvider,
  type ApiProviderId,
  type CliProviderId,
  type CliStatus,
  type ModelInfo,
  type ModelRef,
  type ProviderId,
  type ProviderInfo,
} from "@9design/shared";
import { claudeCode } from "../cli/claude-code";
import { codex } from "../cli/codex";
import { findBinary, type CliDriver } from "../cli/common";
import { removeKey, resolveKey, saveConfig, storeKey, type Config } from "../config";
import {
  ANTHROPIC_MODELS,
  anthropicContextWindow,
  listAnthropicModels,
  runAnthropicTurn,
  verifyAnthropicKey,
} from "./anthropic";
import { rememberClaudeModels } from "./claude-models";
import { listGeminiModels, runGeminiTurn } from "./gemini";
import { listOpenAIModels, runCompatibleTurn, runOpenAITurn } from "./openai";
import { tuneProviders } from "../model-tuning";
import type { ApiAdapter } from "./types";

export const API_ADAPTERS: Record<ApiProviderId, ApiAdapter> = {
  anthropic: runAnthropicTurn,
  openai: runOpenAITurn,
  gemini: runGeminiTurn,
  compatible: runCompatibleTurn,
};

export const CLI_DRIVERS: Record<CliProviderId, CliDriver> = {
  "claude-code": claudeCode,
  codex,
};

const API_LABELS: Record<ApiProviderId, string> = {
  anthropic: "Anthropic API",
  openai: "OpenAI API",
  gemini: "Gemini API",
  compatible: "OpenAI-compatible",
};

export const providerLabel = (id: ProviderId) => (isApiProvider(id) ? API_LABELS[id] : CLI_DRIVERS[id].label);

const CLI_TTL_MS = 60_000;
const MODELS_TTL_MS = 10 * 60_000;
const WINDOW_TTL_MS = 24 * 60 * 60_000;

/**
 * What the user can run right now: API providers with a key, CLIs that are
 * installed and signed in, and their models. Shared by all plugin connections.
 */
export class Catalog {
  private cli = new Map<CliProviderId, CliEntry>();
  private probing = new Map<CliProviderId, Promise<CliEntry>>();
  private models = new Map<ApiProviderId, ModelCache>();
  /** Context windows by "provider:model": what the provider reports, and what a refused request taught us. */
  private windows = new Map<string, { at: number; tokens?: number }>();
  private overflowed = new Map<string, number>();

  constructor(private config: Config) {}

  async list(force = false): Promise<ProviderInfo[]> {
    // API key checks and CLI probes are independent: one wait for all of them.
    const [api, cli] = await Promise.all([
      Promise.all(API_PROVIDERS.map((id) => this.apiInfo(id, force))),
      Promise.all(CLI_PROVIDERS.map((id) => this.cliInfo(id, force))),
    ]);
    return tuneProviders(this.config, [...api, ...cli]);
  }

  /** The saved default if usable, else the first ready provider's default. */
  defaultModel(providers: ProviderInfo[]): ModelRef | null {
    const saved = this.config.defaultModel;
    if (saved && providers.some((p) => p.id === saved.provider && p.ready)) return saved;
    const first = providers.find((p) => p.ready);
    return first ? { provider: first.id, model: first.defaultModel } : null;
  }

  async setDefault(ref: ModelRef) {
    this.checkRef(ref);
    this.config.defaultModel = { provider: ref.provider, model: ref.model };
    await saveConfig(this.config);
  }

  checkRef(ref: ModelRef) {
    if (!ref || ![...API_PROVIDERS, ...CLI_PROVIDERS].includes(ref.provider as never))
      throw new Error("Unknown provider");
    if (typeof ref.model !== "string" || !MODEL_ID.test(ref.model)) throw new Error("Invalid model id");
  }

  /**
   * How many input tokens an API model accepts, or undefined when nobody says: Anthropic and Gemini
   * report it per model, some OpenAI-compatible endpoints list it, OpenAI does not. A request the
   * provider refused as too long (`noteOverflow`) lowers it for the rest of this run.
   */
  async contextWindow(ref: ModelRef): Promise<number | undefined> {
    if (!isApiProvider(ref.provider)) return undefined;
    const key = `${ref.provider}:${ref.model}`;
    const learned = this.overflowed.get(key);
    const reported = await this.reportedWindow(ref.provider, ref.model, key).catch(() => undefined);
    return learned && reported ? Math.min(learned, reported) : (learned ?? reported);
  }

  /** A thread of this size was the last that fit: the model's window is about that, whatever was reported. */
  noteOverflow(ref: ModelRef, fittingTokens: number | undefined) {
    if (fittingTokens && fittingTokens > 0) this.overflowed.set(`${ref.provider}:${ref.model}`, fittingTokens);
  }

  private async reportedWindow(id: ApiProviderId, model: string, key: string): Promise<number | undefined> {
    const apiKey = (await resolveKey(this.config, id)) ?? "";
    if (id !== "anthropic") {
      if (id === "compatible" ? !this.config.compatibleBaseUrl : !apiKey) return undefined;
      return (await this.apiModels(id, apiKey, false)).models.find((m) => m.id === model)?.contextWindow;
    }
    const hit = this.windows.get(key);
    if (hit && Date.now() - hit.at < WINDOW_TTL_MS) return hit.tokens;
    if (!apiKey) return undefined;
    let tokens: number | undefined;
    let at = Date.now();
    try {
      tokens = await anthropicContextWindow(apiKey, model, process.env.ANTHROPIC_BASE_URL);
    } catch {
      at -= WINDOW_TTL_MS - MODELS_TTL_MS; // could not ask (offline, a custom id): try again in ten minutes
    }
    this.windows.set(key, { at, ...(tokens ? { tokens } : {}) });
    return tokens;
  }

  /** Binary and status of a CLI provider. */
  async cliState(id: CliProviderId, force = false): Promise<CliEntry> {
    const hit = this.cli.get(id);
    if (!force && hit && Date.now() - hit.at < CLI_TTL_MS) return hit;

    // Callers that arrive while a probe runs (every plugin on connect, a prompt) share it: each
    // probe spawns the CLI's status commands.
    const running = this.probing.get(id);
    if (running) return running;

    const probe = this.probeCli(id).finally(() => this.probing.delete(id));
    this.probing.set(id, probe);
    return probe;
  }

  private async probeCli(id: CliProviderId): Promise<CliEntry> {
    const driver = CLI_DRIVERS[id];
    const bin = await findBinary(driver);
    const status: CliStatus = bin ? await driver.probe(bin) : { installed: false, loggedIn: false };
    const entry: CliEntry = { at: Date.now(), status, ...(bin ? { bin } : {}) };
    this.cli.set(id, entry);
    return entry;
  }

  /** Why a provider can't run, or "" if it can. */
  async problem(id: ProviderId): Promise<string> {
    if (isApiProvider(id)) {
      if (id === "compatible" && !this.config.compatibleBaseUrl)
        return "Set up the OpenAI-compatible endpoint first (Project → Models).";
      if (id !== "compatible" && !(await resolveKey(this.config, id)))
        return `No ${API_LABELS[id]} key saved (Project → Models).`;
      return "";
    }
    const driver = CLI_DRIVERS[id];
    let { status } = await this.cliState(id);
    if (!status.installed || !status.loggedIn) status = (await this.cliState(id, true)).status; // re-check before failing
    if (!status.installed) return `${driver.label} is not installed. ${driver.installHint}, then press Refresh.`;
    if (!status.loggedIn)
      return status.error ?? `${driver.label} is not signed in. ${driver.loginHint} Then press Refresh.`;
    return "";
  }

  /** Verify a key with a cheap call (listing models), then store it. */
  async saveKey(id: ApiProviderId, key: string, baseUrl?: string): Promise<"keychain" | "file"> {
    const trimmed = key.trim();
    if (id === "compatible") {
      const url = normalizeBaseUrl(baseUrl);
      const models = await listOpenAIModels(trimmed, url, false);
      this.config.compatibleBaseUrl = url;
      this.models.set(id, { at: Date.now(), models });
    } else if (!trimmed) {
      throw new Error("Enter a key.");
    } else if (id === "anthropic") {
      await verifyAnthropicKey(trimmed, this.config.model, process.env.ANTHROPIC_BASE_URL);
    } else {
      const models =
        id === "openai"
          ? await listOpenAIModels(trimmed, process.env.OPENAI_BASE_URL, true)
          : await listGeminiModels(trimmed);
      this.models.set(id, { at: Date.now(), models });
    }
    if (id === "compatible" && !trimmed) {
      await saveConfig(this.config); // keyless local server (Ollama, LM Studio)
      return "file";
    }
    return storeKey(this.config, id, trimmed);
  }

  async removeKey(id: ApiProviderId) {
    await removeKey(this.config, id);
    this.models.delete(id);
    if (this.config.defaultModel?.provider === id) {
      delete this.config.defaultModel;
      await saveConfig(this.config);
    }
  }

  private async apiInfo(id: ApiProviderId, force: boolean): Promise<ProviderInfo> {
    const key = await resolveKey(this.config, id);
    const ready = id === "compatible" ? !!this.config.compatibleBaseUrl : !!key;
    const base = { id, label: API_LABELS[id], kind: "api" as const, ready, customModels: true };
    if (id === "anthropic") {
      // With a key, the models the API lists (new ones included); without one, or if listing fails, the built-in list.
      const live = ready ? await this.apiModels(id, key ?? "", force) : null;
      const models = live?.models.length ? live.models : ANTHROPIC_MODELS;
      return {
        ...base,
        status: !ready
          ? "No key"
          : live?.error
            ? "Key saved · couldn't list models"
            : `Key saved · ${models.length} models`,
        models,
        defaultModel: this.config.model,
      };
    }
    let models: ModelInfo[] = [];
    let error: string | undefined;
    if (ready) ({ models, error } = await this.apiModels(id, key ?? "", force));
    const status = !ready
      ? id === "compatible"
        ? "Not set up"
        : "No key"
      : error
        ? `Key saved · couldn't list models`
        : `Key saved · ${models.length} models`;
    return {
      ...base,
      status:
        id === "compatible" && ready
          ? `${this.config.compatibleBaseUrl}${error ? " · couldn't list models" : ""}`
          : status,
      models,
      defaultModel: models[0]?.id ?? "",
      ...(id === "compatible" && this.config.compatibleBaseUrl ? { baseUrl: this.config.compatibleBaseUrl } : {}),
    };
  }

  private async apiModels(id: ApiProviderId, key: string, force: boolean): Promise<ModelCache> {
    const hit = this.models.get(id);
    if (!force && hit && Date.now() - hit.at < MODELS_TTL_MS) return hit;
    try {
      const models =
        id === "anthropic"
          ? await listAnthropicModels(key, process.env.ANTHROPIC_BASE_URL)
          : id === "gemini"
            ? await listGeminiModels(key)
            : await listOpenAIModels(
                key,
                id === "compatible" ? this.config.compatibleBaseUrl : process.env.OPENAI_BASE_URL,
                id === "openai",
              );
      const entry: ModelCache = { at: Date.now(), models };
      this.models.set(id, entry);
      // Replies name a listed model by the API's own display name, also on Claude Code.
      if (id === "anthropic") rememberClaudeModels(models);
      return entry;
    } catch (err) {
      // Keep the provider usable with a typed model id; retry the list in a minute.
      const entry = {
        at: Date.now() - MODELS_TTL_MS + 60_000,
        models: hit?.models ?? [],
        error: err instanceof Error ? err.message : String(err),
      };
      this.models.set(id, entry);
      return entry;
    }
  }

  /**
   * The picker's list for a CLI. Claude Code's aliases follow the newest models by themselves; with an
   * Anthropic key, the exact models the API lists come after them (Claude Code takes the same ids). Claude
   * Code's own sign-in is never used to list them: 9design does not touch a CLI's credentials.
   */
  private async cliModels(id: CliProviderId, force: boolean): Promise<ModelInfo[]> {
    const driver = CLI_DRIVERS[id];
    if (id !== "claude-code") return driver.models;
    const key = await resolveKey(this.config, "anthropic");
    if (!key) return driver.models;
    const live = await this.apiModels("anthropic", key, force);
    const known = new Set(driver.models.map((m) => m.id));
    return [...driver.models, ...live.models.filter((m) => !known.has(m.id))];
  }

  private async cliInfo(id: CliProviderId, force: boolean): Promise<ProviderInfo> {
    const driver = CLI_DRIVERS[id];
    const { status } = await this.cliState(id, force);
    const text = !status.installed
      ? "Not installed"
      : !status.loggedIn
        ? "Not signed in"
        : `Signed in${status.plan ? ` · ${status.plan}` : ""}${status.version ? ` · v${status.version}` : ""}`;
    return {
      id,
      label: driver.label,
      kind: "cli",
      ready: status.installed && status.loggedIn,
      status: text,
      models: await this.cliModels(id, force),
      defaultModel: "default",
      customModels: true,
      cli: status,
    };
  }
}

interface CliEntry {
  at: number;
  bin?: string;
  status: CliStatus;
}

interface ModelCache {
  at: number;
  models: ModelInfo[];
  error?: string;
}

/** Accept "https://host/v1", "http://localhost:11434/v1" (local servers), trailing slashes trimmed. */
export function normalizeBaseUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter the endpoint's base URL, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("The base URL must start with https:// or http://");
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Use https:// for remote endpoints (http:// is only allowed for localhost).");
  }
  if (url.username || url.password) throw new Error("Put credentials in the API key field, not in the URL.");
  return value;
}
