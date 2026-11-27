import { useEffect, useRef, useState, type ReactNode } from "react";
import { Undo2Icon, PaperclipIcon, ArrowUpIcon, CheckIcon, CpuIcon, FolderIcon, Loader2Icon, PaletteIcon, PlusIcon, SparklesIcon, SquareIcon, WandSparklesIcon, XIcon } from "lucide-react";
import {
  INTERNAL_TOOL_INPUTS,
  TOOL_INPUTS,
  type AssetMap,
  type Attachment,
  type Flow,
  type Review,
  type CanvasToolName,
  type ClientMessage,
  type ModelRef,
  type PromptContext,
  type ProviderInfo,
  type ServerMessage,
  type SessionSummary,
  type SkillSummary,
  type ToolName,
  type Usage,
  type Workspace,
} from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { CopyCommand } from "./ClaudeCode";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert";
import { Button } from "./components/ui/button";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "./components/ui/select";
import { Textarea } from "./components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/ui/tooltip";
import { CompanionConnection, type ConnStatus } from "./connection";
import { parseMarkdown, type Inline } from "./markdown";
import { DesignSystemPanel } from "./DesignSystem";
import { FlowCard } from "./Flow";
import { readImage } from "./attachments";
import { GettingStarted } from "./GettingStarted";
import { ReviewCard } from "./Review";
import { Switch } from "./components/ui/switch";
import { cn } from "./lib/utils";
import { ModelPicker, ModelsPanel, modelLabel } from "./Models";
import { Panel } from "./Panel";
import { ProjectPanel } from "./ProjectPanel";
import { Pairing, WaitingForCompanion } from "./Setup";
import { SkillsPanel } from "./Skills";

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "tool"; callId: string; name: string; detail: string; state: "running" | "ok" | "error" }
  | { kind: "error" | "info"; text: string };

const COMMANDS = [
  { name: "/init", help: "Inspect the file and write the project brief" },
  { name: "/review", help: "Review and polish the selection (or the last design)" },
  { name: "/responsive", help: "/responsive [mobile tablet desktop]: versions of the selection for other screens; /responsive sync: carry hand edits of one breakpoint to the others" },
  { name: "/states", help: "Empty, loading, error… states of the selected screen" },
  { name: "/dark", help: "Copy the selection into dark mode and check contrast" },
  { name: "/explore", help: "/explore <what>: 3 different design directions" },
  { name: "/audit", help: "Bind values to tokens and find design-system drift (selection or page)" },
  { name: "/handoff", help: "Annotations, code export (React) and a spec page for the selected screens" },
  { name: "/brand", help: "/brand <url>: set up the design system from a website's brand" },
  { name: "/translate", help: "/translate <language>: translated copies of the selected frames, layout checked" },
  { name: "/organize", help: "Pages (Cover, Flows, Screens, Archive…), clear names and a cover" },
  { name: "/snapshot", help: "/snapshot [title]: save a named version in the file history" },
  { name: "/selftest", help: "Check every canvas tool in this Figma (scratch page, removed afterwards)" },
  { name: "/kit", help: "/kit [push|pull]: share the design system, brief, memory and project skills through this file" },
  { name: "/comments", help: "/comments [file link]: work through the file's open comments and reply" },
  { name: "/usability-test", help: "/usability-test [task]: simulated users walk the prototype and report where they get stuck" },
  { name: "/compact", help: "Summarize this session into a fresh one" },
  { name: "/remember", help: "/remember <text>: save to project memory" },
  { name: "/clear", help: "Start a new session" },
  { name: "/help", help: "List commands" },
];

/** One-tap edits offered while layers are selected. */
const SELECTION_SUGGESTIONS = [
  "Tighten the spacing",
  "More whitespace and clearer hierarchy",
  "Make a dark version",
  "Use the design system's components and tokens",
  "Make a mobile version (390px)",
  "Give me 3 variations",
];

const NEW_SESSION = "__new__";

const toMain = (msg: UiToMain) => parent.postMessage({ pluginMessage: msg }, "*");

export function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [projectId, setProjectId] = useState("");
  const [context, setContext] = useState<PromptContext>({ fileName: "", pageName: "", selection: [] });
  const [status, setStatus] = useState<ConnStatus>("offline");
  const [connectKey, setConnectKey] = useState(0);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  /** Model for the next prompt. Changing it also saves it as the default. */
  const [model, setModel] = useState<ModelRef | null>(null);
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<(Usage & { costUsd?: number }) | null>(null);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [showProject, setShowProject] = useState(false);
  const [showModels, setShowModels] = useState(false);
  const [showDesign, setShowDesign] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  const [mcpUrl, setMcpUrl] = useState("");
  const [flow, setFlow] = useState<Flow | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  /** A picture of the HTML the model is still writing. */
  const [draft, setDraft] = useState<{ image: string; width: number; height: number } | null>(null);
  /** The review card belongs to an earlier turn than the one now running or last run. */
  const [reviewStale, setReviewStale] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [update, setUpdate] = useState("");
  const lastMcpCall = useRef(0);

  const conn = useRef<CompanionConnection | null>(null);
  const handler = useRef<(msg: ServerMessage) => void>(() => {});
  const logRef = useRef<HTMLDivElement>(null);
  const send = (msg: ClientMessage) => conn.current?.send(msg);

  // ----- messages from the plugin main thread -----
  useEffect(() => {
    window.onmessage = (ev: MessageEvent) => {
      const msg = ev.data?.pluginMessage as MainToUi | undefined;
      if (!msg) return;
      if (msg.type === "init") {
        setProjectId(msg.projectId);
        setToken(msg.token);
        setContext(msg.context);
        setReady(true);
      } else if (msg.type === "context") {
        setContext(msg.context);
        // Tell the companion this file is the one being worked on (routes Claude Code's tool calls).
        send({ type: "focus", context: msg.context });
      } else if (msg.type === "undo_state") {
        setUndoAvailable(msg.available);
      } else if (msg.type === "tool_done") {
        updateTool(msg.callId, msg.ok ? "ok" : "error");
        send(msg.ok ? { type: "tool_result", callId: msg.callId, ok: true, result: msg.result } : { type: "tool_result", callId: msg.callId, ok: false, error: msg.error });
      }
    };
    toMain({ type: "ready" });
  }, []);

  // ----- connection to the companion -----
  useEffect(() => {
    if (!ready || !token) return;
    const c = new CompanionConnection(token, projectId, (m) => handler.current(m), setStatus);
    conn.current = c;
    return () => c.close();
  }, [ready, token, projectId, connectKey]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [items]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const push = (item: ChatItem) => setItems((prev) => [...prev, item]);

  // The connection outlives renders, so route messages through a ref to the latest handler.
  handler.current = (msg: ServerMessage) => {
    switch (msg.type) {
      case "hello_ok":
        setUpdate(msg.update ?? "");
        setProviders(msg.providers);
        setModel(msg.defaultModel);
        setMcpUrl(msg.mcpUrl);
        send({ type: "focus", context });
        send({ type: "list_sessions" });
        send({ type: "get_workspace" });
        break;
      case "providers":
        setProviders(msg.providers);
        // Keep the current choice while its provider is still usable.
        setModel((cur) => (cur && msg.providers.some((p) => p.id === cur.provider && p.ready) ? cur : msg.defaultModel));
        setNotice("");
        break;
      case "auth_error":
        setNotice(msg.message);
        break;
      case "api_key_saved":
        setNotice("");
        setToast(msg.storage === "keychain" ? "Key saved to the OS keychain" : "Saved to ~/.9design/config.json");
        break;
      case "session":
        setSession(msg.session);
        setSessions((prev) => [msg.session, ...prev.filter((s) => s.id !== msg.session.id)]);
        break;
      case "sessions":
        setSessions(msg.items);
        break;
      case "history":
        setItems(
          msg.items.map((h): ChatItem =>
            h.role === "tool"
              ? { kind: "tool", callId: "", name: h.name, detail: "", state: "ok" }
              : h.role === "assistant"
                ? { kind: "assistant", text: h.text, ...(h.model ? { model: h.model } : {}) }
                : { kind: "user", text: h.text },
          ),
        );
        break;
      case "text_delta":
        setItems((prev) => {
          const last = prev[prev.length - 1];
          if (last?.kind === "assistant") return [...prev.slice(0, -1), { ...last, text: last.text + msg.text }];
          return [...prev, { kind: "assistant", text: msg.text, model: modelLabel(providers, model) }];
        });
        break;
      case "tool_call":
        if (msg.source === "mcp") {
          // Announce Claude Code once per burst of activity.
          if (Date.now() - lastMcpCall.current > 60_000) push({ kind: "info", text: "Claude Code is working on this file…" });
          lastMcpCall.current = Date.now();
        }
        handleToolCall(msg.callId, msg.name, msg.input, msg.assets ?? {});
        break;
      case "draft_preview":
        setDraft(msg.image ? { image: msg.image, width: msg.width ?? 1, height: msg.height ?? 1 } : null);
        break;
      case "turn_end":
        setBusy(false);
        setDraft(null);
        toMain({ type: "turn_boundary", end: true });
        if (msg.usage.inputTokens || msg.usage.outputTokens) setUsage({ ...msg.usage, ...(msg.costUsd !== undefined ? { costUsd: msg.costUsd } : {}) });
        break;
      case "workspace":
        setWorkspace(msg.workspace);
        break;
      case "review":
        setReview(msg.review);
        setReviewStale(false);
        break;
      case "flow": {
        // Announce each page as its build starts.
        const started = msg.flow?.pages.find((p, i) => p.status === "building" && flow?.pages[i]?.status !== "building");
        const label = { flow: "Page", responsive: "Version", states: "State", directions: "Direction" }[msg.flow?.kind ?? "flow"];
        if (started && msg.flow) push({ kind: "info", text: `${label} ${msg.flow.pages.indexOf(started) + 1}/${msg.flow.pages.length} · ${started.name}` });
        setFlow(msg.flow);
        break;
      }
      case "notice":
        // Reports (several lines, e.g. /selftest) stay in the chat; a 4s toast is too short to read them.
        if (msg.text.includes("\n")) push({ kind: "info", text: msg.text });
        else setToast(msg.text);
        break;
      case "error":
        if (needsSetup || showModels || showDesign || showSkills) setNotice(msg.message);
        else push({ kind: "error", text: msg.message });
        break;
    }
  };

  function handleToolCall(callId: string, name: string, input: unknown, assets: AssetMap) {
    const schema = TOOL_INPUTS[name as ToolName] ?? INTERNAL_TOOL_INPUTS[name as keyof typeof INTERNAL_TOOL_INPUTS];
    push({ kind: "tool", callId, name, detail: describeTool(name, input), state: "running" });
    const parsed = schema?.safeParse(input);
    if (!parsed?.success) {
      updateTool(callId, "error");
      send({ type: "tool_result", callId, ok: false, error: parsed ? parsed.error.message : `Unknown tool ${name}` });
      return;
    }
    toMain({ type: "run_tool", callId, name: name as CanvasToolName, input: parsed.data, assets });
  }

  function updateTool(callId: string, state: "ok" | "error") {
    setItems((prev) => prev.map((it) => (it.kind === "tool" && it.callId === callId ? { ...it, state } : it)));
  }

  function savePairToken(value: string) {
    const t = value.trim();
    if (!t) return;
    toMain({ type: "save_token", token: t });
    setNotice("");
    setToken(t);
    setConnectKey((k) => k + 1);
  }

  function newSession() {
    setSession(null);
    setItems([]);
    setUsage(null);
    setFlow(null);
    setReview(null);
  }

  /** A flow being built keeps the chat busy across its page turns. */
  const working = busy || flow?.status === "building" || review?.status === "reviewing" || review?.status === "fixing";

  // A turn does not survive a lost connection (a restarted companion starts with no turns),
  // so end it here; otherwise the chat waits for a turn_end that never comes.
  useEffect(() => {
    if (status !== "offline" || !working) return;
    setBusy(false);
    setDraft(null);
    setFlow((f) => (f?.status === "building" ? { ...f, status: "paused" } : f));
    setReview((r) => (r && (r.status === "reviewing" || r.status === "fixing") ? { ...r, status: "stopped" } : r));
    setItems((prev) => prev.map((i) => (i.kind === "tool" && i.state === "running" ? { ...i, state: "error" } : i)));
    push({ kind: "info", text: "Lost the connection to the companion, so this turn stopped. Send the prompt again once it is back." });
    toMain({ type: "turn_boundary", end: true });
  }, [status]);

  function sendPrompt(text: string, attachments: Attachment[] = []) {
    if (working) return;
    const command = text.split(/\s+/, 1)[0]!.toLowerCase();
    if (command === "/clear") return newSession();
    if (command === "/help") return push({ kind: "info", text: COMMANDS.map((c) => `${c.name}  ${c.help}`).join("\n") });
    toMain({ type: "turn_boundary", end: false });
    push({ kind: "user", text: attachments.length ? `${text}\n📎 ${attachments.length} image${attachments.length > 1 ? "s" : ""}` : text });
    setBusy(true);
    setUsage(null);
    setReviewStale(!!review);
    send({ type: "prompt", sessionId: session?.id ?? null, text, context, model, ...(attachments.length ? { attachments } : {}) });
  }

  const needsSetup = providers.length > 0 && !providers.some((p) => p.ready);
  const chooseModel = (ref: ModelRef) => {
    setModel(ref);
    send({ type: "set_default_model", model: ref });
  };
  const toastView = toast && (
    <div className="pointer-events-none fixed inset-x-3 bottom-24 z-50 flex justify-center">
      <div className="rounded-md bg-foreground px-3 py-2 text-xs text-background shadow-lg">{toast}</div>
    </div>
  );

  // ----- screens -----
  let screen: ReactNode;
  if (!ready) screen = <div className="flex h-full items-center justify-center text-muted-foreground">Loading…</div>;
  else if (!token || status === "unauthorized") screen = <Pairing error={status === "unauthorized" ? notice || "Pairing failed." : ""} onSubmit={savePairToken} />;
  else if (status !== "authed") screen = <WaitingForCompanion onReset={() => setToken("")} />;
  else if (needsSetup)
    screen = (
      <Panel title="Connect a model">
        <ModelsPanel providers={providers} send={send} error={notice} />
      </Panel>
    );
  else if (showModels)
    screen = (
      <Panel title="Models" onClose={() => setShowModels(false)}>
        <ModelsPanel providers={providers} send={send} error={notice} photos={workspace?.photos} workspace={workspace} />
      </Panel>
    );
  else if (showDesign)
    screen = (
      <DesignSystemPanel
        state={workspace?.designSystem ?? null}
        send={send}
        error={notice}
        onClose={() => {
          setShowDesign(false);
          setNotice("");
        }}
      />
    );
  else if (showSkills)
    screen = (
      <SkillsPanel
        workspace={workspace}
        send={send}
        error={notice}
        onClose={() => {
          setShowSkills(false);
          setNotice("");
        }}
      />
    );
  else if (showProject)
    screen = <ProjectPanel workspace={workspace} send={send} onClose={() => setShowProject(false)} terminalCommand={mcpUrl ? <CopyCommand url={mcpUrl} token={token} /> : null} />;
  else
    screen = (
      <div className="flex h-full flex-col">
        <header className="flex h-11 shrink-0 items-center gap-1.5 border-b px-2">
          <span className="size-2 shrink-0 rounded-full bg-success" title={`Connected · ${modelLabel(providers, model)}`} />
          <Select
            value={session?.id ?? NEW_SESSION}
            disabled={working}
            onValueChange={(id) => {
              if (typeof id !== "string") return;
              if (id === NEW_SESSION) newSession();
              else send({ type: "load_session", sessionId: id });
            }}
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1 border-transparent shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent">
              <SelectValue>{(id: string) => sessions.find((s) => s.id === id)?.title ?? "New session"}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value={NEW_SESSION}>New session</SelectItem>
              {sessions.length > 0 && <SelectSeparator />}
              {sessions.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <IconButton label="New session" onClick={newSession} disabled={working}>
            <PlusIcon />
          </IconButton>
          <IconButton label="Models: API keys and signed-in CLIs" onClick={() => setShowModels(true)}>
            <CpuIcon />
          </IconButton>
          <IconButton label="Design system: style, colors, fonts and tokens" onClick={() => setShowDesign(true)}>
            <PaletteIcon />
          </IconButton>
          <IconButton label="Skills: design guides the agent follows; add your own from GitHub" onClick={() => setShowSkills(true)}>
            <WandSparklesIcon />
          </IconButton>
          <IconButton label="Project: brief, instructions and memory" onClick={() => setShowProject(true)}>
            <FolderIcon />
          </IconButton>
        </header>

        <div ref={logRef} className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          {update && (
            <Alert>
              <SparklesIcon />
              <AlertTitle>9design {update} is available</AlertTitle>
              <AlertDescription>
                <p>
                  Update the companion with <code className="rounded bg-muted px-1 font-mono text-xs">npm i -g @9design/companion</code>, then restart it.
                </p>
              </AlertDescription>
            </Alert>
          )}
          {items.length === 0 && (
            <GettingStarted
              modelReady={providers.some((p) => p.ready)}
              hasDesignSystem={!!workspace?.designSystem}
              hasBrief={!!workspace?.brief.trim()}
              onModels={() => setShowModels(true)}
              onDesignSystem={() => setShowDesign(true)}
              onSend={(text) => sendPrompt(text)}
            />
          )}
          {items.map((it, i) => (
            <ChatRow key={i} item={it} />
          ))}
          {working && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" /> {draft ? "Drafting… (preview, not in Figma yet)" : "Working…"}
            </div>
          )}
          {working && draft && (
            <img
              src={`data:image/jpeg;base64,${draft.image}`}
              alt="Draft of the design being written"
              className="max-h-80 w-full rounded-md border object-contain object-top"
              style={{ aspectRatio: `${draft.width} / ${draft.height}` }}
            />
          )}
          {usage && (
            <div className="text-right text-[11px] text-muted-foreground">
              {usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens} in ({usage.cacheReadTokens} cached) · {usage.outputTokens} out
              {usage.costUsd !== undefined && ` · ≈ $${usage.costUsd < 0.01 ? usage.costUsd.toFixed(4) : usage.costUsd.toFixed(2)}`}
            </div>
          )}
        </div>

        {flow && (
          <FlowCard
            flow={flow}
            working={working}
            onShow={(id) => toMain({ type: "show_node", id })}
            onContinue={() => send({ type: "continue_flow", context, model })}
          />
        )}
        {undoAvailable && !working && (
          <div className="mx-2 mb-2 flex shrink-0 items-center justify-between gap-2 rounded-md border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
            <span>Not what you wanted?</span>
            <Button variant="outline" size="xs" onClick={() => toMain({ type: "undo_turn" })}>
              <Undo2Icon /> Undo AI changes
            </Button>
          </div>
        )}
        {review && (
          <ReviewCard review={review} stale={reviewStale} onShow={(id) => toMain({ type: "show_node", id })} onDismiss={() => setReview(null)} />
        )}
        <Composer
          skills={workspace?.skills ?? []}
          busy={working}
          context={context}
          onSend={sendPrompt}
          onStop={() => send({ type: "abort" })}
          autoReview={workspace?.autoReview ?? true}
          onAutoReview={(enabled) => send({ type: "set_auto_review", enabled })}
          picker={<ModelPicker providers={providers} value={model} onChange={chooseModel} disabled={working} />}
        />
      </div>
    );

  return (
    <TooltipProvider>
      {screen}
      {toastView}
    </TooltipProvider>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} disabled={disabled} />}>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.t === "bold" ? <strong key={i} className="font-semibold">{p.v}</strong> : p.t === "code" ? <code key={i} className="rounded bg-muted px-1 font-mono text-[12px]">{p.v}</code> : <span key={i}>{p.v}</span>,
      )}
    </>
  );
}

/** Assistant replies: the Markdown subset models use (see markdown.ts), as React elements. */
function Markdown({ text }: { text: string }) {
  return (
    <>
      {parseMarkdown(text).map((b, i) =>
        b.k === "code" ? (
          <pre key={i} className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap">{b.v}</pre>
        ) : b.k === "table" ? (
          <div key={i} className="overflow-x-auto">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr>{b.head.map((c, j) => <th key={j} className="border-b px-1.5 py-1 text-left font-medium"><InlineText parts={c} /></th>)}</tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="border-b px-1.5 py-1 align-top"><InlineText parts={c} /></td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ) : (
          <p key={i} className="whitespace-pre-wrap"><InlineText parts={b.inline} /></p>
        ),
      )}
    </>
  );
}

function ChatRow({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case "user":
      return <div className="max-w-[85%] self-end rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap break-words">{item.text}</div>;
    case "assistant":
      return (
        <div className="flex flex-col gap-1 text-sm break-words">
          {item.model && <span className="text-[11px] text-muted-foreground">{item.model}</span>}
          <Markdown text={item.text} />
        </div>
      );
    case "tool":
      return (
        <div className={cn("flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground", item.state === "error" && "text-destructive-foreground")}>
          {item.state === "running" ? <Loader2Icon className="size-3 animate-spin" /> : item.state === "ok" ? <CheckIcon className="size-3 text-success" /> : <XIcon className="size-3" />}
          {item.name} {item.detail}
        </div>
      );
    case "error":
      return <div className="text-sm whitespace-pre-wrap text-destructive-foreground">{item.text}</div>;
    case "info":
      return <div className="font-mono text-[11px] whitespace-pre-wrap text-muted-foreground">{item.text}</div>;
  }
}

function describeTool(name: string, input: unknown): string {
  const i = (input ?? {}) as { nodes?: unknown[]; changes?: unknown[]; delete?: unknown[]; name?: string; interactions?: unknown[]; tracks?: unknown[]; styles?: unknown[] };
  if (name === "render" && Array.isArray(i.nodes)) return `${i.nodes.length} nodes`;
  if (name === "update") return `${i.changes?.length ?? 0} changes${i.delete?.length ? `, ${i.delete.length} deleted` : ""}`;
  if (name === "load_skill" && i.name) return i.name;
  if (name === "prototype") return `${i.interactions?.length ?? 0} interactions`;
  if (name === "motion") return `${(i.tracks?.length ?? 0) + (i.styles?.length ?? 0)} animations`;
  return "";
}

function Composer({
  skills,
  busy,
  context,
  onSend,
  onStop,
  picker,
  autoReview,
  onAutoReview,
}: {
  skills: SkillSummary[];
  busy: boolean;
  context: PromptContext;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
  picker: ReactNode;
  autoReview: boolean;
  onAutoReview: (enabled: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachError, setAttachError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const addFiles = async (list: ArrayLike<File>) => {
    const files = Array.from(list);
    setAttachError("");
    for (const f of files) {
      if (!f.type.startsWith("image/")) continue;
      try {
        const a = await readImage(f);
        setAttachments((prev) => (prev.length >= 4 ? prev : [...prev, a]));
      } catch (err) {
        setAttachError(err instanceof Error ? err.message : String(err));
      }
    }
  };
  const submit = () => {
    if (busy || !text.trim()) return;
    onSend(text.trim(), attachments);
    setText("");
    setAttachments([]);
  };
  const sel = context.selection;
  // Slash suggestions: commands, then skills (/<name> applies a skill to this prompt).
  const all = [...COMMANDS, ...skills.map((s) => ({ name: `/${s.name}`, help: `Skill · ${s.description}` }))];
  const suggestions = text.startsWith("/") && !text.includes(" ") ? all.filter((c) => c.name.startsWith(text.toLowerCase())).slice(0, 8) : [];
  return (
    <footer className="flex shrink-0 flex-col gap-2 border-t p-2">
      {suggestions.length > 0 && (
        <div className="flex flex-col rounded-md border bg-popover p-1 shadow-md">
          {suggestions.map((c) => (
            <button
              key={c.name}
              className="flex items-baseline gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
              onClick={() => setText(c.name === "/remember" || c.help.startsWith("Skill") ? `${c.name} ` : c.name)}
            >
              <span className="shrink-0 font-medium">{c.name}</span>
              <span className="truncate text-xs text-muted-foreground">{c.help}</span>
            </button>
          ))}
        </div>
      )}
      <div className="truncate text-xs text-muted-foreground">
        {sel.length ? (
          <>
            Editing <span className="font-medium text-foreground">{sel.map((s) => s.name).join(", ")}</span> · only the selection changes
          </>
        ) : (
          `Page: ${context.pageName} · select a layer to edit it`
        )}
      </div>
      {sel.length > 0 && !text && !busy && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {SELECTION_SUGGESTIONS.map((s) => (
            <Button key={s} variant="outline" size="xs" className="rounded-full font-normal" onClick={() => setText(s)}>
              {s}
            </Button>
          ))}
        </div>
      )}
      <div
        className="flex flex-col rounded-lg border shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }}
      >
        {attachments.length > 0 && (
          <div className="flex gap-2 px-2 pt-2">
            {attachments.map((a, i) => (
              <div key={i} className="relative">
                <img src={`data:${a.mediaType};base64,${a.data}`} alt={a.name ?? "attachment"} className="size-12 rounded-md border object-cover" />
                <button
                  aria-label="Remove image"
                  className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background"
                  onClick={() => setAttachments(attachments.filter((_, j) => j !== i))}
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <Textarea
          value={text}
          rows={3}
          className="min-h-16 border-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
          placeholder={sel.length ? "Describe changes to the selection… (/ for commands)" : "Describe what to design… (/ for commands)"}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
            if (files.length) {
              e.preventDefault();
              void addFiles(files);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center gap-2 p-1.5">
          <div className="flex min-w-0 flex-1">{picker}</div>
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} />
          <Button variant="ghost" size="icon-sm" aria-label="Attach images" title="Attach images (or paste / drop them)" onClick={() => fileInput.current?.click()}>
            <PaperclipIcon />
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                  <Switch size="sm" checked={autoReview} onCheckedChange={(v) => onAutoReview(v)} />
                  Review
                </label>
              }
            />
            <TooltipContent>Review each new design with fresh eyes, then fix what the reviewer finds (uses more tokens)</TooltipContent>
          </Tooltip>
          {busy ? (
            <Button variant="destructive" size="icon-sm" aria-label="Stop" onClick={onStop}>
              <SquareIcon className="fill-current" />
            </Button>
          ) : (
            <Button size="icon-sm" aria-label="Send" onClick={submit} disabled={!text.trim()}>
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
    </footer>
  );
}
