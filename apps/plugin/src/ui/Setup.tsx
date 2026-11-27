import { useState } from "preact/hooks";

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
