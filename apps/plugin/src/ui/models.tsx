import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CheckCircle2Icon,
  ImageIcon,
  KeyRoundIcon,
  MessageSquareTextIcon,
  RefreshCwIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import type {
  ApiProviderId,
  ClientMessage,
  Effort,
  ModelRef,
  PhotoProvider,
  ProviderInfo,
  Workspace,
} from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select";
import { useForm } from "react-hook-form";
import { modelLabel } from "./model-label";
import { Section } from "./panel";
import { cn } from "./lib/utils";

export { modelLabel };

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
  "claude-code": {
    install: "claude.com/claude-code",
    login: "claude, then /login",
    plan: "your Claude Pro or Max plan",
  },
  codex: { install: "npm install -g @openai/codex", login: "codex login", plan: "your ChatGPT plan" },
};

const Code = ({ children }: { children: string }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
);

export function ModelsPanel({
  providers,
  send,
  error,
  photos,
  workspace,
  focus,
  only,
}: {
  providers: ProviderInfo[];
  send: (msg: ClientMessage) => void;
  error: string;
  photos?: Workspace["photos"];
  workspace?: Workspace | null;
  /** Scroll to this section when the panel opens (from the chat's "Add a photo key"). */
  focus?: "photos" | null;
  /** Show one part only (the onboarding steps): the model providers, the photo keys or the Figma token. */
  only?: "providers" | "photos" | "figma";
}) {
  const show = (part: "providers" | "photos" | "figma") => !only || only === part;
  const showProviders = show("providers");
  const showRest = !only;
  const [pending, setPending] = useState("");
  useEffect(() => setPending(""), [providers, error, photos]);
  const photosRef = useRef<HTMLDivElement>(null);
  const hasPhotos = Boolean(photos);
  useEffect(() => {
    if (focus === "photos" && hasPhotos) photosRef.current?.scrollIntoView({ block: "start" });
  }, [focus, hasPhotos]);
  const cli = providers.filter((p) => p.kind === "cli");
  const api = providers.filter((p) => p.kind === "api");
  return (
    <>
      {showRest && (
        <p className="text-sm text-muted-foreground">
          Use your own plan through a CLI you are signed in to, or your own API keys. Pick the model per prompt in the
          chat.
        </p>
      )}
      {error && <p className="text-sm text-destructive-foreground">{error}</p>}
      {showProviders && (
        <Section
          title="Your plan, via a signed-in CLI"
          action={
            <Button
              variant="ghost"
              size="xs"
              disabled={pending === "refresh"}
              onClick={() => {
                setPending("refresh");
                send({ type: "refresh_providers" });
              }}
            >
              <RefreshCwIcon className={cn(pending === "refresh" && "animate-spin")} />
              {pending === "refresh" ? "Checking…" : "Refresh"}
            </Button>
          }
        >
          <div className="flex flex-col gap-2">
            {cli.map((p) => (
              <CliRow key={p.id} provider={p} />
            ))}
          </div>
        </Section>
      )}
      {showProviders && (
        <Section title="API keys">
          <div className="flex flex-col gap-2">
            {api.map((p) => (
              <ApiRow
                key={p.id}
                provider={p}
                busy={pending === p.id}
                onSave={(key, baseUrl) => {
                  setPending(p.id);
                  send({
                    type: "set_api_key",
                    provider: p.id as ApiProviderId,
                    key,
                    ...(baseUrl !== undefined ? { baseUrl } : {}),
                  });
                }}
                onRemove={() => send({ type: "remove_api_key", provider: p.id as ApiProviderId })}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Keys stay on this computer (OS keychain, or ~/.9design/config.json as a fallback). Requests go straight from
            the companion to the provider.
          </p>
        </Section>
      )}
      {showRest && <TuningSection providers={providers} send={send} />}
      {showRest && workspace && <SpendingSection workspace={workspace} providers={providers} send={send} />}
      {show("figma") && workspace && (
        <Section title="Figma comments">
          <PhotoRow
            service={{
              id: "unsplash",
              label: "Figma personal access token",
              help: "Token with the file_comments scope",
              url: "https://www.figma.com/settings (Security → Personal access tokens)",
            }}
            icon={<MessageSquareTextIcon />}
            ready={workspace.figma.token}
            busy={pending === "figma"}
            onSave={(token) => {
              setPending("figma");
              send({ type: "set_figma_token", token });
            }}
            onRemove={() => send({ type: "set_figma_token", token: null })}
          />
          <p className="text-xs text-muted-foreground">
            /comments reads this file's open comments, makes the requested changes and replies. Paste the file's link
            once: /comments https://www.figma.com/design/…
            {workspace.figma.fileKey ? " (this project's file is set)" : ""}
          </p>
        </Section>
      )}
      {photos && show("photos") && (
        <div ref={photosRef}>
          <Section title="Photos">
            <div className="flex flex-col gap-2">
              {PHOTO_SERVICES.map((s) => (
                <PhotoRow
                  key={s.id}
                  service={s}
                  ready={photos[s.id]}
                  busy={pending === s.id}
                  onSave={(key) => {
                    setPending(s.id);
                    send({ type: "set_photo_key", provider: s.id, key });
                  }}
                  onRemove={() => send({ type: "remove_photo_key", provider: s.id })}
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Add a free key to get real photos that match each design, credited in the layer name. Without one, designs
              get random placeholder photos.
            </p>
          </Section>
        </div>
      )}
    </>
  );
}

const EFFORT_LABELS: Record<Effort, string> = {
  low: "Low · fastest",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max · slowest",
};

/** Per-model effort, and how each model did in the user's own design eval. */
function TuningSection({ providers, send }: { providers: ProviderInfo[]; send: (msg: ClientMessage) => void }) {
  const tunable = providers.filter((p) => p.ready && p.efforts?.length);
  const first = tunable[0];
  const [picked, setPicked] = useState<ModelRef | null>(null);
  const value = picked ?? (first ? { provider: first.id, model: first.defaultModel } : null);
  const provider = providers.find((p) => p.id === value?.provider);
  const model = provider?.models.find((m) => m.id === value?.model);
  if (!value || !provider?.efforts) return null;

  return (
    <Section title="Thinking effort">
      <div className="flex flex-col gap-2 rounded-lg border p-3">
        <div className="flex items-center gap-2">
          <ModelPicker providers={tunable} value={value} onChange={setPicked} disabled={false} />
          <Select
            value={model?.effort ?? "default"}
            onValueChange={(v) => {
              if (typeof v !== "string") return;
              send({ type: "set_effort", model: value, effort: v === "default" ? null : (v as Effort) });
            }}
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1" title="How hard this model thinks">
              <SelectValue>
                {(v: string | null) =>
                  !v || v === "default"
                    ? `Default${provider.defaultEffort ? ` (${EFFORT_LABELS[provider.defaultEffort].split(" ·")[0]})` : ""}`
                    : EFFORT_LABELS[v as Effort]
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">
                Default{provider.defaultEffort ? ` (${EFFORT_LABELS[provider.defaultEffort].split(" ·")[0]})` : ""}
              </SelectItem>
              {provider.efforts.map((e) => (
                <SelectItem key={e} value={e}>
                  {EFFORT_LABELS[e]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          {model?.evalScore !== undefined
            ? `Scored ${model.evalScore}% in your design eval${model.bestInEval ? ", the best of your models" : ""}.`
            : `No design eval for this model yet: run 9design eval --model ${value.provider}/${value.model} in a terminal to score it on your computer.`}{" "}
          More effort designs more carefully and takes longer. Claude Code sets its own effort.
        </p>
      </div>
    </Section>
  );
}

function SpendingSection({
  workspace,
  providers,
  send,
}: {
  workspace: Workspace;
  providers: ProviderInfo[];
  send: (msg: ClientMessage) => void;
}) {
  const { spend, fastModel } = workspace;
  const [budget, setBudget] = useState(spend.budgetUsd ? String(spend.budgetUsd) : "");
  const used = spend.budgetUsd ? Math.min(1, spend.usd / spend.budgetUsd) : 0;
  return (
    <Section title="Spending and routing">
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex items-baseline justify-between text-sm">
          <span>API spend this month</span>
          <span className="font-medium">
            ${spend.usd.toFixed(2)}
            {spend.budgetUsd ? <span className="text-muted-foreground"> / ${spend.budgetUsd}</span> : null}
          </span>
        </div>
        {spend.budgetUsd ? (
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", used >= 0.8 ? "bg-destructive" : "bg-primary")}
              style={{ width: `${used * 100}%` }}
            />
          </div>
        ) : null}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Number(budget);
            send({ type: "set_budget", usd: budget.trim() && v > 0 ? v : null });
          }}
        >
          <Input
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="Monthly budget in $ (empty = none)"
            inputMode="decimal"
          />
          <Button type="submit" variant="outline">
            Save
          </Button>
        </form>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm">Model for reviews and routine jobs</span>
          <div className="flex items-center gap-2">
            <ModelPicker
              providers={providers}
              value={fastModel}
              onChange={(m) => send({ type: "set_fast_model", model: m })}
              disabled={false}
            />
            {fastModel && (
              <Button variant="ghost" size="xs" onClick={() => send({ type: "set_fast_model", model: null })}>
                Same as chat
              </Button>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            Reviews, states, responsive versions and translations use it; new designs use the model you pick in the
            chat.
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Estimated from list prices for Claude models on the API. Claude Code and Codex run on your plan; other
          providers count tokens only.
        </p>
      </div>
    </Section>
  );
}

const PHOTO_SERVICES: { id: PhotoProvider; label: string; help: string; url: string }[] = [
  {
    id: "unsplash",
    label: "Unsplash",
    help: "Access Key of an app at unsplash.com/developers",
    url: "https://unsplash.com/oauth/applications",
  },
  { id: "pexels", label: "Pexels", help: "API key from pexels.com/api", url: "https://www.pexels.com/api/new/" },
];

function PhotoRow({
  service,
  ready,
  busy,
  onSave,
  onRemove,
  icon = <ImageIcon />,
}: {
  service: (typeof PHOTO_SERVICES)[number];
  /** Photo services show a picture; other keys kept the same way (the Figma token) bring their own. */
  icon?: ReactNode;
  ready: boolean;
  busy: boolean;
  onSave: (key: string) => void;
  onRemove: () => void;
}) {
  const [key, setKey] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <ProviderRow
      ready={ready}
      icon={icon}
      title={service.label}
      status={ready ? "Ready" : "No key"}
      action={
        ready ? (
          <Button variant="ghost" size="icon-xs" title="Remove" onClick={onRemove}>
            <XIcon />
          </Button>
        ) : (
          <Button variant="outline" size="xs" onClick={() => setOpen(!open)}>
            {open ? "Cancel" : "Add"}
          </Button>
        )
      }
    >
      {open && !ready && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim()) onSave(key.trim());
          }}
        >
          <div className="flex gap-2">
            <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={service.help} />
            <Button type="submit" disabled={!key.trim() || busy}>
              {busy ? "Verifying…" : "Save"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Get one at {service.url.replace("https://", "")}</p>
        </form>
      )}
    </ProviderRow>
  );
}

function ProviderRow({
  ready,
  icon,
  title,
  status,
  action,
  children,
}: {
  ready: boolean;
  icon: React.ReactNode;
  title: string;
  status: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border p-3", ready && "border-success/40")}>
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground [&>svg]:size-4">
          {ready ? <CheckCircle2Icon className="text-success" /> : icon}
        </span>
        <span className="flex-1 font-medium">{title}</span>
        <Badge variant={ready ? "success" : "secondary"}>{status}</Badge>
        {action}
      </div>
      {children}
    </div>
  );
}

function CliRow({ provider: p }: { provider: ProviderInfo }) {
  const help = CLI_HELP[p.id];
  return (
    <ProviderRow ready={p.ready} icon={<TerminalIcon />} title={p.label} status={p.status}>
      {help && !p.ready && (
        <p className="text-xs text-muted-foreground">
          Uses {help.plan}.{" "}
          {!p.cli?.installed ? (
            <>
              Install: <Code>{help.install}</Code>
            </>
          ) : (
            <>
              Sign in: run <Code>{help.login}</Code> in a terminal
            </>
          )}
          , then press Refresh.
        </p>
      )}
      {p.cli?.error && <p className="text-xs text-destructive-foreground">{p.cli.error}</p>}
    </ProviderRow>
  );
}

interface ApiKeyFields {
  key: string;
  /** Only for the OpenAI-compatible provider. */
  baseUrl: string;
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
  const [open, setOpen] = useState(false);
  // A local OpenAI-compatible server may need no key, but it needs its address; every other provider needs a key.
  // The values go to the companion as typed: it verifies them and owns the rules for what it accepts.
  const {
    register,
    handleSubmit,
    formState: { isValid },
  } = useForm<ApiKeyFields>({ mode: "onChange", defaultValues: { key: "", baseUrl: p.baseUrl ?? "" } });
  const save = handleSubmit(({ key, baseUrl }) => onSave(key, compatible ? baseUrl : undefined));

  return (
    <ProviderRow
      ready={p.ready}
      icon={<KeyRoundIcon />}
      title={p.label}
      status={p.status}
      action={
        p.ready ? (
          <Button variant="ghost" size="icon-xs" title="Remove" onClick={onRemove}>
            <XIcon />
          </Button>
        ) : (
          <Button variant="outline" size="xs" onClick={() => setOpen(!open)}>
            {open ? "Cancel" : "Add"}
          </Button>
        )
      }
    >
      {open && !p.ready && (
        <form className="flex flex-col gap-2" onSubmit={(e) => void save(e)}>
          {compatible && (
            <Input
              {...register("baseUrl", { validate: (v) => !!v.trim() })}
              placeholder="Base URL, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1"
            />
          )}
          <div className="flex gap-2">
            <Input
              type="password"
              {...register("key", { validate: (v) => compatible || !!v.trim() })}
              placeholder={KEY_PLACEHOLDER[p.id as ApiProviderId]}
            />
            <Button type="submit" disabled={!isValid || busy}>
              {busy ? "Verifying…" : "Save"}
            </Button>
          </div>
        </form>
      )}
    </ProviderRow>
  );
}

// ---------- per-prompt model picker ----------

const encode = (r: ModelRef) => `${r.provider}|${r.model}`;
const decode = (v: string): ModelRef => {
  const i = v.indexOf("|");
  return { provider: v.slice(0, i) as ModelRef["provider"], model: v.slice(i + 1) };
};

/** The picker names the CLI's own default as such: the provider name alone reads like no choice was made. */
function pickerLabel(providers: ProviderInfo[], ref: ModelRef): string {
  const label = modelLabel(providers, ref);
  return ref.model === "default" ? `${label} · Default` : label;
}

/** Model picker in the composer. "Other…" lets the user type any model id for a provider. */
export function ModelPicker({
  providers,
  value,
  onChange,
  disabled,
  compact,
  className,
}: {
  providers: ProviderInfo[];
  value: ModelRef | null;
  onChange: (ref: ModelRef) => void;
  disabled: boolean;
  /** A small text button (the composer), opening upwards. */
  compact?: boolean;
  /** Extra classes for the trigger (its width, e.g.). */
  className?: string;
}) {
  const [custom, setCustom] = useState<ModelRef["provider"] | null>(null);
  const [customId, setCustomId] = useState("");
  const ready = providers.filter((p) => p.ready);
  if (!ready.length) return null;

  if (custom) {
    const label = providers.find((p) => p.id === custom)?.label ?? custom;
    return (
      <form
        className="flex min-w-0 flex-1 gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (customId.trim()) onChange({ provider: custom, model: customId.trim() });
          setCustom(null);
        }}
      >
        <Input
          className="h-8"
          value={customId}
          autoFocus
          onChange={(e) => setCustomId(e.target.value)}
          placeholder={`${label} model id`}
        />
        <Button type="submit" variant="outline" size="sm">
          Use
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => setCustom(null)}>
          <XIcon />
        </Button>
      </form>
    );
  }

  const listed = (p: ProviderInfo) => p.models.some((m) => value && value.provider === p.id && m.id === value.model);
  return (
    <Select
      value={value ? encode(value) : null}
      disabled={disabled}
      onValueChange={(v) => {
        if (typeof v !== "string") return;
        if (v.startsWith("custom|")) {
          setCustomId("");
          setCustom(v.slice(7) as ModelRef["provider"]);
        } else onChange(decode(v));
      }}
    >
      <SelectTrigger
        size="sm"
        hideIcon={compact}
        className={cn(
          "min-w-0 max-w-60",
          compact &&
            "h-7 border-0 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-accent hover:text-foreground dark:bg-transparent dark:hover:bg-accent",
          className,
        )}
        title="Model for this prompt"
      >
        <SelectValue>{(v: string | null) => (v ? pickerLabel(providers, decode(v)) : "Choose a model")}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-80" side={compact ? "top" : "bottom"}>
        {ready.map((p, i) => (
          <SelectGroup key={p.id}>
            {i > 0 && <SelectSeparator />}
            <SelectLabel>{p.label}</SelectLabel>
            {p.models.map((m) => (
              <SelectItem key={m.id} value={encode({ provider: p.id, model: m.id })}>
                {m.label}
                {m.note ? <span className="text-muted-foreground">· {m.note}</span> : null}
                {m.evalScore !== undefined ? (
                  <span className="text-muted-foreground">
                    · eval {m.evalScore}%{m.bestInEval ? " · best for design" : ""}
                  </span>
                ) : null}
              </SelectItem>
            ))}
            {value && value.provider === p.id && !listed(p) && (
              <SelectItem value={encode(value)}>{value.model}</SelectItem>
            )}
            {p.customModels && <SelectItem value={`custom|${p.id}`}>Other {p.label} model…</SelectItem>}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
