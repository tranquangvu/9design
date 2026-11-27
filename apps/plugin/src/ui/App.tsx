import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CheckIcon, ChevronRightIcon, CpuIcon, FolderIcon, Loader2Icon, Maximize2Icon, PaletteIcon, PlusIcon, SparklesIcon, Undo2Icon, WandSparklesIcon, XIcon } from "lucide-react";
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
import { ScrollArea } from "./components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/ui/tooltip";
import { CompanionConnection, type ConnStatus } from "./connection";
import { parseMarkdown, type Inline } from "./markdown";
import { DesignSystemPanel } from "./DesignSystem";
import { FlowCard } from "./Flow";
import type { TextFile } from "./attachments";
import { activityLabel, foldRepeats, isHiddenTool } from "./activity";
import { Composer } from "./Composer";
import { GettingStarted } from "./GettingStarted";
import { ReviewCard } from "./Review";
import { cn } from "./lib/utils";
import { ModelPicker, ModelsPanel, modelLabel } from "./Models";
import { Panel } from "./Panel";
import { ProjectPanel } from "./ProjectPanel";
import { Pairing, WaitingForCompanion } from "./Setup";
import { SkillsPanel } from "./Skills";

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "tool"; callId: string; name: string; label: string; state: "running" | "ok" | "error" }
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
  const [prefs, setPrefs] = useState<Record<string, unknown>>({});
  const [hasDesigns, setHasDesigns] = useState(false);
  /** The draft preview fills the window. */
  const [draftOpen, setDraftOpen] = useState(false);
  /** /selftest: one progress line instead of every tool call. */
  const [quiet, setQuiet] = useState<{ done: number; label: string } | null>(null);
  const quietRef = useRef(false);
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
        setPrefs(msg.prefs ?? {});
        setHasDesigns(!!msg.hasDesigns);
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
          msg.items
            .filter((h) => h.role !== "tool" || !isHiddenTool(h.name))
            .map((h): ChatItem =>
              h.role === "tool"
                ? { kind: "tool", callId: "", name: h.name, label: activityLabel(h.name), state: "ok" }
                : h.role === "assistant"
                  ? { kind: "assistant", text: h.text, ...(h.model ? { model: h.model } : {}) }
                  : { kind: "user", text: h.text },
            ),
        );
        // The undo step belongs to the turn just run in another session.
        setUndoAvailable(false);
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
        if (!msg.image) setDraftOpen(false);
        break;
      case "turn_end":
        setBusy(false);
        setDraft(null);
        quietRef.current = false;
        setQuiet(null);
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
    if (quietRef.current) setQuiet((q) => ({ done: (q?.done ?? 0) + 1, label: activityLabel(name, input) }));
    else if (!isHiddenTool(name)) push({ kind: "tool", callId, name, label: activityLabel(name, input), state: "running" });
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
    setUndoAvailable(false);
    setSession(null);
    setItems([]);
    setUsage(null);
    setFlow(null);
    setReview(null);
  }

  /** A flow being built keeps the chat busy across its page turns. */
  const working = busy || flow?.status === "building" || review?.status === "reviewing" || review?.status === "fixing";

  // Applying a design system to a file that already had designs leaves those frames on raw values.
  const appliedAt = workspace ? (workspace.designSystem?.appliedAt ?? null) : undefined;
  /** undefined until the first workspace arrives, so loading it does not count as applying. */
  const lastApplied = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (appliedAt === undefined) return;
    if (lastApplied.current !== undefined && appliedAt && appliedAt !== lastApplied.current && hasDesigns)
      push({ kind: "info", text: "The design system is in the file. Designs made before it still use their own colors and sizes: select them and run /audit to bind them to the tokens." });
    lastApplied.current = appliedAt;
  }, [appliedAt]);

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

  function sendPrompt(text: string, attachments: Attachment[] = [], files: TextFile[] = []) {
    if (working) return;
    const command = text.split(/\s+/, 1)[0]!.toLowerCase();
    if (command === "/clear") return newSession();
    if (command === "/help") return push({ kind: "info", text: COMMANDS.map((c) => `${c.name}  ${c.help}`).join("\n") });
    toMain({ type: "turn_boundary", end: false });
    const attached = [attachments.length && `${attachments.length} image${attachments.length > 1 ? "s" : ""}`, files.length && `${files.length} file${files.length > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
    push({ kind: "user", text: attached ? `${text}\n📎 ${attached}` : text });
    quietRef.current = command === "/selftest";
    setQuiet(quietRef.current ? { done: 0, label: "Starting" } : null);
    setBusy(true);
    setUsage(null);
    setReviewStale(!!review);
    send({ type: "prompt", sessionId: session?.id ?? null, text, context, model, ...(attachments.length ? { attachments } : {}), ...(files.length ? { files } : {}) });
  }

  const needsSetup = providers.length > 0 && !providers.some((p) => p.ready);
  // A new project starts with its design system: an empty page, no system yet, the Design editor.
  const dsSkipKey = `ds-skipped:${projectId}`;
  const needsDesignSystem = !!workspace && !workspace.designSystem && (context.editor ?? "figma") === "figma" && !hasDesigns && !prefs[dsSkipKey] && items.length === 0;
  const skipDesignSystem = () => {
    toMain({ type: "set_pref", key: dsSkipKey, value: true });
    setPrefs((p) => ({ ...p, [dsSkipKey]: true }));
  };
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
  else if (needsDesignSystem && !showModels && !showSkills && !showProject)
    screen = <DesignSystemPanel state={null} send={send} error={notice} firstRun onSkip={skipDesignSystem} />;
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
              setUndoAvailable(false);
              if (id === NEW_SESSION) newSession();
              else send({ type: "load_session", sessionId: id });
            }}
          >
            <SelectTrigger
              size="sm"
              title={session?.title ?? "New session"}
              className="max-w-[60%] min-w-0 flex-initial justify-start gap-1 border-transparent px-2 shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent"
            >
              <SelectValue className="flex-initial">{(id: string) => sessions.find((s) => s.id === id)?.title ?? "New session"}</SelectValue>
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
          <div className="flex-1" />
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

        <ScrollArea className="flex-1" viewportRef={logRef}>
        <div className="flex flex-col gap-3 p-3">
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
          {groupItems(items).map((g, gi, all) =>
            g.kind === "run" ? <ToolRun key={g.key} steps={g.steps} live={working && gi === all.length - 1} /> : <ChatRow key={g.key} item={g.item} />,
          )}
          {working && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
              {quiet ? `Self-test · ${quiet.done} checks · ${quiet.label}` : draft ? "Drafting… (preview, not in Figma yet)" : "Working…"}
            </div>
          )}
          {working && draft && (
            <button className="group relative block w-full cursor-zoom-in overflow-hidden rounded-md border" title="Click to enlarge" onClick={() => setDraftOpen(true)}>
              <img
                src={`data:image/jpeg;base64,${draft.image}`}
                alt="Draft of the design being written"
                className="max-h-80 w-full object-contain object-top"
                style={{ aspectRatio: `${draft.width} / ${draft.height}` }}
              />
              <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded bg-foreground/80 px-1.5 py-0.5 text-[11px] text-background opacity-80 group-hover:opacity-100">
                <Maximize2Icon className="size-3" /> Click to enlarge
              </span>
            </button>
          )}
          {usage && (
            <div className="text-right text-[11px] text-muted-foreground">
              {usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens} in ({usage.cacheReadTokens} cached) · {usage.outputTokens} out
              {usage.costUsd !== undefined && ` · ≈ $${usage.costUsd < 0.01 ? usage.costUsd.toFixed(4) : usage.costUsd.toFixed(2)}`}
            </div>
          )}
        </div>
        </ScrollArea>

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
          commands={COMMANDS}
          skills={workspace?.skills ?? []}
          busy={working}
          context={context}
          onSend={sendPrompt}
          onStop={() => send({ type: "abort" })}
          autoReview={workspace?.autoReview ?? true}
          onAutoReview={(enabled) => send({ type: "set_auto_review", enabled })}
          onManageSkills={() => setShowSkills(true)}
          picker={<ModelPicker providers={providers} value={model} onChange={chooseModel} disabled={working} compact />}
        />
      </div>
    );

  return (
    <TooltipProvider>
      {screen}
      {draftOpen && draft && working && <DraftOverlay draft={draft} onClose={() => setDraftOpen(false)} />}
      {toastView}
      <ResizeGrip />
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

function ChatRow({ item }: { item: Exclude<ChatItem, { kind: "tool" }> }) {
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
    case "error":
      return <div className="text-sm whitespace-pre-wrap text-destructive-foreground">{item.text}</div>;
    case "info":
      return <div className="text-xs whitespace-pre-wrap text-muted-foreground">{item.text}</div>;
  }
}

/** A run of tool steps: plain-language lines, repeats folded, a finished run collapsed to one line. */
function ToolRun({ steps, live }: { steps: Extract<ChatItem, { kind: "tool" }>[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const lines = foldRepeats(steps.map((t) => ({ label: t.label, name: t.name, state: t.state })));
  const failed = steps.filter((t) => t.state === "error").length;
  const running = steps.some((t) => t.state === "running");
  // Long finished runs fold into one line; the live one stays open so the user sees progress.
  if (!live && !running && lines.length > 3 && !open)
    return (
      <button className="flex items-center gap-1.5 self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)}>
        <CheckIcon className="size-3 text-success" />
        {steps.length} steps{failed ? ` · ${failed} failed` : ""}
        <ChevronRightIcon className="size-3" />
      </button>
    );
  const shown = live && lines.length > 6 && !open ? lines.slice(-6) : lines;
  return (
    <div className="flex flex-col gap-1">
      {shown.length < lines.length && (
        <button className="self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)}>
          {lines.length - shown.length} earlier steps
        </button>
      )}
      {shown.map((l, i) => (
        <div key={i} title={l.name} className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", l.state === "error" && "text-destructive-foreground")}>
          {l.state === "running" ? <Loader2Icon className="size-3 animate-spin" /> : l.state === "ok" ? <CheckIcon className="size-3 text-success" /> : <XIcon className="size-3" />}
          <span className="truncate">
            {l.label}
            {l.count > 1 && <span className="text-muted-foreground/70"> ×{l.count}</span>}
          </span>
        </div>
      ))}
      {!live && !running && lines.length > 3 && open && (
        <button className="self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)}>
          Hide steps
        </button>
      )}
    </div>
  );
}

/** Chat items with consecutive tool steps grouped into runs. */
function groupItems(items: ChatItem[]): ({ kind: "run"; steps: Extract<ChatItem, { kind: "tool" }>[]; key: number } | { kind: "item"; item: Exclude<ChatItem, { kind: "tool" }>; key: number })[] {
  const out: ReturnType<typeof groupItems> = [];
  items.forEach((it, i) => {
    const last = out[out.length - 1];
    if (it.kind === "tool") {
      if (last?.kind === "run") last.steps.push(it);
      else out.push({ kind: "run", steps: [it], key: i });
    } else out.push({ kind: "item", item: it, key: i });
  });
  return out;
}

/** Drag the bottom-right corner to resize the plugin window; double-click resets it. */
function ResizeGrip() {
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const frame = useRef(0);
  const sizeAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current!;
    return { width: s.w + e.screenX - s.x, height: s.h + e.screenY - s.y };
  };
  return (
    <div
      aria-label="Resize the window"
      title="Drag to resize · double-click to reset"
      className="fixed right-0 bottom-0 z-50 size-4 cursor-nwse-resize touch-none text-muted-foreground/60 hover:text-muted-foreground"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.screenX, y: e.screenY, w: window.innerWidth, h: window.innerHeight };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const size = sizeAt(e);
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => toMain({ type: "resize", ...size }));
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        toMain({ type: "resize", ...sizeAt(e), save: true });
        start.current = null;
      }}
      onDoubleClick={() => toMain({ type: "resize", width: 420, height: 680, save: true })}
    >
      <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
        <path d="M13 6 6 13M13 10l-3 3" />
      </svg>
    </div>
  );
}

/** The draft preview over the whole window: fit to width or 100%, follows the draft as it grows. */
function DraftOverlay({ draft, onClose }: { draft: { image: string; width: number; height: number }; onClose: () => void }) {
  const [actual, setActual] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
        <div className="flex-1 truncate text-sm">Draft · not in Figma yet</div>
        <Button variant="ghost" size="xs" onClick={() => setActual(!actual)}>
          {actual ? "Fit width" : "100%"}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close the preview" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <ScrollArea className="flex-1">
        <img src={`data:image/jpeg;base64,${draft.image}`} alt="Draft of the design being written" className={cn("block", actual ? "max-w-none" : "w-full")} style={actual ? { width: draft.width } : undefined} />
      </ScrollArea>
    </div>
  );
}
