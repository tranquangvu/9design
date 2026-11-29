import type { ClientMessage } from "@9design/shared";
import type { UiToMain } from "../../messages";
import type { AppStore } from "./app-store";
import type { ChatFeed } from "./chat-feed";

/** What the message handlers work with: the state, the transcript and the two ways out. */
export interface HandlerContext {
  store: AppStore;
  feed: ChatFeed;
  /** To the companion (dropped while it is not connected). */
  send: (msg: ClientMessage) => void;
  /** To the plugin main thread. */
  toMain: (msg: UiToMain) => void;
  /** Scroll the chat to its end and follow it again (a no-op while the chat is not on screen). */
  stick: () => void;
  now: () => number;
  /** Bookkeeping that is not shown, so it stays out of the store. */
  memo: {
    /** When an external agent (Claude Code over MCP) last called a tool. */
    lastMcpCall: number;
    /** The design system's `appliedAt` in the last workspace; undefined until the first one arrives. */
    lastApplied: string | null | undefined;
  };
}
