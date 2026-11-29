import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_PORT, PHOTO_PROVIDERS, type ApiProviderId, type ModelRef, type PhotoProvider } from "@9design/shared";
import { CLAUDE_ALIASES } from "./providers/claude-models";
import { deleteKeychain, readKeychain, writeKeychain } from "./secrets";

/** Root of all local data. Override with NINEDESIGN_HOME (useful for tests). */
export const HOME = process.env.NINEDESIGN_HOME ?? join(homedir(), ".9design");
const CONFIG_PATH = join(HOME, "config.json");

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface Config {
  /** Pairing token the plugin must present. Generated on first run. */
  token: string;
  /** Fallback storage for the Anthropic key when no OS keychain is available. */
  apiKey?: string;
  /** Fallback storage for other API keys (no keychain), by provider. */
  apiKeys?: Partial<Record<ApiProviderId, string>>;
  /** Base URL of the OpenAI-compatible endpoint, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1 */
  compatibleBaseUrl?: string;
  /** Default model for prompts that don't pick one. */
  defaultModel?: ModelRef;
  /** Legacy (v0.4): default Anthropic model, still used as the Anthropic default. */
  model: string;
  effort: Effort;
  port: number;
  /** Review every new design (fresh-context reviewer, then fixes). Default on. */
  autoReview?: boolean;
  /** Plans for new screens and flows wait for the user's approval before they are built. Default on. */
  approvePlans?: boolean;
  /** Monthly budget for API spend in US dollars (Claude API models); turns stop when it is reached. */
  budgetUsd?: number;
  /** Model for reviews and routine jobs. */
  fastModel?: ModelRef;
  /** Fallback storage for the Figma token (no keychain). */
  figmaToken?: string;
  /** Fallback storage for photo service keys (no keychain). */
  photoKeys?: Partial<Record<PhotoProvider, string>>;
  /** Compact a conversation at this many tokens of context even when the model's window allows more (compaction.ts). 0 never compacts. */
  compactAtTokens?: number;
  /** Keep the reference library fresh in the background (a weekly walk of the reference sites' listing pages). Default on. */
  referenceSync?: boolean;
  /** Legacy (v0.4), migrated to defaultModel on load. */
  engine?: "api" | "claude-code";
  claudeCodeModel?: string;
}

const DEFAULTS: Omit<Config, "token"> = {
  model: "claude-opus-5-5",
  effort: "high",
  port: DEFAULT_PORT,
};

export async function loadConfig(): Promise<Config> {
  await mkdir(HOME, { recursive: true, mode: 0o700 });
  let stored: Partial<Config> = {};
  try {
    stored = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch {
    // first run or unreadable — regenerate below
  }
  const config: Config = {
    ...DEFAULTS,
    ...stored,
    token: stored.token ?? randomBytes(16).toString("base64url"),
  };
  if (process.env.NINEDESIGN_PORT) config.port = Number(process.env.NINEDESIGN_PORT);
  const migrated = migrateEngine(config) || migrateClaudeAlias(config);
  if (!stored.token || migrated) await saveConfig(config);
  return config;
}

/** v0.4 "engine" setting → defaultModel. */
/** Claude Code models were saved as aliases ("opus") before the picker named exact models. */
function migrateClaudeAlias(config: Config): boolean {
  const ref = config.defaultModel;
  const full = ref?.provider === "claude-code" ? CLAUDE_ALIASES[ref.model] : undefined;
  if (!ref || !full) return false;
  config.defaultModel = { ...ref, model: full };
  return true;
}

function migrateEngine(config: Config): boolean {
  if (!config.engine) return false;
  if (!config.defaultModel) {
    config.defaultModel =
      config.engine === "claude-code"
        ? { provider: "claude-code", model: config.claudeCodeModel ?? "default" }
        : { provider: "anthropic", model: config.model };
  }
  delete config.engine;
  delete config.claudeCodeModel;
  return true;
}

export async function saveConfig(config: Config): Promise<void> {
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  await chmod(CONFIG_PATH, 0o600); // tighten perms if the file already existed
}

/** Environment variables that override stored keys. */
const KEY_ENV: Record<ApiProviderId, string[]> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  gemini: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  compatible: ["NINEDESIGN_COMPATIBLE_API_KEY"],
};
const account = (p: ApiProviderId) => `${p}-api-key`;

/** Env var wins, then the OS keychain, then the fallback config file. */
export async function resolveKey(config: Config, provider: ApiProviderId): Promise<string | undefined> {
  for (const name of KEY_ENV[provider]) if (process.env[name]) return process.env[name];
  const stored = (await readKeychain(account(provider))) || config.apiKeys?.[provider];
  if (stored) return stored;
  return provider === "anthropic" ? config.apiKey || undefined : undefined;
}

export const resolveApiKey = (config: Config) => resolveKey(config, "anthropic");

/** Store a key in the keychain when possible, otherwise in config.json (0600). */
export async function storeKey(config: Config, provider: ApiProviderId, key: string): Promise<"keychain" | "file"> {
  const inKeychain = await writeKeychain(account(provider), key);
  config.apiKeys ??= {};
  if (inKeychain) delete config.apiKeys[provider];
  else config.apiKeys[provider] = key;
  if (provider === "anthropic") delete config.apiKey;
  if (!Object.keys(config.apiKeys).length) delete config.apiKeys;
  await saveConfig(config);
  return inKeychain ? "keychain" : "file";
}

export async function removeKey(config: Config, provider: ApiProviderId): Promise<void> {
  await deleteKeychain(account(provider));
  if (config.apiKeys) delete config.apiKeys[provider];
  if (provider === "anthropic") delete config.apiKey;
  if (provider === "compatible") delete config.compatibleBaseUrl;
  await saveConfig(config);
}

/** Figma personal access token (comments): env, then keychain, then config.json. */
export async function resolveFigmaToken(config: Config): Promise<string | undefined> {
  return process.env.NINEDESIGN_FIGMA_TOKEN || (await readKeychain("figma-token")) || config.figmaToken || undefined;
}

export async function storeFigmaToken(config: Config, token: string | null): Promise<void> {
  if (token === null) {
    await deleteKeychain("figma-token");
    config.figmaToken = undefined;
  } else if (await writeKeychain("figma-token", token)) config.figmaToken = undefined;
  else config.figmaToken = token;
  await saveConfig(config);
}

const PHOTO_ENV: Record<PhotoProvider, string> = {
  unsplash: "NINEDESIGN_UNSPLASH_KEY",
  pexels: "NINEDESIGN_PEXELS_KEY",
};
const photoAccount = (p: PhotoProvider) => `${p}-photo-key`;

/** Photo service keys: env var, then the keychain, then config.json. */
export async function resolvePhotoKeys(config: Config): Promise<Partial<Record<PhotoProvider, string>>> {
  const out: Partial<Record<PhotoProvider, string>> = {};
  for (const p of PHOTO_PROVIDERS) {
    const key = process.env[PHOTO_ENV[p]] || (await readKeychain(photoAccount(p))) || config.photoKeys?.[p];
    if (key) out[p] = key;
  }
  return out;
}

export async function storePhotoKey(config: Config, provider: PhotoProvider, key: string): Promise<void> {
  const inKeychain = await writeKeychain(photoAccount(provider), key);
  config.photoKeys ??= {};
  if (inKeychain) delete config.photoKeys[provider];
  else config.photoKeys[provider] = key;
  if (!Object.keys(config.photoKeys).length) delete config.photoKeys;
  await saveConfig(config);
}

export async function removePhotoKey(config: Config, provider: PhotoProvider): Promise<void> {
  await deleteKeychain(photoAccount(provider));
  if (config.photoKeys) delete config.photoKeys[provider];
  if (config.photoKeys && !Object.keys(config.photoKeys).length) delete config.photoKeys;
  await saveConfig(config);
}

/** One-time move of a key saved by older versions from config.json into the keychain. */
export async function migrateApiKey(config: Config): Promise<void> {
  if (config.apiKey && (await writeKeychain(account("anthropic"), config.apiKey))) {
    delete config.apiKey;
    await saveConfig(config);
  }
}

/** Write a text file inside the data dir with private permissions. */
export async function writePrivate(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, text, { mode: 0o600 });
}

/** Read an optional text file (instructions / project brief). Missing → undefined. */
export async function readOptional(path: string): Promise<string | undefined> {
  try {
    const text = (await readFile(path, "utf8")).trim();
    return text || undefined;
  } catch {
    return undefined;
  }
}
