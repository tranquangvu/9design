import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import {
  INTERNAL_TOOL_INPUTS,
  TOOL_INPUTS,
  type CanvasToolName,
  type AssetMap,
  type ClientMessage,
  type ModelRef,
  type ProviderInfo,
  type PromptContext,
  type ServerMessage,
  type SessionSummary,
  type ToolName,
  type Usage,
  type Workspace,
} from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { CompanionConnection, type ConnStatus } from "./connection";
import { DesignSystemPanel } from "./DesignSystem";
import { ProjectPanel } from "./ProjectPanel";
import { CopyCommand } from "./ClaudeCode";
import { ModelPicker, ModelsPanel, modelLabel } from "./Models";
import { Pairing, WaitingForCompanion } from "./Setup";

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "tool"; callId: string; name: string; detail: string; state: "running" | "ok" | "error" }
  | { kind: "error" | "info"; text: string };

const COMMANDS = [
  { name: "/init", help: "Inspect the file and write the project brief" },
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
  const [usage, setUsage] = useState<Usage | null>(null);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [showProject, setShowProject] = useState(false);
  const [showModels, setShowModels] = useState(false);
  const [showDesign, setShowDesign] = useState(false);
  const [mcpUrl, setMcpUrl] = useState("");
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
      } else if (msg.type === "tool_done") {
        updateTool(msg.callId, msg.ok ? "ok" : "error");
        send(
          msg.ok
            ? { type: "tool_result", callId: msg.callId, ok: true, result: msg.result }
            : { type: "tool_result", callId: msg.callId, ok: false, error: msg.error },
        );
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
      case "turn_end":
        setBusy(false);
        if (msg.usage.inputTokens || msg.usage.outputTokens) setUsage(msg.usage);
        break;
      case "workspace":
        setWorkspace(msg.workspace);
        break;
      case "notice":
        setToast(msg.text);
        break;
      case "error":
        if (needsSetup || showModels || showDesign) setNotice(msg.message);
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
  }

  function sendPrompt(text: string) {
    if (busy) return;
    const command = text.split(/\s+/, 1)[0]!.toLowerCase();
    if (command === "/clear") return newSession();
    if (command === "/help") return push({ kind: "info", text: COMMANDS.map((c) => `${c.name}  ${c.help}`).join("\n") });
    push({ kind: "user", text });
    setBusy(true);
    setUsage(null);
    send({ type: "prompt", sessionId: session?.id ?? null, text, context, model });
  }

  const needsSetup = providers.length > 0 && !providers.some((p) => p.ready);
  const chooseModel = (ref: ModelRef) => {
    setModel(ref);
    send({ type: "set_default_model", model: ref });
  };

  // ----- screens -----
  if (!ready) return <div class="center muted">Loading…</div>;
  if (!token || status === "unauthorized") {
    return <Pairing error={status === "unauthorized" ? notice || "Pairing failed." : ""} onSubmit={savePairToken} />;
  }
  if (status !== "authed") return <WaitingForCompanion onReset={() => setToken("")} />;
  if (needsSetup) {
    return (
      <div class="panel">
        <header>
          <strong class="grow">Connect a model</strong>
        </header>
        <div class="panel-body">
          <ModelsPanel providers={providers} send={send} error={notice} />
        </div>
      </div>
    );
  }
  if (showModels) {
    return (
      <div class="panel">
        <header>
          <strong class="grow">Models</strong>
          <button class="ghost" onClick={() => setShowModels(false)}>
            Done
          </button>
        </header>
        <div class="panel-body">
          <ModelsPanel providers={providers} send={send} error={notice} />
        </div>
      </div>
    );
  }
  if (showDesign) {
    return (
      <>
        <DesignSystemPanel
          state={workspace?.designSystem ?? null}
          send={send}
          error={notice}
          onClose={() => {
            setShowDesign(false);
            setNotice("");
          }}
        />
        {toast && <div class="toast">{toast}</div>}
      </>
    );
  }
  if (showProject) {
    return (
      <ProjectPanel
        workspace={workspace}
        send={send}
        onClose={() => setShowProject(false)}
        terminalCommand={mcpUrl ? <CopyCommand url={mcpUrl} token={token} /> : null}
      />
    );
  }
  const currentLabel = modelLabel(providers, model);

  return (
    <div class="app">
      <header>
        <span class="dot" title={`Connected · ${currentLabel}`} />
        <select
          value={session?.id ?? ""}
          onChange={(e) => {
            const id = (e.target as HTMLSelectElement).value;
            if (id) send({ type: "load_session", sessionId: id });
            else newSession();
          }}
          disabled={busy}
        >
          <option value="">New session</option>
          {sessions.map((s) => (
            <option value={s.id}>{s.title}</option>
          ))}
        </select>
        <button class="ghost" onClick={newSession} disabled={busy} title="New session">
          +
        </button>
        <button class="ghost" onClick={() => setShowModels(true)} title="API keys and signed-in CLIs">
          Models
        </button>
        <button class="ghost" onClick={() => setShowDesign(true)} title="Style, colors, fonts and tokens the agent designs with">
          Design
        </button>
        <button class="ghost" onClick={() => setShowProject(true)} title="Project brief, memory and skills">
          Project
        </button>
      </header>

      <div class="log" ref={logRef}>
        {items.length === 0 && workspace && !workspace.designSystem && (
          <div class="ds-cta">
            <strong>Start with a design system</strong>
            <span class="muted small">Pick a style, colors, fonts and radius. The agent follows them in every design, and the file gets matching variables, text styles and a style guide.</span>
            <button onClick={() => setShowDesign(true)}>Set up design system</button>
          </div>
        )}
        {items.length === 0 && (
          <div class="empty muted">
            Describe a screen or component. Select a frame first to edit it.
            <br />
            <br />
            e.g. “A pricing page for a note-taking app with 3 tiers”
            <br />
            <br />
            New project? Run <code>/init</code> so the agent learns your file.
            <br />
            <br />
            <span class="small">Pick the model for each prompt below the input. Different models are good at different things; switching keeps the conversation.</span>
          </div>
        )}
        {items.map((it) =>
          it.kind === "tool" ? (
            <div class={`tool ${it.state}`}>
              {it.state === "running" ? "…" : it.state === "ok" ? "✓" : "✗"} {it.name} {it.detail}
            </div>
          ) : (
            <div class={`msg ${it.kind}`}>
              {it.kind === "assistant" && it.model && <div class="model-tag">{it.model}</div>}
              {it.text}
            </div>
          ),
        )}
        {busy && <div class="muted thinking">Working…</div>}
        {usage && (
          <div class="usage muted">
            {usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens} in ({usage.cacheReadTokens} cached) · {usage.outputTokens} out
          </div>
        )}
      </div>

      {toast && <div class="toast">{toast}</div>}
      <Composer
        busy={busy}
        context={context}
        onSend={sendPrompt}
        onStop={() => send({ type: "abort" })}
        picker={<ModelPicker providers={providers} value={model} onChange={chooseModel} disabled={busy} />}
      />
    </div>
  );
}

function describeTool(name: string, input: unknown): string {
  const i = (input ?? {}) as { nodes?: unknown[]; changes?: unknown[]; delete?: unknown[]; name?: string };
  if (name === "render" && Array.isArray(i.nodes)) return `${i.nodes.length} nodes`;
  if (name === "update") return `${i.changes?.length ?? 0} changes${i.delete?.length ? `, ${i.delete.length} deleted` : ""}`;
  if (name === "load_skill" && i.name) return i.name;
  return "";
}

function Composer({
  busy,
  context,
  onSend,
  onStop,
  picker,
}: {
  busy: boolean;
  context: PromptContext;
  onSend: (text: string) => void;
  onStop: () => void;
  picker: ComponentChildren;
}) {
  const [text, setText] = useState("");
  const submit = () => {
    if (busy || !text.trim()) return;
    onSend(text.trim());
    setText("");
  };
  const sel = context.selection;
  const suggestions = text.startsWith("/") && !text.includes(" ") ? COMMANDS.filter((c) => c.name.startsWith(text.toLowerCase())) : [];
  return (
    <footer>
      {suggestions.length > 0 && (
        <div class="suggestions">
          {suggestions.map((c) => (
            <button class="ghost suggestion" onClick={() => setText(c.name === "/remember" ? "/remember " : c.name)}>
              <strong>{c.name}</strong> <span class="muted">{c.help}</span>
            </button>
          ))}
        </div>
      )}
      <div class="selection muted">
        {sel.length ? (
          <>
            Editing <strong>{sel.map((s) => s.name).join(", ")}</strong> · only the selection changes
          </>
        ) : (
          `Page: ${context.pageName} · select a layer to edit it`
        )}
      </div>
      {sel.length > 0 && !text && !busy && (
        <div class="quick">
          {SELECTION_SUGGESTIONS.map((s) => (
            <button class="ghost chip" onClick={() => setText(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <textarea
        value={text}
        placeholder={sel.length ? "Describe changes to the selection… (/ for commands)" : "Describe what to design… (/ for commands)"}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        rows={3}
      />
      <div class="composer-bar">
        {picker}
        {busy ? (
          <button class="danger" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button onClick={submit} disabled={!text.trim()}>
            Send
          </button>
        )}
      </div>
    </footer>
  );
}
