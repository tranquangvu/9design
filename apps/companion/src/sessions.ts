import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import {
  isApiProvider,
  type HistoryItem,
  type ModelRef,
  type ProviderId,
  type SessionSummary,
  type DesignPlan,
  type Flow,
} from "@9design/shared";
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
 *
 * Long sessions stay cheap to save and list: the large strings of a transcript
 * (screenshots, the HTML of every render) are stored once each under
 * sessions/blobs/ and referenced from the session file, and sessions/.index.json
 * holds the summaries, so listing does not parse every session.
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
  /** API providers: how many tokens the latest request held (prompt and reply), to know when the thread nears the model's window. */
  contextTokens?: number;
  /** The model's summary of the thread this one replaced (compaction). It opens the thread's first message. */
  summary?: string;
  /** Hash of the selected layers' HTML this thread was last sent, so an unchanged selection is not sent again. */
  selectionHash?: string;
  /** Skills loaded on this thread (load_skill), so a repeat is answered without their text again. */
  loadedSkills?: string[];
  /** CLI providers: hash of the workspace block the CLI session was last sent (`cliWorkspaceBlock`). */
  workspaceHash?: string;
}

export interface Session extends SessionSummary {
  projectId: string;
  log: HistoryItem[];
  threads: Record<string, Thread>;
  version: 2;
  /** A multi-page flow planned in this session, with per-page progress. */
  flow?: Flow;
  /** The plan for a new screen made in this session (plan_design), with its approval. */
  plan?: DesignPlan;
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

/** Longest session title kept; the plugin cuts it further to fit its header (with an ellipsis). */
const TITLE_MAX = 80;

/** The first prompt as a title: one line, cut at a word with "…" when it is long, so it never ends mid-word. */
export function sessionTitle(firstPrompt: string): string {
  const text = firstPrompt.replace(/\s+/g, " ").trim();
  if (text.length <= TITLE_MAX) return text || "Untitled";
  const cut = text.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}

export function createSession(projectId: string, firstPrompt: string): Session {
  const now = new Date().toISOString();
  const title = sessionTitle(firstPrompt);
  return { id: randomUUID(), projectId, title, createdAt: now, updatedAt: now, log: [], threads: {}, version: 2 };
}

export const threadKey = (ref: ModelRef) =>
  isApiProvider(ref.provider) ? `${ref.provider}:${ref.model}` : ref.provider;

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
 * `upTo` leaves out the end of the log (the prompt being sent).
 */
export function threadRecap(session: Session, thread: Thread, upTo = session.log.length): string {
  const missed = session.log.slice(thread.logIndex, upTo);
  if (!missed.length) return "";
  const lines = missed.map((item) =>
    item.role === "user"
      ? `User: ${item.text}`
      : item.role === "assistant"
        ? `Assistant${item.model ? ` (${item.model})` : ""}: ${item.text}`
        : item.role === "summary"
          ? `[${item.summary.title}: ${[...item.summary.points, ...item.summary.next].join(" ")}]`
          : `[tool: ${item.name}]`,
  );
  let text = lines.join("\n");
  if (text.length > RECAP_CHARS) text = `…\n${text.slice(-RECAP_CHARS)}`;
  return `<conversation_so_far>\nEarlier in this session (possibly with other models). The canvas reflects the result; re-read it with tools when needed.\n${text}\n</conversation_so_far>`;
}

// ---------- storage ----------

/** Strings this long are kept as files of their own (a screenshot is 50-500 KB of base64). */
const BLOB_MIN = 16_384;
const BLOB_REF = /^9design-blob:([a-f0-9]{64})$/;
/** Blob reads in flight at once while a session loads. */
const BLOB_READS = 16;
const blobsDir = (projectId: string) => join(sessionsDir(projectId), "blobs");
/**
 * Content already stored in this run, so an unchanged transcript is neither hashed nor written
 * again. The keys are the large strings themselves, so the cache is bounded by their total size:
 * a count alone would let it hold gigabytes of screenshots that no session uses any more.
 */
const stored = new Map<string, string>();
/** The same, by hash: loading the session again (every turn) reads only blobs not seen in this run. */
const storedByHash = new Map<string, string>();
const STORED_MAX_CHARS = 64 * 1024 * 1024;
let storedChars = 0;

function remember(content: string, hash: string) {
  if (stored.has(content)) return;
  if (storedChars + content.length > STORED_MAX_CHARS) {
    stored.clear();
    storedByHash.clear();
    storedChars = 0;
  }
  stored.set(content, hash);
  storedByHash.set(hash, content);
  storedChars += content.length;
}

/** A copy of `value` with every large string replaced by a reference to its blob (written if new). */
async function externalize(value: unknown, dir: string): Promise<unknown> {
  if (typeof value === "string") {
    if (value.length < BLOB_MIN) return value;
    let hash = stored.get(value);
    if (!hash) {
      hash = createHash("sha256").update(value).digest("hex");
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // "wx": the name is the content's hash, so an existing file already holds it.
      await writeFile(join(dir, hash), value, { mode: 0o600, flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "EEXIST") throw err;
      });
      remember(value, hash);
    }
    return `9design-blob:${hash}`;
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => externalize(v, dir)));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = await externalize(v, dir);
    return out;
  }
  return value;
}

/** Every blob hash referenced inside `value`. */
function blobRefs(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === "string") {
    const ref = BLOB_REF.exec(value);
    if (ref) into.add(ref[1]!);
  } else if (Array.isArray(value)) {
    for (const v of value) blobRefs(v, into);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) blobRefs(v, into);
  }
  return into;
}

/** References back to their content, in place. */
function substitute(value: unknown, blobs: Map<string, string>): unknown {
  if (typeof value === "string") {
    const ref = BLOB_REF.exec(value);
    return ref ? blobs.get(ref[1]!)! : value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = substitute(value[i], blobs);
  } else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const k of Object.keys(record)) record[k] = substitute(record[k], blobs);
  }
  return value;
}

/**
 * The inverse of `externalize`: references back to their content, in place. Throws when a blob is
 * missing. Each blob is read once however often it is referenced, and the reads run in parallel
 * (a long transcript references hundreds of screenshots and renders).
 */
async function rehydrate(value: unknown, dir: string): Promise<unknown> {
  const hashes = [...blobRefs(value, new Set())];
  if (!hashes.length) return value;

  const blobs = new Map<string, string>();
  // A few reads at a time: each holds a file descriptor while it runs, and the process has few.
  let next = 0;
  const worker = async () => {
    while (next < hashes.length) {
      const hash = hashes[next++]!;
      // Blobs are named by their content's hash, so one held in memory is the file's content: the
      // file only has to still be there (a session is loaded again on every turn).
      const known = storedByHash.get(hash);
      if (known !== undefined) {
        await access(join(dir, hash));
        blobs.set(hash, known);
      } else blobs.set(hash, await readFile(join(dir, hash), "utf8"));
    }
  };
  await Promise.all(Array.from({ length: Math.min(BLOB_READS, hashes.length) }, worker));
  for (const [hash, content] of blobs) remember(content, hash);
  return substitute(value, blobs);
}

export async function loadSession(projectId: string, sessionId: string): Promise<Session | null> {
  if (!isSafeId(sessionId)) return null;
  try {
    const session = migrate(JSON.parse(await readFile(join(sessionsDir(projectId), `${sessionId}.json`), "utf8")));
    for (const [key, thread] of Object.entries(session.threads)) {
      try {
        await rehydrate(thread.messages, blobsDir(projectId));
      } catch {
        // A transcript with a hole cannot be sent again. Without the thread the model continues from the recap of the log.
        delete session.threads[key];
      }
    }
    return session;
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
  const threads: Record<string, Thread> = {};
  for (const [key, thread] of Object.entries(session.threads)) {
    threads[key] = {
      ...thread,
      messages: (await externalize(thread.messages, blobsDir(session.projectId))) as unknown[],
    };
  }
  await writeFile(tmp, JSON.stringify({ ...session, threads }), { mode: 0o600 });
  await rename(tmp, file); // atomic replace so a crash never leaves a half-written session
  const index = await readIndex(dir);
  index[session.id] = { mtimeMs: (await stat(file)).mtimeMs, summary: summary(session) };
  await writeIndex(dir, index);
}

/** Summaries by session id, with the file's modification time they were read at. */
type Index = Record<string, { mtimeMs: number; summary: SessionSummary }>;
const INDEX = ".index.json";

async function readIndex(dir: string): Promise<Index> {
  try {
    const index = JSON.parse(await readFile(join(dir, INDEX), "utf8")) as Index;
    return index && typeof index === "object" ? index : {};
  } catch {
    return {};
  }
}

async function writeIndex(dir: string, index: Index) {
  const tmp = join(dir, `${INDEX}.tmp`);
  await writeFile(tmp, JSON.stringify(index), { mode: 0o600 });
  await rename(tmp, join(dir, INDEX));
}

/**
 * The project's sessions, newest first. Summaries come from the index; only a session file that
 * is new or changed since (written by an older version, edited by hand) is opened, and never its blobs.
 */
export async function listSessions(projectId: string, limit = 50): Promise<SessionSummary[]> {
  const dir = sessionsDir(projectId);
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".json") && !f.startsWith("."));
  } catch {
    return [];
  }
  const index = await readIndex(dir);
  const next: Index = {};
  let changed = Object.keys(index).length !== files.length;
  const sessionFiles = files.filter((f) => isSafeId(f.slice(0, -5)));
  // stat is cheap but one round trip per file: ask for them all at once.
  const mtimes = await Promise.all(
    sessionFiles.map(async (f) => (await stat(join(dir, f)).catch(() => null))?.mtimeMs),
  );
  for (const [i, f] of sessionFiles.entries()) {
    const id = f.slice(0, -5);
    const mtimeMs = mtimes[i];
    if (mtimeMs === undefined) continue;
    const known = index[id];
    // Summaries indexed before `turns` existed are read again once.
    if (known && known.mtimeMs === mtimeMs && known.summary.turns !== undefined) {
      next[id] = known;
      continue;
    }
    changed = true;
    try {
      next[id] = { mtimeMs, summary: summary(migrate(JSON.parse(await readFile(join(dir, f), "utf8")))) };
    } catch {
      // not a session file
    }
  }
  if (changed) await writeIndex(dir, next).catch(() => {});
  return Object.values(next)
    .map((e) => e.summary)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

/** Titles made before they were cut at a word were cut at exactly 60 characters, mid-word: they get the "…". */
const OLD_TITLE_CUT = 60;
const shownTitle = (title: string) =>
  title.length === OLD_TITLE_CUT && !title.endsWith("…") ? `${title.trimEnd()}…` : title;

export const summary = (s: Session): SessionSummary => ({
  id: s.id,
  title: shownTitle(s.title),
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
  ...(s.lastModel ? { lastModel: s.lastModel } : {}),
  turns: s.log.filter((h) => h.role === "user").length,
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
  const base = {
    id: old.id,
    projectId: old.projectId,
    title: old.title,
    createdAt: old.createdAt,
    updatedAt: old.updatedAt,
    version: 2 as const,
  };
  if (old.engine === "claude-code") {
    const log = old.history ?? [];
    const thread: Thread = {
      provider: "claude-code",
      model: "default",
      messages: [],
      logIndex: log.length,
      ...(old.claudeStarted ? { cliSessionId: old.id } : {}),
    };
    return {
      ...base,
      log,
      threads: { "claude-code": thread },
      lastModel: { provider: "claude-code", model: "default" },
    };
  }
  const messages = old.messages ?? [];
  const log = toHistory(messages);
  const ref = { provider: "anthropic" as const, model: anthropicModel };
  return {
    ...base,
    log,
    threads: messages.length ? { [threadKey(ref)]: { ...ref, messages, logIndex: log.length } } : {},
    lastModel: ref,
  };
}

/** Reduce an Anthropic transcript to what the chat UI shows. */
export function toHistory(messages: BetaMessageParam[]): HistoryItem[] {
  const out: HistoryItem[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      out.push(
        m.role === "user" ? { role: "user", text: stripContext(m.content) } : { role: "assistant", text: m.content },
      );
      continue;
    }
    for (const block of m.content ?? []) {
      if (block.type === "text" && block.text.trim()) {
        out.push(
          m.role === "user"
            ? { role: "user", text: stripContext(block.text) }
            : { role: "assistant", text: block.text },
        );
      } else if (block.type === "tool_use") {
        out.push({ role: "tool", name: block.name });
      }
    }
  }
  return out;
}

const stripContext = (text: string) =>
  text
    .replace(/^<conversation_so_far>[\s\S]*?<\/conversation_so_far>\s*/, "")
    .replace(/^<context>[\s\S]*?<\/context>\s*/, "");
