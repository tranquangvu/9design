import { useEffect, useState } from "preact/hooks";
import type { ClaudeCodeStatus } from "@9design/shared";

export function Pairing({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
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
          Run <code>pnpm dev:companion</code> (or <code>9design</code>) and paste the pairing token it prints.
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

export function WaitingForCompanion({ onReset }: { onReset: () => void }) {
  return (
    <div class="center">
      <div class="card">
        <h2>Waiting for companion</h2>
        <p class="muted">
          Start it with <code>pnpm dev:companion</code>. Retrying on <code>ws://localhost:7777</code>…
        </p>
        <button class="ghost" onClick={onReset}>
          Use a different pairing token
        </button>
      </div>
    </div>
  );
}

export function ApiKeyForm({
  error,
  claudeCode,
  onSubmit,
  onUseClaudeCode,
}: {
  error: string;
  claudeCode: ClaudeCodeStatus;
  onSubmit: (key: string) => void;
  onUseClaudeCode: () => void;
}) {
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
        <p class="muted">
          Stored only on this machine (OS keychain, or ~/.9design/config.json as a fallback). Requests go straight from the
          companion to Anthropic.
        </p>
        <input type="password" value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} placeholder="sk-ant-..." autoFocus />
        {error && <p class="error">{error}</p>}
        <button type="submit" disabled={!value.trim() || sending}>
          {sending ? "Verifying…" : "Save key"}
        </button>
        <div class="divider muted">or</div>
        <button type="button" class="ghost" onClick={onUseClaudeCode}>
          Use my Claude plan (via Claude Code)
        </button>
        <p class="muted small">
          No API key needed: chats here run on your own Claude Code, signed in with your Claude Pro or Max plan.
          {claudeCode.loggedIn ? " Claude Code is installed and signed in." : ""}
        </p>
      </form>
    </div>
  );
}
