import { useEffect, useState } from "react";
import { Maximize2Icon } from "lucide-react";
import { PHASE_LABEL } from "./activity";
import type { AppState, Draft, TurnUsage } from "./store/app-store";
import { app, useAppStore } from "./store/instance";

/** 379314 → "379k", 4563 → "4.6k". */
export const formatTokens = (n: number) =>
  n < 1000
    ? String(n)
    : n < 1_000_000
      ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
      : `${(n / 1_000_000).toFixed(1)}M`;

/** What the working line says, most specific first: the phase of the turn (research → plan → build → verify), with detail. */
export function workingLabel(s: Pick<AppState, "quiet" | "draft" | "review" | "phase">): string {
  if (s.quiet) return `Self-test · ${s.quiet.done} checks · ${s.quiet.label}`;
  if (s.draft) return "Building · drafting, not in Figma yet";
  if (s.review?.status === "reviewing") return "Verifying · reviewing with fresh eyes";
  if (s.review?.status === "fixing")
    return s.phase === "verify" ? "Verifying the fixes" : "Building · fixing what the review found";
  return s.phase ? PHASE_LABEL[s.phase] : "Working";
}

/** What the agent is doing now, and for how long. */
export function WorkingLine() {
  const label = useAppStore(workingLabel);
  const [start] = useState(() => Date.now());
  const [, tick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const s = Math.floor((Date.now() - start) / 1000);
  return (
    <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
      <span className="relative flex size-[15px] shrink-0 items-center justify-center">
        <span className="absolute size-2.5 animate-ping rounded-full bg-primary/40" />
        <span className="size-1.5 rounded-full bg-primary" />
      </span>
      <span className="min-w-0 truncate text-foreground/85">{label}…</span>
      <span className="shrink-0 tabular-nums">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}</span>
    </div>
  );
}

/** The draft the model is writing, small; a click opens it over the whole window. */
export function DraftThumbnail({ draft }: { draft: Draft }) {
  return (
    <button
      className="group relative block w-full cursor-zoom-in overflow-hidden rounded-md border"
      title="Click to enlarge"
      onClick={() => app.setDraftOpen(true)}
    >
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
  );
}

/** Tokens (and the estimated price) of the last turn. */
export function UsageLine({ usage }: { usage: TurnUsage }) {
  const input = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return (
    <div
      className="flex flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground tabular-nums"
      title={`${input} input tokens (${usage.cacheReadTokens} from cache) · ${usage.outputTokens} output tokens`}
    >
      <span>{formatTokens(input)} in</span>
      {usage.cacheReadTokens > 0 && <span>· {formatTokens(usage.cacheReadTokens)} cached</span>}
      <span>· {formatTokens(usage.outputTokens)} out</span>
      {usage.costUsd !== undefined && (
        <span>· ≈ ${usage.costUsd < 0.01 ? usage.costUsd.toFixed(4) : usage.costUsd.toFixed(2)}</span>
      )}
    </div>
  );
}
