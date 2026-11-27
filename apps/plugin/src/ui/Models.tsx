import { useEffect, useState } from "preact/hooks";
import type { ApiProviderId, ClientMessage, ModelRef, ProviderInfo } from "@9design/shared";

/**
 * Connect models: API keys (Anthropic, OpenAI, Gemini, any OpenAI-compatible
 * endpoint) and agent CLIs the user signed in to (Claude Code, Codex).
 * Keys are verified by the companion and stored in the OS keychain.
 */

const KEY_PLACEHOLDER: Record<ApiProviderId, string> = {
  anthropic: "sk-ant-…",
  openai: "sk-…",
  gemini: "AIza…",
  compatible: "API key (optional for local servers)",
};

const CLI_HELP: Record<string, { install: string; login: string; plan: string }> = {
  "claude-code": { install: "claude.com/claude-code", login: "claude, then /login", plan: "your Claude Pro or Max plan" },
  codex: { install: "npm install -g @openai/codex", login: "codex login", plan: "your ChatGPT plan" },
};

export function ModelsPanel({
  providers,
  send,
  error,
}: {
  providers: ProviderInfo[];
  send: (msg: ClientMessage) => void;
  error: string;
}) {
  const [pending, setPending] = useState<string>("");
  useEffect(() => setPending(""), [providers, error]);
  const cli = providers.filter((p) => p.kind === "cli");
  const api = providers.filter((p) => p.kind === "api");
  return (
    <div class="models">
      <p class="muted small">Use your own plan through a CLI you are signed in to, or your own API keys. Pick the model per prompt in the chat.</p>
      {error && <p class="error">{error}</p>}
      <h4>Your plan, via a signed-in CLI</h4>
      {cli.map((p) => (
        <CliRow provider={p} />
      ))}
      <button
        class="ghost"
        disabled={pending === "refresh"}
        onClick={() => {
          setPending("refresh");
          send({ type: "refresh_providers" });
        }}
      >
        {pending === "refresh" ? "Checking…" : "Refresh"}
      </button>
      <h4>API keys</h4>
      {api.map((p) => (
        <ApiRow
          provider={p}
          busy={pending === p.id}
          onSave={(key, baseUrl) => {
            setPending(p.id);
            send({ type: "set_api_key", provider: p.id as ApiProviderId, key, ...(baseUrl !== undefined ? { baseUrl } : {}) });
          }}
          onRemove={() => send({ type: "remove_api_key", provider: p.id as ApiProviderId })}
        />
      ))}
      <p class="muted small">Keys stay on this computer (OS keychain, or ~/.9design/config.json as a fallback). Requests go straight from the companion to the provider.</p>
    </div>
  );
}

function CliRow({ provider: p }: { provider: ProviderInfo }) {
  const help = CLI_HELP[p.id];
  return (
    <div class={`provider ${p.ready ? "ready" : ""}`}>
      <div class="row">
        <strong class="grow">{p.label}</strong>
        <span class="tag">{p.status}</span>
      </div>
      {help && !p.ready && (
        <div class="muted small">
          Uses {help.plan}.{" "}
          {!p.cli?.installed ? (
            <>
              Install: <code>{help.install}</code>
            </>
          ) : (
            <>
              Sign in: run <code>{help.login}</code> in a terminal
            </>
          )}
          , then press Refresh.
        </div>
      )}
      {p.cli?.error && <div class="error small">{p.cli.error}</div>}
    </div>
  );
}

function ApiRow({
  provider: p,
  busy,
  onSave,
  onRemove,
}: {
  provider: ProviderInfo;
  busy: boolean;
  onSave: (key: string, baseUrl?: string) => void;
  onRemove: () => void;
}) {
  const compatible = p.id === "compatible";
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(p.baseUrl ?? "");
  const [open, setOpen] = useState(false);
  const canSave = compatible ? !!baseUrl.trim() : !!key.trim();
  return (
    <div class={`provider ${p.ready ? "ready" : ""}`}>
      <div class="row">
        <strong class="grow">{p.label}</strong>
        <span class="tag">{p.status}</span>
        {p.ready ? (
          <button class="ghost icon" title="Remove" onClick={onRemove}>
            ×
          </button>
        ) : (
          <button class="ghost" onClick={() => setOpen(!open)}>
            {open ? "Cancel" : "Add"}
          </button>
        )}
      </div>
      {open && !p.ready && (
        <form
          class="key-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSave(key, compatible ? baseUrl : undefined);
          }}
        >
          {compatible && (
            <input
              value={baseUrl}
              onInput={(e) => setBaseUrl((e.target as HTMLInputElement).value)}
              placeholder="Base URL, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1"
            />
          )}
          <input type="password" value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} placeholder={KEY_PLACEHOLDER[p.id as ApiProviderId]} />
          <button type="submit" disabled={!canSave || busy}>
            {busy ? "Verifying…" : "Save"}
          </button>
        </form>
      )}
    </div>
  );
}

// ---------- per-prompt model picker ----------

const encode = (r: ModelRef) => `${r.provider}|${r.model}`;
const decode = (v: string): ModelRef => {
  const i = v.indexOf("|");
  return { provider: v.slice(0, i) as ModelRef["provider"], model: v.slice(i + 1) };
};

/** Model picker in the composer. "Other…" lets the user type any model id for a provider. */
export function ModelPicker({
  providers,
  value,
  onChange,
  disabled,
}: {
  providers: ProviderInfo[];
  value: ModelRef | null;
  onChange: (ref: ModelRef) => void;
  disabled: boolean;
}) {
  const [custom, setCustom] = useState<ModelRef["provider"] | null>(null);
  const [customId, setCustomId] = useState("");
  const ready = providers.filter((p) => p.ready);
  if (!ready.length) return null;

  if (custom) {
    const label = providers.find((p) => p.id === custom)?.label ?? custom;
    return (
      <form
        class="model-custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (customId.trim()) onChange({ provider: custom, model: customId.trim() });
          setCustom(null);
        }}
      >
        <input value={customId} autoFocus onInput={(e) => setCustomId((e.target as HTMLInputElement).value)} placeholder={`${label} model id`} />
        <button type="submit" class="ghost">
          Use
        </button>
        <button type="button" class="ghost" onClick={() => setCustom(null)}>
          ×
        </button>
      </form>
    );
  }

  const listed = (p: ProviderInfo) => p.models.some((m) => value && value.provider === p.id && m.id === value.model);
  return (
    <select
      class="model-picker"
      title="Model for this prompt"
      disabled={disabled}
      value={value ? encode(value) : ""}
      onChange={(e) => {
        const v = (e.target as HTMLSelectElement).value;
        if (v.startsWith("custom|")) {
          setCustomId("");
          setCustom(v.slice(7) as ModelRef["provider"]);
        } else onChange(decode(v));
      }}
    >
      {!value && <option value="">Choose a model</option>}
      {ready.map((p) => (
        <optgroup label={p.label}>
          {p.models.map((m) => (
            <option value={encode({ provider: p.id, model: m.id })}>
              {m.label}
              {m.note ? ` · ${m.note}` : ""}
            </option>
          ))}
          {value && value.provider === p.id && !listed(p) && <option value={encode(value)}>{value.model}</option>}
          {p.customModels && <option value={`custom|${p.id}`}>Other {p.label} model…</option>}
        </optgroup>
      ))}
    </select>
  );
}

export function modelLabel(providers: ProviderInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return "";
  const p = providers.find((x) => x.id === ref.provider);
  const m = p?.models.find((x) => x.id === ref.model);
  if (ref.model === "default") return p?.label ?? ref.provider;
  return m ? m.label : ref.model;
}
