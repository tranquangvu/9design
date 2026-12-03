import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import type { CliProviderId, CliStatus, Effort, ModelInfo, Usage } from "@9design/shared";
import { launchSpec } from "./launcher";

/**
 * Agent CLIs the user installed and signed in to themselves (Claude Code,
 * Codex, Gemini CLI), run headless for one chat turn. Shared rules (see
 * AGENTS.md): never read their credentials, run the unmodified binary with
 * public flags, give it no built-in tools, only our MCP server with a
 * per-turn token.
 */

export const MCP_SERVER_NAME = "9design";

export interface CliTurnParams {
  cwd: string;
  /** Fresh private directory for this turn's files; deleted afterwards. */
  runDir: string;
  systemPrompt: string;
  /** MCP endpoint and the per-turn bearer token (absent: a tool-less turn). */
  mcp?: { url: string; token: string };
  /** The CLI's own session/thread id from an earlier turn, to resume. */
  resumeId?: string;
  /** Undefined = the CLI's default model. */
  model?: string;
  /** Reasoning effort the user chose for this model (drivers with a public flag for it). */
  effort?: Effort;
  prompt: string;
  signal: AbortSignal;
  onText(delta: string): void;
  /** Raw Anthropic-format stream events (tool input as it streams), for drivers that have them. */
  onStreamEvent?(event: unknown): void;
}

export interface CliTurnResult {
  stopReason: string;
  usage: Usage;
  /** Session/thread id to resume next time (once the CLI confirmed it exists). */
  sessionId?: string;
  error?: string;
}

export interface CliDriver {
  id: CliProviderId;
  label: string;
  binNames: string[];
  /** Env var that points at a specific binary (tests, unusual installs). */
  binEnv: string;
  installHint: string;
  loginHint: string;
  models: ModelInfo[];
  probe(bin: string): Promise<CliStatus>;
  run(bin: string, params: CliTurnParams): Promise<CliTurnResult>;
}

/** Where CLIs usually live. launchd agents get a minimal PATH, so look beyond it. */
export async function findBinary(driver: Pick<CliDriver, "binNames" | "binEnv">): Promise<string | undefined> {
  const fromEnv = process.env[driver.binEnv];
  const dirs = [
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean),
    join(homedir(), ".local", "bin"),
    join(homedir(), ".claude", "local"),
    join(homedir(), ".npm-global", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  const candidates = fromEnv ? [fromEnv] : dirs.flatMap((d) => driver.binNames.map((n) => join(d, n)));
  for (const path of candidates) {
    try {
      await access(path, process.platform === "win32" ? constants.F_OK : constants.X_OK);
      return path;
    } catch {
      // keep looking
    }
  }
  return undefined;
}

export function runQuiet(
  bin: string,
  args: string[],
  timeoutMs = 10_000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    void launchSpec(bin).then(({ file, prefix }) =>
      execFile(
        file,
        [...prefix, ...args],
        { timeout: timeoutMs, maxBuffer: 1024 * 1024, env: childEnv() },
        (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout), stderr: String(stderr) }),
      ),
    );
  });
}

export async function probeVersion(bin: string): Promise<CliStatus> {
  const v = await runQuiet(bin, ["--version"]);
  if (!v.ok) return { installed: false, loggedIn: false, error: `\`--version\` failed: ${clip(v.stderr)}` };
  const version = /\d+\.\d+[\w.+-]*/.exec(v.stdout)?.[0] ?? v.stdout.trim().split(/\s+/)[0];
  return { installed: true, loggedIn: false, ...(version ? { version } : {}) };
}

/**
 * Spawn a CLI, write stdin, and feed each stdout line (JSONL) to onLine.
 * Abort kills the process.
 */
export async function spawnJsonl(
  bin: string,
  args: string[],
  opts: { cwd: string; env?: NodeJS.ProcessEnv; stdin?: string; signal: AbortSignal; onLine(value: unknown): void },
): Promise<{ code: number | null; stderr: string; aborted: boolean; spawnError?: string }> {
  const { file, prefix } = await launchSpec(bin);
  return new Promise((resolve) => {
    const child = spawn(file, [...prefix, ...args], {
      cwd: opts.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: opts.env ?? childEnv(),
    });
    let stderr = "";
    let aborted = false;
    let spawnError: string | undefined;
    const onAbort = () => {
      aborted = true;
      child.kill("SIGTERM");
    };
    if (opts.signal.aborted) onAbort();
    opts.signal.addEventListener("abort", onAbort, { once: true });
    child.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-4000);
    });
    child.on("error", (err) => {
      spawnError = err.message;
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.startsWith("{")) return;
      try {
        opts.onLine(JSON.parse(line));
      } catch {
        // not JSON: ignore (some CLIs print banners)
      }
    });
    child.on("close", (code) => {
      opts.signal.removeEventListener("abort", onAbort);
      resolve({ code, stderr, aborted, ...(spawnError ? { spawnError } : {}) });
    });
    child.stdin.on("error", () => {}); // the child may exit before reading
    child.stdin.end(opts.stdin ?? "");
  });
}

/**
 * The user's environment minus API keys the companion may hold: CLI
 * providers are meant to run on the user's own plan, and our keys must not
 * leak into another process.
 */
export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { ...process.env, ...extra };
  for (const k of [
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "NINEDESIGN_COMPATIBLE_API_KEY",
  ]) {
    if (!(k in extra)) delete env[k];
  }
  return env;
}

/** Common failure text for a run that ended without a final result event. */
export function noResultError(label: string, code: number | null, stderr: string): string {
  return `${label} exited (code ${code}) without a result${stderr.trim() ? `: ${clip(stderr)}` : ""}`;
}

export function loginError(label: string, hint: string, text: string): string | undefined {
  return /not (logged|signed) in|log ?in required|please (run )?\/?login|unauthori[sz]ed|authenticat/i.test(text)
    ? `${label} is not signed in. ${hint} (${clip(text)})`
    : undefined;
}

export const clip = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 300);
export const DEFAULT_MODEL: ModelInfo = { id: "default", label: "Default", note: "the CLI's own default" };
