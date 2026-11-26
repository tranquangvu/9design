import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PORT } from "@9design/shared";

/** Root of all local data. Override with NINEDESIGN_HOME (useful for tests). */
export const HOME = process.env.NINEDESIGN_HOME ?? join(homedir(), ".9design");
const CONFIG_PATH = join(HOME, "config.json");

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface Config {
  /** Pairing token the plugin must present. Generated on first run. */
  token: string;
  /** Anthropic API key entered from the plugin. ANTHROPIC_API_KEY env wins if set. */
  apiKey?: string;
  model: string;
  effort: Effort;
  port: number;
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

export function resolveApiKey(config: Config): string | undefined {
  return process.env.ANTHROPIC_API_KEY || config.apiKey || undefined;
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
