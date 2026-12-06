import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  DesignPlan,
  Flow,
  ModelRef,
  PromptContext,
  ProviderInfo,
  Review,
  SessionSummary,
  Usage,
  Workspace,
} from "@9design/shared";
import type { Phase } from "../activity";
import type { ChatItem } from "../chat-log";
import type { ConnStatus } from "../connection";

/** The full-window panels opened from the chat header. Only one is open at a time. */
export type PanelName = "models" | "design" | "skills" | "project";
export type PanelFocus = "photos";

/** A picture of the HTML the model is still writing. */
export interface Draft {
  image: string;
  width: number;
  height: number;
}

/** Token counts of the last turn, with its estimated price when the provider has one. */
export type TurnUsage = Usage & { costUsd?: number };

/** /selftest: one progress line instead of every tool call. */
export interface QuietProgress {
  done: number;
  label: string;
}

/**
 * Everything the plugin UI shows, shared by the chat and the panels. Components read it through
 * selectors (`useAppStore`), so a streamed reply re-renders the chat log, not the header or the composer.
 */
export interface AppState {
  // ----- from the plugin main thread -----
  /** The main thread sent `init` (token, project, context). */
  ready: boolean;
  /** Pairing token for the companion ("" until the user pairs). */
  token: string;
  projectId: string;
  context: PromptContext;
  /** Saved per-user preferences (figma.clientStorage). */
  prefs: Record<string, unknown>;
  /** The page already held layers when the plugin opened. */
  hasDesigns: boolean;
  /** The AI's last turn can still be undone. */
  undoAvailable: boolean;

  // ----- the companion -----
  status: ConnStatus;
  /** Bumped to reconnect with a new pairing token (or to ask for pairing again). */
  connectKey: number;
  /** The user chose to paste a pairing token instead of typing a pairing code. */
  pairManually: boolean;
  /** A pairing code is shown on the companion's side: its length, and the tries left. */
  pairing: { codeLength: number; attemptsLeft: number; wrong: boolean } | null;
  /** A newer companion version ("" when up to date). */
  update: string;
  mcpUrl: string;
  providers: ProviderInfo[];
  /** Model for the next prompt. Changing it also saves it as the default. */
  model: ModelRef | null;
  workspace: Workspace | null;

  // ----- the conversation -----
  session: SessionSummary | null;
  sessions: SessionSummary[];
  items: ChatItem[];
  busy: boolean;
  usage: TurnUsage | null;
  quiet: QuietProgress | null;
  flow: Flow | null;
  /** The session's plan for a new screen. */
  plan: DesignPlan | null;
  /** The phase of the running turn, from its latest tool call. */
  phase: Phase | null;
  review: Review | null;
  /** The review card belongs to an earlier turn than the one now running or last run. */
  reviewStale: boolean;
  draft: Draft | null;
  /** The draft preview fills the window. */
  draftOpen: boolean;

  // ----- feedback -----
  /** An error shown inside the open panel (or the pairing screen). */
  notice: string;
  /** A short message at the bottom of the window, hidden after a few seconds. */
  toast: string;
  panel: PanelName | null;
  /** A section to scroll to when the panel opens (Models: `photos`). */
  panelFocus: PanelFocus | null;
}

export type AppStore = StoreApi<AppState>;

/** The state before the main thread and the companion have said anything. */
export function initialAppState(): AppState {
  return {
    ready: false,
    token: "",
    projectId: "",
    context: { fileName: "", pageName: "", selection: [] },
    prefs: {},
    hasDesigns: false,
    undoAvailable: false,

    status: "offline",
    connectKey: 0,
    pairManually: false,
    pairing: null,
    update: "",
    mcpUrl: "",
    providers: [],
    model: null,
    workspace: null,

    session: null,
    sessions: [],
    items: [],
    busy: false,
    usage: null,
    quiet: null,
    flow: null,
    plan: null,
    phase: null,
    review: null,
    reviewStale: false,
    draft: null,
    draftOpen: false,

    notice: "",
    toast: "",
    panel: null,
    panelFocus: null,
  };
}

/** A new store; the app uses one (see `instance.ts`), tests make their own. */
export function createAppStore(init: Partial<AppState> = {}): AppStore {
  return createStore<AppState>()(() => ({ ...initialAppState(), ...init }));
}
