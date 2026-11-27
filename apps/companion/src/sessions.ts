import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { isApiProvider, type HistoryItem, type ModelRef, type ProviderId, type SessionSummary, type Flow } from "@9design/shared";
import { HOME } from "./config";

/**
 * Sessions live at ~/.9design/projects/<projectId>/sessions/<sessionId>.json
 * (mirrors how Claude Code keeps per-project sessions under ~/.claude/projects).
 *
 * A session can mix models: every prompt may pick another one.
 *  - `log` is the provider-neutral conversation (what the chat shows).
 *  - `threads` hold each model's native state: the verbatim API transcript
 *    for API providers (append-only, keeps caching and reasoning valid), or
 *    the CLI's own session id. One thread per provider+model for APIs and per
 *    CLI (CLIs can switch models inside their own session).
 *  - When a thread missed turns that other models answered, the next prompt
 *    carries a recap of those turns (`threadRecap`).
 */

export interface Thread {
  provider: ProviderId;
  model: string;
  /** API providers: native transcript. */
  messages: unknown[];
  /** CLI providers: the CLI's session/thread id. */
  cliSessionId?: string;
  /** How much of `log` this thread has seen. */
  logIndex: number;
}

export interface Session extends SessionSummary {
  projectId: string;
  log: HistoryItem[];
  threads: Record<string, Thread>;
  version: 2;
  /** A multi-page flow planned in this session, with per-page progress. */
  flow?: Flow;
  /** DSL of the frames the model drew last (by root id), to notice the designer's edits. */
  snapshots?: Record<string, Record<string, unknown>[]>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isSafeId = (id: string) => SAFE_ID.test(id);

export const projectDir = (projectId: string) => {
  if (!isSafeId(projectId)) throw new Error("invalid project id");
  return join(HOME, "projects", projectId);
};
const sessionsDir = (projectId: string) => join(projectDir(projectId), "sessions");

export function createSession(projectId: string, firstPrompt: string): Session {
  const now = new Date().toISOString();
  const title = firstPrompt.replace(/\s+/g, " ").trim().slice(0, 60) || "Untitled";
  return { id: randomUUID(), projectId, title, createdAt: now, updatedAt: now, log: [], threads: {}, version: 2 };
}

export const threadKey = (ref: ModelRef) => (isApiProvider(ref.provider) ? `${ref.provider}:${ref.model}` : ref.provider);

/** The thread for a model, created on first use. */
export function threadFor(session: Session, ref: ModelRef): Thread {
  const key = threadKey(ref);
  const thread = (session.threads[key] ??= { provider: ref.provider, model: ref.model, messages: [], logIndex: 0 });
  thread.model = ref.model; // CLI threads follow the latest model choice
  return thread;
}

const RECAP_CHARS = 12_000;

/**
 * Turns this thread has not seen (answered by other models, or carried over
 * by /compact), as text for the next prompt. Tool payloads are not included:
 * the canvas holds the result, and the model can re-read it with tools.
 */
export function threadRecap(session: Session, thread: Thread): string {
  const missed = session.log.slice(thread.logIndex);
  if (!missed.length) return "";
  const lines = missed.map((item) =>
    item.role === "user" ? `User: ${item.text}` : item.role === "assistant" ? `Assistant${item.model ? ` (${item.model})` : ""}: ${item.text}` : `[tool: ${item.name}]`,
  );
  let text = lines.join("\n");
  if (text.length > RECAP_CHARS) text = `…\n${text.slice(-RECAP_CHARS)}`;
  return `<conversation_so_far>\nEarlier in this session (possibly with other models). The canvas reflects the result; re-read it with tools when needed.\n${text}\n</conversation_so_far>`;
}

export async function loadSession(projectId: string, sessionId: string): Promise<Session | null> {
  if (!isSafeId(sessionId)) return null;
  try {
    return migrate(JSON.parse(await readFile(join(sessionsDir(projectId), `${sessionId}.json`), "utf8")));
  } catch {
    return null;
  }
}

export async function saveSession(session: Session): Promise<void> {
  const dir = sessionsDir(session.projectId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  session.updatedAt = new Date().toISOString();
  const file = join(dir, `${session.id}.json`);
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(session), { mode: 0o600 });
  await rename(tmp, file); // atomic replace so a crash never leaves a half-written session
}

export async function listSessions(projectId: string, limit = 50): Promise<SessionSummary[]> {
  let files: string[];
  try {
    files = (await readdir(sessionsDir(projectId))).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const items: SessionSummary[] = [];
  for (const f of files) {
    const s = await loadSession(projectId, f.slice(0, -5));
    if (s) items.push(summary(s));
  }
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}

export const summary = (s: Session): SessionSummary => ({
  id: s.id,
  title: s.title,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
  ...(s.lastModel ? { lastModel: s.lastModel } : {}),
});

// ---------- older formats ----------

interface LegacySession extends SessionSummary {
  projectId: string;
  messages?: BetaMessageParam[];
  engine?: "api" | "claude-code";
  history?: HistoryItem[];
  claudeStarted?: boolean;
}

/** v0.3 (Anthropic transcript) and v0.4 (engine: claude-code) files → v2. The old transcript becomes a thread. */
export function migrate(raw: Session | LegacySession, anthropicModel = "claude-opus-5-5"): Session {
  if ((raw as Session).version === 2) return raw as Session;
  const old = raw as LegacySession;
  const base = { id: old.id, projectId: old.projectId, title: old.title, createdAt: old.createdAt, updatedAt: old.updatedAt, version: 2 as const };
  if (old.engine === "claude-code") {
    const log = old.history ?? [];
    const thread: Thread = { provider: "claude-code", model: "default", messages: [], logIndex: log.length, ...(old.claudeStarted ? { cliSessionId: old.id } : {}) };
    return { ...base, log, threads: { "claude-code": thread }, lastModel: { provider: "claude-code", model: "default" } };
  }
  const messages = old.messages ?? [];
  const log = toHistory(messages);
  const ref = { provider: "anthropic" as const, model: anthropicModel };
  return { ...base, log, threads: messages.length ? { [threadKey(ref)]: { ...ref, messages, logIndex: log.length } } : {}, lastModel: ref };
}

/** Reduce an Anthropic transcript to what the chat UI shows. */
export function toHistory(messages: BetaMessageParam[]): HistoryItem[] {
  const out: HistoryItem[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push(m.role === "user" ? { role: "user", text: stripContext(m.content) } : { role: "assistant", text: m.content });
      continue;
    }
    for (const block of m.content ?? []) {
      if (block.type === "text" && block.text.trim()) {
        out.push(m.role === "user" ? { role: "user", text: stripContext(block.text) } : { role: "assistant", text: block.text });
      } else if (block.type === "tool_use") {
        out.push({ role: "tool", name: block.name });
      }
    }
  }
  return out;
}

const stripContext = (text: string) =>
  text.replace(/^<conversation_so_far>[\s\S]*?<\/conversation_so_far>\s*/, "").replace(/^<context>[\s\S]*?<\/context>\s*/, "");
