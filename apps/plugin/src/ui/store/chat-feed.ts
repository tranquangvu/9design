import type { ChatItem } from "../chat-log";
import { modelLabel } from "../model-label";
import type { AppStore } from "./app-store";

/**
 * How long streamed text collects before the chat updates. A timer, not an animation frame, so a
 * hidden plugin window does not hold the text back.
 */
export const TEXT_FLUSH_MS = 40;

/** Timer functions, injectable for tests. */
export interface Timers {
  set: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clear: (id: ReturnType<typeof setTimeout> | undefined) => void;
}

const DEFAULT_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id),
};

/** Writes to the chat transcript: rows, streamed text and the state of tool steps. */
export interface ChatFeed {
  /** Add a row, after any text still waiting to be shown. */
  push(item: ChatItem): void;
  /** Collect a piece of streamed reply text; it lands within TEXT_FLUSH_MS. */
  appendText(text: string): void;
  /** Show the collected text now (anything that follows must land after it). */
  flush(): void;
  /** Drop text that has not been shown (a new chat starts). */
  discardPendingText(): void;
  setToolState(callId: string, state: "ok" | "error"): void;
  dispose(): void;
}

/**
 * Streamed text arrives in many small pieces: collecting them and updating the chat a few times a
 * second at most keeps a long reply from re-rendering the transcript dozens of times a second.
 */
export function createChatFeed(store: AppStore, timers: Timers = DEFAULT_TIMERS): ChatFeed {
  let pending = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timers.clear(timer);
    timer = undefined;
    const text = pending;
    if (!text) return;

    pending = "";
    store.setState((s) => {
      const last = s.items[s.items.length - 1];
      if (last?.kind === "assistant") return { items: [...s.items.slice(0, -1), { ...last, text: last.text + text }] };

      // The model is read at flush time, like the reply it names.
      return { items: [...s.items, { kind: "assistant", text, model: modelLabel(s.providers, s.model) }] };
    });
  };

  return {
    push(item) {
      flush();
      store.setState((s) => ({ items: [...s.items, item] }));
    },

    appendText(text) {
      pending += text;
      timer ??= timers.set(flush, TEXT_FLUSH_MS);
    },

    flush,

    discardPendingText() {
      pending = "";
      timers.clear(timer);
      timer = undefined;
    },

    setToolState(callId, state) {
      store.setState((s) => ({
        items: s.items.map((it) => (it.kind === "tool" && it.callId === callId ? { ...it, state } : it)),
      }));
    },

    dispose() {
      timers.clear(timer);
      timer = undefined;
    },
  };
}
