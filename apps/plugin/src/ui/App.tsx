import { useEffect, useRef, useState } from "preact/hooks";
import {
  TOOL_INPUTS,
  type AssetMap,
  type ClaudeCodeStatus,
  type ClientMessage,
  type Engine,
  type PromptContext,
  type ServerMessage,
  type SessionSummary,
  type ToolName,
  type Usage,
  type Workspace,
} from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { CompanionConnection, type ConnStatus } from "./connection";
import { ProjectPanel } from "./ProjectPanel";
import { ClaudeCodeSetup, CopyCommand, EngineChooser } from "./ClaudeCode";
import { ApiKeyForm, Pairing, WaitingForCompanion } from "./Setup";

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; callId: string; name: string; detail: string; state: "running" | "ok" | "error" }
  | { kind: "error" | "info"; text: string };

const COMMANDS = [
  { name: "/init", help: "Inspect the file and write the project brief" },
  { name: "/compact", help: "Summarize this session into a fresh one" },
  { name: "/remember", help: "/remember <text>: save to project memory" },
  { name: "/clear", help: "Start a new session" },
  { name: "/help", help: "List commands" },
];

const toMain = (msg: UiToMain) => parent.postMessage({ pluginMessage: msg }, "*");

export function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [projectId, setProjectId] = useState("");
  const [context, setContext] = useState<PromptContext>({ fileName: "", pageName: "", selection: [] });
  const [status, setStatus] = useState<ConnStatus>("offline");
  const [connectKey, setConnectKey] = useState(0);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [model, setModel] = useState("");
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [showProject, setShowProject] = useState(false);
  const [mcpUrl, setMcpUrl] = useState("");
  /** Who answers chats here: the built-in agent (API key) or the user's own Claude Code (their Claude plan). */
  const [engine, setEngine] = useState<Engine>("api");
  const [claudeCode, setClaudeCode] = useState<ClaudeCodeStatus>({ installed: false, loggedIn: false });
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
        setHasApiKey(msg.hasApiKey);
        setModel(msg.model);
        setMcpUrl(msg.mcpUrl);
        setEngine(msg.engine);
        setClaudeCode(msg.claudeCode);
        send({ type: "focus", context });
        send({ type: "list_sessions" });
        break;
      case "engine":
        setEngine(msg.engine);
        setClaudeCode(msg.claudeCode);
        break;
      case "auth_error":
        setNotice(msg.message);
        break;
      case "api_key_saved":
        setHasApiKey(true);
        setNotice("");
        setToast(msg.storage === "keychain" ? "API key saved to the OS keychain" : "API key saved to ~/.9design/config.json");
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
            h.role === "tool" ? { kind: "tool", callId: "", name: h.name, detail: "", state: "ok" } : { kind: h.role, text: h.text },
          ),
        );
        break;
      case "text_delta":
        setItems((prev) => {
          const last = prev[prev.length - 1];
          if (last?.kind === "assistant") return [...prev.slice(0, -1), { ...last, text: last.text + msg.text }];
          return [...prev, { kind: "assistant", text: msg.text }];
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
        if (needsApiKey) setNotice(msg.message);
        else push({ kind: "error", text: msg.message });
        break;
    }
  };

  function handleToolCall(callId: string, name: string, input: unknown, assets: AssetMap) {
    const schema = TOOL_INPUTS[name as ToolName];
    push({ kind: "tool", callId, name, detail: describeTool(name, input), state: "running" });
    const parsed = schema?.safeParse(input);
    if (!parsed?.success) {
      updateTool(callId, "error");
      send({ type: "tool_result", callId, ok: false, error: parsed ? parsed.error.message : `Unknown tool ${name}` });
      return;
    }
    toMain({ type: "run_tool", callId, name: name as ToolName, input: parsed.data, assets });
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
    send({ type: "prompt", sessionId: session?.id ?? null, text, context });
  }

  const claudeReady = claudeCode.installed && claudeCode.loggedIn;
  const needsApiKey = engine === "api" && !hasApiKey;
  const chooseEngine = (e: Engine) => send({ type: "set_engine", engine: e });

  // ----- screens -----
  if (!ready) return <div class="center muted">Loading…</div>;
  if (!token || status === "unauthorized") {
    return <Pairing error={status === "unauthorized" ? notice || "Pairing failed." : ""} onSubmit={savePairToken} />;
  }
  if (status !== "authed") return <WaitingForCompanion onReset={() => setToken("")} />;
  if (needsApiKey) {
    return (
      <ApiKeyForm
        error={notice}
        claudeCode={claudeCode}
        onSubmit={(key) => send({ type: "set_api_key", key })}
        onUseClaudeCode={() => chooseEngine("claude-code")}
      />
    );
  }
  if (engine === "claude-code" && !claudeReady) {
    return (
      <ClaudeCodeSetup status={claudeCode} onCheck={() => send({ type: "check_claude_code" })} onUseApiKey={() => chooseEngine("api")} />
    );
  }
  if (showProject) {
    return (
      <ProjectPanel
        workspace={workspace}
        send={send}
        onClose={() => setShowProject(false)}
        engine={<EngineChooser engine={engine} status={claudeCode} hasApiKey={hasApiKey} onChange={chooseEngine} />}
        terminalCommand={mcpUrl ? <CopyCommand url={mcpUrl} token={token} /> : null}
      />
    );
  }
  const engineLabel = engine === "claude-code" ? `Claude Code${claudeCode.plan ? ` · ${claudeCode.plan}` : ""}` : model;

  return (
    <div class="app">
      <header>
        <span class="dot" title={`Connected · ${engineLabel}`} />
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
        <button class="ghost" onClick={() => setShowProject(true)} title="Project brief, memory and skills">
          Project
        </button>
      </header>

      <div class="log" ref={logRef}>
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
            <span class="small">Running on {engineLabel}</span>
          </div>
        )}
        {items.map((it) =>
          it.kind === "tool" ? (
            <div class={`tool ${it.state}`}>
              {it.state === "running" ? "…" : it.state === "ok" ? "✓" : "✗"} {it.name} {it.detail}
            </div>
          ) : (
            <div class={`msg ${it.kind}`}>{it.text}</div>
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
      <Composer busy={busy} context={context} onSend={sendPrompt} onStop={() => send({ type: "abort" })} />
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
}: {
  busy: boolean;
  context: PromptContext;
  onSend: (text: string) => void;
  onStop: () => void;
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
      <div class="selection muted">{sel.length ? `Selected: ${sel.map((s) => s.name).join(", ")}` : `Page: ${context.pageName}`}</div>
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
      {busy ? (
        <button class="danger" onClick={onStop}>
          Stop
        </button>
      ) : (
        <button onClick={submit} disabled={!text.trim()}>
          Send
        </button>
      )}
    </footer>
  );
}
