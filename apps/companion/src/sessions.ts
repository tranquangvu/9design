import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Engine, HistoryItem, SessionSummary } from "@9design/shared";
import { HOME } from "./config";

/**
 * Sessions live at ~/.9design/projects/<projectId>/sessions/<sessionId>.json
 * (mirrors how Claude Code keeps per-project sessions under ~/.claude/projects).
 */

export interface Session extends SessionSummary {
  projectId: string;
  /** "api" sessions (default for older files): full API transcript, appended verbatim (thinking blocks included). */
  messages: BetaMessageParam[];
  /**
   * "claude-code" sessions: the transcript lives in Claude Code's own session
   * store (same id). We keep only what the chat UI shows.
   */
  history?: HistoryItem[];
  /** Claude Code confirmed the session exists, so later turns use --resume. */
  claudeStarted?: boolean;
  /** Summary from /compact, sent ahead of the first prompt of a claude-code session. */
  preamble?: string;
}

export const sessionEngine = (s: Session): Engine => s.engine ?? "api";

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isSafeId = (id: string) => SAFE_ID.test(id);

export const projectDir = (projectId: string) => {
  if (!isSafeId(projectId)) throw new Error("invalid project id");
  return join(HOME, "projects", projectId);
};
const sessionsDir = (projectId: string) => join(projectDir(projectId), "sessions");

export function createSession(projectId: string, firstPrompt: string, engine: Engine = "api"): Session {
  const now = new Date().toISOString();
  const title = firstPrompt.replace(/\s+/g, " ").trim().slice(0, 60) || "Untitled";
  const session: Session = { id: randomUUID(), projectId, title, createdAt: now, updatedAt: now, engine, messages: [] };
  if (engine === "claude-code") session.history = [];
  return session;
}

export async function loadSession(projectId: string, sessionId: string): Promise<Session | null> {
  if (!isSafeId(sessionId)) return null;
  try {
    return JSON.parse(await readFile(join(sessionsDir(projectId), `${sessionId}.json`), "utf8"));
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
    if (s) items.push({ id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, engine: sessionEngine(s) });
  }
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}

/** What the chat UI shows for a session. */
export function sessionHistory(s: Session): HistoryItem[] {
  return sessionEngine(s) === "claude-code" ? (s.history ?? []) : toHistory(s.messages);
}

/** Reduce the API transcript to what the chat UI shows. */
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

const stripContext = (text: string) => text.replace(/^<context>[\s\S]*?<\/context>\s*/, "");
