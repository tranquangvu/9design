import { randomUUID } from "node:crypto";
import type { CanvasToolName, ClientMessage, ServerMessage, ToolSource } from "@9design/shared";

import type { resolveAssets } from "../assets";

const TOOL_TIMEOUT_MS = 120_000;

type Assets = Awaited<ReturnType<typeof resolveAssets>>;

interface PendingCall {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  source: ToolSource;
}

/**
 * Canvas tool calls in flight to one plugin: each is a `tool_call` message answered by a
 * `tool_result` with the same id, or rejected on timeout, when a turn ends or the plugin leaves.
 */
export class ToolChannel {
  private pending = new Map<string, PendingCall>();

  constructor(private send: (msg: ServerMessage) => void) {}

  call(name: CanvasToolName, input: unknown, assets: Assets, source: ToolSource): Promise<unknown> {
    const callId = randomUUID();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(callId);
        reject(new Error(`Tool ${name} timed out`));
      }, TOOL_TIMEOUT_MS);
      this.pending.set(callId, { resolve, reject, timer, source });
      this.send({ type: "tool_call", callId, name, input, assets, source });
    });
  }

  /** The plugin's answer to a call. Unknown ids (timed out, or rejected already) are ignored. */
  settle(msg: Extract<ClientMessage, { type: "tool_result" }>) {
    const p = this.pending.get(msg.callId);
    if (!p) return;

    clearTimeout(p.timer);
    this.pending.delete(msg.callId);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(msg.error));
  }

  /** Reject pending calls, optionally only those of one source (an agent turn ending must not cancel MCP calls). */
  rejectAll(reason: string, source?: ToolSource) {
    for (const [id, p] of this.pending) {
      if (source && p.source !== source) continue;
      clearTimeout(p.timer);
      p.reject(new Error(reason));
      this.pending.delete(id);
    }
  }
}
