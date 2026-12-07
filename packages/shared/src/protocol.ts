import type { AssetMap } from "./constants";
import type { DesignSystem, DesignSystemState, FileDesignSystem } from "./design";

/**
 * WebSocket protocol between the Figma plugin UI and the local companion.
 * Plugin = client, companion = server on ws://localhost:<port>.
 */

export const DEFAULT_PORT = 7777;

/** Bumped on incompatible changes: the companion rejects a plugin that says hello with another version. */
export const PROTOCOL_VERSION = 15;

// ---------- models and providers ----------

/**
 * Where a model runs.
 *  - API providers use a key the user entered: anthropic, openai, gemini, and
 *    "compatible" (any OpenAI-compatible endpoint: OpenRouter, DeepSeek, Groq, Ollama, LM Studio, …)
 *  - CLI providers run an agent CLI the user installed and signed in to
 *    themselves, on their own plan: claude-code, codex. (No Gemini CLI: Google's
 *    terms forbid third-party software using its Google-account login.)
 */
export const API_PROVIDERS = ["anthropic", "openai", "gemini", "compatible"] as const;
export type ApiProviderId = (typeof API_PROVIDERS)[number];

export const CLI_PROVIDERS = ["claude-code", "codex"] as const;
export type CliProviderId = (typeof CLI_PROVIDERS)[number];

export type ProviderId = ApiProviderId | CliProviderId;

export const isApiProvider = (p: ProviderId): p is ApiProviderId => (API_PROVIDERS as readonly string[]).includes(p);

/** A model choice: which provider, which model id ("default" = the CLI's own default). */
export interface ModelRef {
  provider: ProviderId;
  model: string;
}

/** Model ids the companion accepts from the plugin (provider ids like "claude-opus-4-5", "openai/gpt-5", "llama3:8b"). */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/;
export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined) =>
  !!a && !!b && a.provider === b.provider && a.model === b.model;

/** How hard a model thinks before it answers (reasoning effort, thinking level). */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelInfo {
  id: string;
  label: string;
  /** Short hint shown in the picker ("best quality", "fast", …). */
  note?: string;
  /** Input tokens the model accepts, when the provider reports it. */
  contextWindow?: number;
  /** The effort the user chose for this model (none: the provider's default effort). */
  effort?: Effort;
  /** The user's own design eval (`9design eval`): average score in percent over its prompts. */
  evalScore?: number;
  /** The best eval score among the user's ready models. */
  bestInEval?: boolean;
}

/** Local agent CLI as seen by the companion. Never includes account details. */
export interface CliStatus {
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  /** e.g. "claude.ai", "chatgpt", "oauth-personal" */
  authMethod?: string;
  /** e.g. "pro", "max" */
  plan?: string;
  error?: string;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  kind: "api" | "cli";
  /** Key saved (API) or installed and signed in (CLI). */
  ready: boolean;
  /** One line for the UI: "Key saved", "Signed in · max", "Not installed", … */
  status: string;
  models: ModelInfo[];
  defaultModel: string;
  /** The user may type any model id (the list is a suggestion). */
  customModels: boolean;
  /** Effort levels this provider takes (none: not adjustable here), and the one used when a model has none. */
  efforts?: Effort[];
  defaultEffort?: Effort;
  /** OpenAI-compatible endpoint only. */
  baseUrl?: string;
  cli?: CliStatus;
}

// ---------- sessions and workspace ----------

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Model used for the latest turn. */
  lastModel?: ModelRef;
  /** Prompts sent in this session (absent in summaries written by older companions). */
  turns?: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export type MemoryScope = "user" | "project";
export type ToolSource = "agent" | "mcp";

/** Claude Code command that registers the companion's MCP endpoint (user scope, all directories). */
export const claudeMcpAddCommand = (mcpUrl: string, token: string) =>
  `claude mcp add --transport http --scope user 9design ${mcpUrl} --header "Authorization: Bearer ${token}"`;

export interface SkillSummary {
  name: string;
  description: string;
  source: "builtin" | "user" | "project";
  /** Off for this project (hidden from the agent; /<name> still works). */
  enabled: boolean;
  /** Where an installed skill came from. */
  origin?: { url: string; repo?: string; installedAt?: string };
}

/** Which designs a reference site shows: websites and web apps, or mobile apps. */
export type ReferencePlatform = "web" | "mobile";

/** A site or page the user lets the agent look at for design references. */
export interface ReferenceLink {
  url: string;
  /** What it is good for, in the user's words ("mobile app screens"). */
  note?: string;
  /** Which designs it shows; absent (links saved before platforms existed) means web. */
  platform?: ReferencePlatform;
}

/** The catalog of the reference sites kept on this computer and refreshed weekly in the background. */
export interface ReferenceLibraryStatus {
  /** Weekly background sync on. */
  enabled: boolean;
  running: boolean;
  syncedAt: string | null;
  pages: number;
  items: number;
  /** Designs the latest sync saw for the first time. */
  newItems: number;
}

/** Everything the "Project" panel shows: the Claude Code-style per-project files. */
export interface Workspace {
  projectId: string;
  brief: string;
  instructions: string;
  memory: Record<MemoryScope, string[]>;
  skills: SkillSummary[];
  /** For display: the home folder is written as `~`. */
  paths: { home: string; project: string };
  /** The project's design system, or null before it is set up. */
  designSystem: DesignSystemState | null;
  /** The project uses the file's own design system (no 9design system is added). */
  fileDesignSystem?: FileDesignSystem | null;
  /** No system yet: one learned from the file's existing designs, what the panel starts from. */
  learnedDesignSystem?: DesignSystem | null;
  /** Review every new design automatically (then fix what the reviewer finds). */
  autoReview: boolean;
  /** Plans for new screens and flows wait for the user's approval before anything is drawn. */
  approvePlans: boolean;
  /** Which photo services have a key (keys stay in the companion). */
  photos: Record<PhotoProvider, boolean>;
  /**
   * The user went through the first-run steps on this computer (once for all files). Missing (an
   * older companion): treat as done.
   */
  onboarded?: boolean;
  /** This month's estimated API spend (Claude API models) and the monthly budget. */
  spend: { month: string; usd: number; budgetUsd: number | null };
  /** Model for reviews and routine jobs (states, responsive versions, translations); null = the chat's model. */
  fastModel: ModelRef | null;
  /** Figma comments: whether a token is set (it stays in the companion) and this project's file key. */
  figma: { token: boolean; fileKey: string | null };
  /** Where the agent may look for design references: the built-in sites and the user's own links (all projects). */
  references: {
    builtin: { host: string; about: string; platform?: ReferencePlatform }[];
    links: ReferenceLink[];
    /** Reference pages kept on disk so they open without a browser. */
    cached: number;
    library: ReferenceLibraryStatus;
  };
}

/** Stock photo services the companion searches for <img data-photo> (with the user's own key). */
export const PHOTO_PROVIDERS = ["unsplash", "pexels"] as const;
export type PhotoProvider = (typeof PHOTO_PROVIDERS)[number];

/** One finding of a design review. */
export interface ReviewIssue {
  n: number;
  severity: "P0" | "P1" | "P2" | "P3";
  criterion?: string;
  nodeId?: string;
  problem: string;
  fix: string;
  /** open: just found; the rest are the reviewer's verdicts after a fix round. */
  status: "open" | "resolved" | "partial" | "unresolved";
  /** Round the issue was found in. */
  round: number;
}

/** A design review: a fresh-context reviewer scores the design, the designer fixes, the reviewer re-scores. */
export interface Review {
  id: string;
  nodeIds: string[];
  names: string[];
  status: "reviewing" | "fixing" | "done" | "stopped";
  round: number;
  maxRounds: number;
  disposition?: "ship" | "fix" | "rebuild";
  score?: number;
  maxScore?: number;
  scores?: Record<string, number | null>;
  summary?: string;
  specificity?: string;
  keep?: string;
  issues: ReviewIssue[];
  history: { round: number; score: number; maxScore: number; open: number }[];
}

/** One screen of a planned flow. */
export interface FlowPage {
  /** Slug used in links and render_html's flowPage, e.g. "checkout". */
  id: string;
  name: string;
  purpose: string;
  /** Key content, top to bottom. */
  content: string[];
  /** Page ids this page leads to. */
  links: string[];
  status: "pending" | "building" | "done" | "failed";
  /** Figma id of the page's frame once built. */
  frameId?: string;
  /** Job-specific instructions (a state to show, a direction to explore, a viewport to adapt to). */
  brief?: string;
  /** The frame this one is derived from (responsive versions, states): read as HTML and placed beside. */
  sourceId?: string;
  width?: number;
  height?: number;
  /** How the page appears in the prototype: a full screen (default), or a bottom sheet / modal over the screen it opens from. */
  presentation?: "screen" | "sheet" | "modal";
}

/** A user journey through a planned flow: its pages in the order the user meets them. */
export interface FlowJourney {
  name: string;
  pages: string[];
}

/** A multi-screen design the agent planned (an app, a feature, a user flow) and builds page by page. */
export interface Flow {
  id: string;
  name: string;
  /** flow: screens of an app or feature, linked as a prototype; responsive / states / directions: versions of existing frames or alternatives. Default flow. */
  kind?: "flow" | "responsive" | "states" | "directions";
  platform: "mobile" | "tablet" | "desktop";
  width: number;
  /** Fixed screen height (mobile), or none to fit the content. */
  height?: number;
  /** App flows: the device every screen is drawn on (status bar, safe areas). */
  device?: string;
  /** Responsive web flows: every page is laid out at each of these widths (the first is the prototype). */
  breakpoints?: number[];
  /** Figma section the pages are placed in. */
  section: string;
  /** Figma page a multi-screen flow is drawn on, its own (named after the flow); none: the page the user is on. */
  figmaPage?: string;
  summary: string;
  pages: FlowPage[];
  /**
   * awaiting_approval: planned, waiting for the user to approve before the pages are built;
   * building: pages are being built one after another; paused: stopped by the user or an error.
   */
  status: "awaiting_approval" | "building" | "paused" | "done";
  /** The requirement analysis behind the page list (users, needs, key content, assumptions). */
  research?: string[];
  /** The visual point of view every page shares. */
  direction?: string;
  /** The core user journeys, each a list of page ids. */
  journeys?: FlowJourney[];
  /** What the plan deliberately leaves out, and why. */
  scope?: string[];
  /** Acceptance criteria the pages are verified against. */
  checks?: string[];
  /** Principles research took from references, with their sources. */
  learned?: LearnedPrinciple[];
  /** The design system proposed for a project that has none yet, applied before the first page. */
  designSystem?: PlannedDesignSystem;
  /** Prototype connections made after the last page. */
  linked?: number;
  /** The user-flow diagram drawn at the start of the flow's section. */
  diagramId?: string;
}

/** A principle the agent took from a design reference (never its layout, copy or imagery), with where it saw it. */
export interface LearnedPrinciple {
  principle: string;
  /** The reference's URL or title. */
  source: string;
}

/** One section of a planned screen, top to bottom. */
export interface PlanSection {
  name: string;
  purpose: string;
  /** Key content and components. */
  content: string[];
}

/** The plan for one new screen or page (plan_design), shown to the user before it is built. */
/** A design system a plan proposes (the model's choices for the product) and why. */
export interface PlannedDesignSystem {
  system: DesignSystem;
  why: string;
}

export interface DesignPlan {
  id: string;
  goal: string;
  /** Frames and sizes, a device or breakpoints, in words. */
  platform: string;
  /** What the research found that shaped the plan. */
  research: string[];
  /** The visual point of view, the design's signature. */
  direction: string;
  sections: PlanSection[];
  states?: string[];
  /** Acceptance criteria the result is verified against. */
  checks: string[];
  /** What research took from references: principles only, with their sources. */
  learned?: LearnedPrinciple[];
  /** The design system proposed for a project that has none yet, applied before the plan's first design. */
  designSystem?: PlannedDesignSystem;
  /** pending: waiting for the user (approval gate); approved: the user said build it; not_required: shown only (no gate). */
  approval: "pending" | "approved" | "not_required";
  createdAt: string;
}

/** Where the user is in Figma when they send a prompt (or move the selection). */
export interface PromptContext {
  fileName: string;
  pageName: string;
  selection: { id: string; name: string; type: string }[];
  /** Which Figma editor the plugin runs in (default figma). */
  editor?: "figma" | "figjam" | "slides";
}

// ---------- plugin -> companion ----------

/** An image the user attached to a prompt (screenshot, reference, sketch), resized by the plugin. */
export interface Attachment {
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  /** base64 */
  data: string;
  name?: string;
  width: number;
  height: number;
}

/** A text file the user attached (alone or from a folder), by its path relative to what they picked. */
export interface AttachedFile {
  path: string;
  text: string;
}

/**
 * Messages the plugin sends. "hello" comes first: nothing else is accepted before the pairing token checks out.
 * A plugin without a token sends "pair_request" instead: the companion shows a code on its side (terminal
 * or dialog), the user types it into the plugin ("pair_code"), and the companion answers "paired" with the
 * token, which the plugin says hello with.
 */
export type ClientMessage =
  | { type: "hello"; token: string; projectId: string; protocol: number }
  | { type: "pair_request"; protocol: number }
  /** The code the user read on the companion's side. */
  | { type: "pair_code"; code: string }
  /** Verify and store a key for an API provider. baseUrl only for "compatible" (key may be empty for local servers). */
  | { type: "set_api_key"; provider: ApiProviderId; key: string; baseUrl?: string }
  | { type: "remove_api_key"; provider: ApiProviderId }
  /**
   * Text starting with "/" is a command: /init, /compact, /remember <text>.
   * model: the model for this prompt (null = the saved default).
   */
  | {
      type: "prompt";
      sessionId: string | null;
      text: string;
      context: PromptContext;
      model: ModelRef | null;
      attachments?: Attachment[];
      files?: AttachedFile[];
      /** The id of the session's pending plan this prompt approves ("Approve & build"). */
      approvePlan?: string;
    }
  | { type: "tool_result"; callId: string; ok: true; result: unknown }
  | { type: "tool_result"; callId: string; ok: false; error: string }
  | { type: "abort" }
  | { type: "list_sessions" }
  | { type: "load_session"; sessionId: string }
  | { type: "get_workspace" }
  | { type: "save_brief"; text: string }
  | { type: "save_instructions"; text: string }
  | { type: "delete_memory"; scope: MemoryScope; index: number }
  /** Add a site or page to the user's design references (https, public). Replies `workspace`, or `error` when the link is refused. */
  | { type: "add_reference"; url: string; note?: string; platform?: ReferencePlatform }
  | { type: "remove_reference"; index: number }
  /** Forget the cached reference pages. Replies `notice` and `workspace`. */
  | { type: "clear_reference_cache" }
  /** Turn the weekly background sync of the reference library on or off. Replies `workspace`. */
  | { type: "set_reference_sync"; enabled: boolean }
  /** Refresh the reference library now (runs in the background). Replies `workspace` at the start and at the end. */
  | { type: "sync_references" }
  /** The user is working in this file (selection/page changed). Routes MCP tool calls here. */
  | { type: "focus"; context: PromptContext }
  /** Save the default model. Replies `providers`. */
  | { type: "set_default_model"; model: ModelRef }
  /** Re-check CLIs (install, sign-in) and refresh model lists. Replies `providers`. */
  | { type: "refresh_providers" }
  /** Install every skill at a GitHub location (repo, folder, owner/repo) or a SKILL.md URL, for all projects ("user") or this one. */
  | { type: "install_skill"; source: string; scope: "user" | "project" }
  | { type: "remove_skill"; name: string; scope: "user" | "project" }
  | { type: "set_skill_enabled"; name: string; enabled: boolean }
  /** Build the remaining pages of the current session's flow. */
  | { type: "continue_flow"; context: PromptContext; model: ModelRef | null }
  /** "Fix remaining issues": one more fix round and verdict pass on the last review's open issues. */
  | { type: "fix_review"; context: PromptContext }
  | { type: "set_auto_review"; enabled: boolean }
  /** Turn the plan approval gate on or off. Replies `workspace`. */
  | { type: "set_approve_plans"; enabled: boolean }
  /** The user went through the first-run steps (model, photo keys, Figma token): they are not shown again. */
  | { type: "finish_onboarding" }
  | { type: "set_budget"; usd: number | null }
  | { type: "set_figma_token"; token: string | null }
  | { type: "set_fast_model"; model: ModelRef | null }
  /** Effort for one model; null goes back to the provider's default. */
  | { type: "set_effort"; model: ModelRef; effort: Effort | null }
  | { type: "set_photo_key"; provider: PhotoProvider; key: string }
  | { type: "remove_photo_key"; provider: PhotoProvider }
  /** Save the design system; with apply, also write variables, text styles and a style guide page into the file. */
  | { type: "set_design_system"; system: DesignSystem; apply: boolean }
  /** Use the file's own design system (no 9design system is added), or stop using it. */
  | { type: "use_file_design_system"; enabled: boolean };

// ---------- companion -> plugin ----------

export type AuthErrorReason = "token" | "denied" | "unavailable" | "protocol" | "project" | "unpaired";

/** Messages the companion sends (replies, streamed output and tool calls for the canvas). */
/** What a notice's button does in the plugin. */
export type NoticeAction = "photo_keys" | "design_system";

export type ServerMessage =
  /** mcpUrl: Streamable HTTP endpoint for external agents such as Claude Code. */
  | {
      type: "hello_ok";
      protocol: number;
      mcpUrl: string;
      providers: ProviderInfo[];
      defaultModel: ModelRef | null;
      /** Companion version. */
      version?: string;
      /** A newer published version, when there is one. */
      update?: string;
    }
  /** Provider list and default model changed (keys saved, CLIs checked, model lists loaded). */
  | { type: "providers"; providers: ProviderInfo[]; defaultModel: ModelRef | null }
  /**
   * reason: "token" (the token is wrong: ask for pairing again), "denied" (no tries left, the code expired,
   * or the request collided with another), "unavailable" (the companion has no terminal or dialog to show a
   * code in), "protocol", "project", "unpaired" (a message before hello).
   */
  | { type: "auth_error"; message: string; reason?: AuthErrorReason }
  /** A pairing code is shown on the companion's side (terminal or dialog): the user types it into the plugin. */
  | { type: "pair_pending"; codeLength: number; expiresInMs: number; attempts: number }
  /** The code was wrong; with no tries left, auth_error follows. */
  | { type: "pair_wrong"; attemptsLeft: number }
  /** The code was right: the long-lived pairing token, to keep and say hello with. */
  | { type: "paired"; token: string }
  | { type: "api_key_saved"; provider: ApiProviderId; storage: "keychain" | "file" }
  | { type: "session"; session: SessionSummary }
  | { type: "sessions"; items: SessionSummary[] }
  | { type: "history"; sessionId: string; items: HistoryItem[] }
  | { type: "text_delta"; text: string }
  /**
   * assets: icons/images the companion already downloaded for this call.
   * source: "agent" = the companion's own agent loop, "mcp" = an external agent (e.g. Claude Code).
   */
  | { type: "tool_call"; callId: string; name: string; input: unknown; assets?: AssetMap; source: ToolSource }
  | {
      type: "turn_end";
      stopReason: string;
      usage: Usage;
      model?: ModelRef;
      /** Estimated US dollars (Claude API models only). */
      costUsd?: number;
    }
  | { type: "workspace"; workspace: Workspace }
  /** The current session's flow (plan and per-page progress), or null. */
  | { type: "flow"; flow: Flow | null }
  /** The current session's plan for a new screen (plan_design), or null. */
  | { type: "plan"; plan: DesignPlan | null }
  /** A tool that runs in the companion was called by the agent (render_html, plan_design, browse_reference, …): the UI shows the phase. */
  | { type: "tool_activity"; name: string }
  /** The running or last design review of this connection. */
  | { type: "review"; review: Review | null }
  /**
   * Short, user-visible notification (e.g. "Remembered: …"). With `action`, the plugin keeps it in
   * the chat with a button for it (`photo_keys`: open Models at the photo keys).
   */
  | { type: "notice"; text: string; action?: NoticeAction }
  /** A picture of the HTML the model is still writing (JPEG base64), or null to remove it. */
  | { type: "draft_preview"; image: string | null; width?: number; height?: number }
  /** A prompt's whole job is over (its turn, flow and review): the recap, last in the chat. */
  | { type: "summary"; summary: JobSummary }
  | { type: "error"; message: string };

/** The recap at the end of a prompt's whole job: what was made, how the review went, what is left. */
export interface JobSummary {
  status: "done" | "stopped" | "failed";
  title: string;
  points: string[];
  /** What is left: open review issues, screens to build, how to see the result. */
  next: string[];
}

/** Simplified transcript entry for displaying a past session in the UI. */
export type HistoryItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; model?: string }
  | { role: "tool"; name: string }
  | { role: "summary"; summary: JobSummary };
