import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_PORT, type Engine } from "@9design/shared";
import { readKeychain, writeKeychain } from "./secrets";

/** Root of all local data. Override with NINEDESIGN_HOME (useful for tests). */
export const HOME = process.env.NINEDESIGN_HOME ?? join(homedir(), ".9design");
const CONFIG_PATH = join(HOME, "config.json");

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface Config {
  /** Pairing token the plugin must present. Generated on first run. */
  token: string;
  /** Fallback storage for the API key when no OS keychain is available. */
  apiKey?: string;
  model: string;
  effort: Effort;
  port: number;
  /** Who answers chats in the plugin. Unset: API key if there is one, else Claude Code. */
  engine?: Engine;
  /** Model for the claude-code engine (e.g. "opus", "sonnet"). Unset: Claude Code's own default. */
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
  if (!stored.token) await saveConfig(config);
  return config;
}

export async function saveConfig(config: Config): Promise<void> {
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  await chmod(CONFIG_PATH, 0o600); // tighten perms if the file already existed
}

/** Env var wins, then the OS keychain, then the legacy/fallback config file. */
export async function resolveApiKey(config: Config): Promise<string | undefined> {
  return process.env.ANTHROPIC_API_KEY || (await readKeychain()) || config.apiKey || undefined;
}

/** Store the key in the keychain when possible, otherwise in config.json (0600). */
export async function storeApiKey(config: Config, key: string): Promise<"keychain" | "file"> {
  if (await writeKeychain(key)) {
    delete config.apiKey;
    await saveConfig(config);
    return "keychain";
  }
  config.apiKey = key;
  await saveConfig(config);
  return "file";
}

/** One-time move of a key saved by older versions from config.json into the keychain. */
export async function migrateApiKey(config: Config): Promise<void> {
  if (config.apiKey && (await writeKeychain(config.apiKey))) {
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
