import { effortFor } from "../model-tuning";
import type { ApiProviderId, ModelRef, ToolName, Usage } from "@9design/shared";

import {
  cleanSummary,
  CONTINUE_NOTE,
  estimateTokens,
  isContextOverflow,
  MAX_COMPACTIONS_PER_TURN,
  SUMMARY_MAX_TOKENS,
  SUMMARY_NO_TOOLS,
  summaryBlock,
  summaryPrompt,
} from "../compaction";
import { resolveKey } from "../config";
import type { LocalToolName } from "../local-tools";
import { reviewerSystemParts, systemParts } from "../prompt";
import { API_ADAPTERS } from "../providers";
import type { TurnResult } from "../providers/types";
import { threadKey, threadRecap, type Session, type Thread } from "../sessions";
import { toolSpecs } from "../tools";
import { sentTools } from "../tool-scope";
import type { Connection } from "./connection";
import { draftPreview } from "./draft";
import type { Recorder } from "./recorder";
import { addUsage, errorMessage, log, modelLabel, zeroUsage } from "./util";

/** What one API turn runs with, whatever thread it ends up on. */
export interface ApiTurn {
  session: Session;
  ref: ModelRef & { provider: ApiProviderId };
  /** The thread the turn runs on. Compaction replaces it here, so the caller sees the thread the turn ended on, even when it fails. */
  thread: Thread;
  /** The user message of this prompt, without the opening (summary, recap). */
  request: string;
  /** The same with everything the original thread already has spelled out (the selected layers), for a new thread. */
  fullRequest?: string;
  /** session.log.length before this prompt was pushed: what a recap for it may cover. */
  asked: number;
  /** Compact at this many tokens (0: never). */
  limit: number;
  /** A fresh thread that is not kept (the reviewer): no recap, no compaction on overflow. */
  ephemeral: boolean;
  /** The reviewer's own short system prompt instead of the designer's. */
  reviewer?: boolean;
  /** The tools this turn may use. */
  localTools: LocalToolName[];
  canvasTools?: ToolName[];
  recorder: Recorder;
  signal: AbortSignal;
}

/** The tools whose schemas are sent (`sentTools`): on a kept thread, the same list on every turn. */
interface SentTools {
  sentLocal: LocalToolName[];
  sentCanvas?: ToolName[];
}

interface CompactOptions extends SentTools {
  signal: AbortSignal;
  /** Summary requests are paid for like any other: their usage is added here. */
  usage: Usage;
  /** Compacting between two steps of a turn (the thread has seen the whole log). */
  midTurn: boolean;
}

export const joinParts = (...parts: string[]) => parts.filter(Boolean).join("\n\n");

/**
 * What a thread has to be told first: the summary it starts from, then the turns it did not see
 * (up to `upTo` in the log). Nothing for an ephemeral thread (the reviewer).
 */
export function threadOpening(session: Session, thread: Thread, upTo: number, ephemeral: boolean): string {
  if (ephemeral) return "";
  const summary = thread.messages.length === 0 && thread.summary ? summaryBlock(thread.summary) : "";
  return joinParts(summary, threadRecap(session, thread, upTo));
}

/**
 * One prompt on an API model, compacting the thread (`t.thread`) when it is (or becomes) too full
 * for the model's window.
 */
export async function runApiTurn(conn: Connection, t: ApiTurn): Promise<TurnResult> {
  const { session, ref, asked, limit, signal } = t;
  // The request leans on what this thread already holds; a thread compaction starts does not hold it.
  const original = t.thread;
  const requestFor = (th: Thread) => (th === original ? t.request : (t.fullRequest ?? t.request));

  const opening = (th: Thread, upTo: number) => threadOpening(session, th, upTo, t.ephemeral);
  const extra = zeroUsage();
  const sent = sentTools(t, !t.ephemeral, conn.context.editor);
  const tools: SentTools = {
    sentLocal: sent.localTools,
    ...(sent.canvasTools ? { sentCanvas: sent.canvasTools } : {}),
  };
  const compact = (midTurn: boolean) =>
    compactThread(conn, session, ref, t.thread, {
      ...tools,
      signal,
      usage: extra,
      midTurn,
    });
  const run = (text: string, contextLimit: number) =>
    adapterTurn(conn, ref.provider, t.thread, text, { ...t, ...tools }, contextLimit || undefined);

  // Nearly full already, or it will be with this request: compact before sending it.
  if (limit > 0 && t.thread.contextTokens && t.thread.contextTokens + estimateTokens(t.request) > limit)
    t.thread = await compact(false);

  const started = t.thread.messages.length;
  let result: TurnResult;
  try {
    result = signal.aborted
      ? { stopReason: "aborted", usage: zeroUsage() }
      : await run(joinParts(opening(t.thread, asked), requestFor(t.thread)), limit);
  } catch (err) {
    // Tool calls or text since the prompt: the turn was under way when it failed.
    const progressed = session.log.length > asked + 1;
    // A thread that holds nothing but this request has nothing to drop.
    if (t.ephemeral || signal.aborted || !isContextOverflow(err) || (started === 0 && !progressed)) throw err;

    // The provider says the thread does not fit after all (it reported no window, or not the one it enforces).
    // No summary can be asked for on a transcript that is refused, so the new thread starts from the chat's text.
    conn.catalog.noteOverflow(ref, (t.thread.contextTokens ?? 0) + estimateTokens(t.request));
    t.thread = { provider: ref.provider, model: ref.model, messages: [], logIndex: 0 };
    session.threads[threadKey(ref)] = t.thread;
    conn.notify(
      `The conversation no longer fits ${modelLabel(ref)}'s context, so the model continues from the text of the chat.`,
    );
    result = await run(
      progressed
        ? joinParts(opening(t.thread, session.log.length), CONTINUE_NOTE, requestFor(t.thread))
        : joinParts(opening(t.thread, asked), requestFor(t.thread)),
      limit,
    );
  }

  // Filled up between two steps of the turn: compact, then let the model finish the request.
  for (let n = 1; result.stopReason === "context_limit"; n++) {
    t.thread = await compact(true);
    if (signal.aborted) {
      result = { ...result, stopReason: "aborted" };
      break;
    }
    const next = await run(
      joinParts(opening(t.thread, session.log.length), CONTINUE_NOTE, requestFor(t.thread)),
      n < MAX_COMPACTIONS_PER_TURN ? limit : 0,
    );
    addUsage(next.usage, result.usage);
    result = next;
  }

  addUsage(result.usage, extra);
  return result;
}

/** One request loop of the provider's adapter on `thread`, with the draft preview while it streams. */
async function adapterTurn(
  conn: Connection,
  provider: ApiProviderId,
  thread: Thread,
  userText: string,
  t: Pick<ApiTurn, "localTools" | "canvasTools" | "recorder" | "signal" | "reviewer"> & SentTools,
  contextLimit?: number,
): Promise<TurnResult> {
  const draft = draftPreview(conn);
  try {
    return await API_ADAPTERS[provider]({
      ...(await adapterBase(conn, provider, thread.model, t.reviewer)),
      ...(contextLimit ? { contextLimit } : {}),
      messages: thread.messages,
      userText,
      tools: toolSpecs(t.sentLocal, t.sentCanvas),
      toolContext: {
        callTool: (name, input) => conn.callTool(name, input, "agent"),
        local: { ...conn.toolContext("agent"), loadedSkills: (thread.loadedSkills ??= []) },
        allowedLocal: t.localTools,
        ...(t.canvasTools ? { allowedCanvas: t.canvasTools } : {}),
        signal: t.signal,
        onTool: (name) => {
          t.recorder.tool(name);
          conn.toolActivity(name);
        },
      },
      sendText: (delta) => {
        conn.send({ type: "text_delta", text: delta });
        t.recorder.text(delta);
      },
      onStreamEvent: draft.stream,
      signal: t.signal,
    });
  } finally {
    draft.preview.stop();
  }
}

/** What every request of a provider's adapter needs, whatever it asks. */
async function adapterBase(conn: Connection, provider: ApiProviderId, model: string, reviewer = false) {
  const [apiKey, system] = await Promise.all([
    resolveKey(conn.config, provider),
    reviewer ? reviewerSystemParts(conn.projectId) : systemParts(conn.projectId),
  ]);
  return {
    apiKey: apiKey ?? "",
    ...(provider === "compatible" && conn.config.compatibleBaseUrl ? { baseUrl: conn.config.compatibleBaseUrl } : {}),
    model,
    effort: effortFor(conn.config, { provider, model }) ?? conn.config.effort,
    explicitEffort: effortFor(conn.config, { provider, model }),
    system,
  };
}

/**
 * Compaction: a thread close to its model's context window is replaced by a new one that starts
 * from the model's own summary of it. The chat, the session and the canvas stay as they are.
 * Without a summary (the request failed, the model wrote none) the new thread starts from the
 * chat's text instead. Returns the thread to go on with: the old one if the user stopped the turn.
 */
async function compactThread(
  conn: Connection,
  session: Session,
  ref: ModelRef & { provider: ApiProviderId },
  old: Thread,
  o: CompactOptions,
): Promise<Thread> {
  conn.notify(
    `Compacting the conversation: it is close to what ${modelLabel(ref)} can hold (about ${Math.round((old.contextTokens ?? 0) / 1000)}k tokens). Your chat and the canvas stay as they are.`,
  );

  let summary = "";
  try {
    summary = await summarize(conn, ref.provider, old, o);
  } catch (err) {
    if (!o.signal.aborted) log(`compaction: no summary (${errorMessage(err)})`);
  }
  if (o.signal.aborted) return old;

  // Before a prompt the old thread may have missed turns other models answered: they are not in its
  // summary, so the recap still has to cover them. In the middle of a turn it has seen everything.
  const next: Thread = summary
    ? {
        provider: ref.provider,
        model: ref.model,
        messages: [],
        logIndex: o.midTurn ? session.log.length : old.logIndex,
        summary,
      }
    : { provider: ref.provider, model: ref.model, messages: [], logIndex: 0 };
  session.threads[threadKey(ref)] = next;
  log(
    `compacted ${ref.provider}/${ref.model} at ${old.contextTokens ?? "?"} tokens${summary ? "" : " (no summary: recap of the chat)"}`,
  );
  return next;
}

/**
 * Ask the model to summarize its thread. Same system prompt and tools as a turn, so the request
 * reads the conversation from the provider's cache; no tool runs. It is made on a copy of the
 * transcript: the thread itself is untouched if the request fails or is stopped.
 */
async function summarize(conn: Connection, provider: ApiProviderId, thread: Thread, o: CompactOptions) {
  let text = "";
  const result = await API_ADAPTERS[provider]({
    ...(await adapterBase(conn, provider, thread.model)),
    messages: [...thread.messages],
    userText: summaryPrompt(o.midTurn),
    tools: toolSpecs(o.sentLocal, o.sentCanvas),
    toolContext: {
      callTool: () => Promise.reject(new Error(SUMMARY_NO_TOOLS)),
      local: conn.toolContext("agent"),
      allowedLocal: [],
      allowedCanvas: [],
      signal: o.signal,
      refuse: SUMMARY_NO_TOOLS,
    },
    sendText: (delta) => {
      text += delta;
    },
    signal: o.signal,
    maxOutputTokens: SUMMARY_MAX_TOKENS,
  });
  addUsage(o.usage, result.usage);
  return result.stopReason === "refusal" || result.stopReason === "aborted" ? "" : cleanSummary(text);
}
