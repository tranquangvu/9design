import { useEffect, useRef, useState } from "preact/hooks";
import {
  TOOL_INPUTS,
  type PromptContext,
  type ServerMessage,
  type SessionSummary,
  type ToolName,
  type Usage,
} from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { CompanionConnection, type ConnStatus } from "./connection";

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; callId: string; name: string; detail: string; state: "running" | "ok" | "error" }
  | { kind: "error"; text: string };

const toMain = (msg: UiToMain) => parent.postMessage({ pluginMessage: msg }, "*");

export function App() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [projectId, setProjectId] = useState("");
  const [context, setContext] = useState<PromptContext>({ fileName: "", pageName: "", selection: [] });
  const [status, setStatus] = useState<ConnStatus>("offline");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [model, setModel] = useState("");
  const [session, setSession] = useState<SessionSummary | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [notice, setNotice] = useState("");
  const [connectKey, setConnectKey] = useState(0);

  const conn = useRef<CompanionConnection | null>(null);
  const handler = useRef<(msg: ServerMessage) => void>(() => {});
  const logRef = useRef<HTMLDivElement>(null);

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
      } else if (msg.type === "tool_done") {
        updateTool(msg.callId, msg.ok ? "ok" : "error");
        conn.current?.send(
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

  // The connection outlives renders, so route messages through a ref to the latest handler.
  handler.current = onServerMessage;
  function onServerMessage(msg: ServerMessage) {
    switch (msg.type) {
      case "hello_ok":
        setHasApiKey(msg.hasApiKey);
        setModel(msg.model);
        conn.current?.send({ type: "list_sessions" });
        break;
      case "auth_error":
        setNotice(msg.message);
        break;
      case "api_key_saved":
        setHasApiKey(true);
        setNotice("");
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
        handleToolCall(msg.callId, msg.name, msg.input);
        break;
      case "turn_end":
        setBusy(false);
        setUsage(msg.usage);
        break;
      case "error":
        setItems((prev) => [...prev, { kind: "error", text: msg.message }]);
        if (!hasApiKey) setNotice(msg.message);
        break;
    }
  }

  function handleToolCall(callId: string, name: string, input: unknown) {
    const schema = TOOL_INPUTS[name as ToolName];
    const detail = name === "render" && input && typeof input === "object" && "nodes" in input ? `${(input as { nodes: unknown[] }).nodes.length} nodes` : "";
    setItems((prev) => [...prev, { kind: "tool", callId, name, detail, state: "running" }]);
    const parsed = schema?.safeParse(input);
    if (!parsed?.success) {
      updateTool(callId, "error");
      conn.current?.send({ type: "tool_result", callId, ok: false, error: parsed ? parsed.error.message : `Unknown tool ${name}` });
      return;
    }
    toMain({ type: "run_tool", callId, name: name as ToolName, input: parsed.data });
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

  function sendPrompt(text: string) {
    if (!text.trim() || busy) return;
    setItems((prev) => [...prev, { kind: "user", text }]);
    setBusy(true);
    setUsage(null);
    conn.current?.send({ type: "prompt", sessionId: session?.id ?? null, text, context });
  }

  function newSession() {
    setSession(null);
    setItems([]);
    setUsage(null);
  }

  // ----- screens -----
  if (!ready) return <div class="center muted">Loading…</div>;

  if (!token || status === "unauthorized") {
    return (
      <Pairing
        error={status === "unauthorized" ? notice || "Pairing failed." : ""}
        onSubmit={savePairToken}
      />
    );
  }

  if (status !== "authed") {
    return (
      <div class="center">
        <div class="card">
          <h2>Waiting for companion</h2>
          <p class="muted">
            Start it with <code>pnpm dev:companion</code>. Retrying on <code>ws://localhost:7777</code>…
          </p>
          <button class="ghost" onClick={() => setToken("")}>
            Use a different pairing token
          </button>
        </div>
      </div>
    );
  }

  if (!hasApiKey) {
    return <ApiKeyForm error={notice} onSubmit={(key) => conn.current?.send({ type: "set_api_key", key })} />;
  }

  return (
    <div class="app">
      <header>
        <span class="dot" title={`Connected · ${model}`} />
        <select
          value={session?.id ?? ""}
          onChange={(e) => {
            const id = (e.target as HTMLSelectElement).value;
            if (id) conn.current?.send({ type: "load_session", sessionId: id });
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
      </header>

      <div class="log" ref={logRef}>
        {items.length === 0 && (
          <div class="empty muted">
            Describe a screen or component. Select a frame first to edit it.
            <br />
            <br />
            e.g. “A pricing page for a note-taking app with 3 tiers”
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

      <Composer busy={busy} context={context} onSend={sendPrompt} onStop={() => conn.current?.send({ type: "abort" })} />
    </div>
  );
}

function Pairing({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <div class="center">
      <form
        class="card"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(value);
        }}
      >
        <h2>Pair with the companion</h2>
        <p class="muted">
          Run <code>pnpm dev:companion</code> and paste the pairing token it prints.
        </p>
        <input value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} placeholder="Pairing token" autoFocus />
        {error && <p class="error">{error}</p>}
        <button type="submit" disabled={!value.trim()}>
          Connect
        </button>
      </form>
    </div>
  );
}

function ApiKeyForm({ error, onSubmit }: { error: string; onSubmit: (key: string) => void }) {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => setSending(false), [error]);
  return (
    <div class="center">
      <form
        class="card"
        onSubmit={(e) => {
          e.preventDefault();
          setSending(true);
          onSubmit(value);
        }}
      >
        <h2>Anthropic API key</h2>
        <p class="muted">Stored only on this machine in ~/.9design/config.json. Requests go straight from the companion to Anthropic.</p>
        <input type="password" value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} placeholder="sk-ant-..." autoFocus />
        {error && <p class="error">{error}</p>}
        <button type="submit" disabled={!value.trim() || sending}>
          {sending ? "Verifying…" : "Save key"}
        </button>
      </form>
    </div>
  );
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
  return (
    <footer>
      <div class="selection muted">
        {sel.length ? `Selected: ${sel.map((s) => s.name).join(", ")}` : `Page: ${context.pageName}`}
      </div>
      <textarea
        value={text}
        placeholder={sel.length ? "Describe changes to the selection…" : "Describe what to design…"}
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
