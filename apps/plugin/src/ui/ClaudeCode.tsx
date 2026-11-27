import { useEffect, useRef, useState } from "preact/hooks";
import { claudeMcpAddCommand, type ClaudeCodeStatus, type Engine } from "@9design/shared";

/**
 * Claude subscription support. 9design never handles Claude.ai credentials:
 * the user signs in to their own Claude Code, and the companion either runs it
 * headless for chats here ("claude-code" engine) or the user drives 9design
 * from their Claude Code terminal over MCP.
 */

/** Setup card shown while the claude-code engine is selected but not usable yet. */
export function ClaudeCodeSetup({
  status,
  onCheck,
  onUseApiKey,
}: {
  status: ClaudeCodeStatus;
  onCheck: () => void;
  onUseApiKey: () => void;
}) {
  const [checking, setChecking] = useState(false);
  useEffect(() => setChecking(false), [status]);
  return (
    <div class="center">
      <div class="card">
        <h2>Use your Claude plan</h2>
        <p class="muted">
          9design runs your own Claude Code on this computer. Chats here use your Claude Pro or Max plan; no API key needed.
        </p>
        <ol class="steps">
          <li class={status.installed ? "done" : ""}>
            Install Claude Code{status.version ? ` (found ${status.version})` : ""}: see <code>claude.com/claude-code</code>
          </li>
          <li class={status.loggedIn ? "done" : ""}>
            Sign in: run <code>claude</code> in a terminal, then <code>/login</code>
          </li>
        </ol>
        {status.error && <p class="error">{status.error}</p>}
        <button
          onClick={() => {
            setChecking(true);
            onCheck();
          }}
          disabled={checking}
        >
          {checking ? "Checking…" : "Check again"}
        </button>
        <button class="ghost" onClick={onUseApiKey}>
          Use an Anthropic API key instead
        </button>
      </div>
    </div>
  );
}

/** Engine switcher for the Project panel. */
export function EngineChooser({
  engine,
  status,
  hasApiKey,
  onChange,
}: {
  engine: Engine;
  status: ClaudeCodeStatus;
  hasApiKey: boolean;
  onChange: (engine: Engine) => void;
}) {
  const claude = status.loggedIn ? `signed in${status.plan ? ` · ${status.plan}` : ""}` : status.installed ? "not signed in" : "not installed";
  return (
    <div class="engines">
      <label class="row">
        <input type="radio" checked={engine === "claude-code"} onChange={() => onChange("claude-code")} />
        <span class="grow">
          <strong>Claude Code</strong> <span class="muted">uses your Claude plan ({claude})</span>
        </span>
      </label>
      <label class="row">
        <input type="radio" checked={engine === "api"} onChange={() => onChange("api")} />
        <span class="grow">
          <strong>Anthropic API key</strong> <span class="muted">{hasApiKey ? "saved" : "not set"}</span>
        </span>
      </label>
    </div>
  );
}

/** Copyable `claude mcp add` command for driving 9design from a Claude Code terminal. */
export function CopyCommand({ url, token }: { url: string; token: string }) {
  const command = claudeMcpAddCommand(url, token);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    // navigator.clipboard is often blocked in the plugin iframe; execCommand still works.
    ref.current?.select();
    setCopied(document.execCommand("copy"));
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div class="command">
      <textarea ref={ref} readOnly rows={4} value={command} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
      <button class="ghost" onClick={copy}>
        {copied ? "Copied" : "Copy command"}
      </button>
    </div>
  );
}
