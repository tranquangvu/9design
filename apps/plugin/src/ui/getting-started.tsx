import { CheckIcon, CircleIcon, SparklesIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./components/ui/button";
import { cn } from "./lib/utils";
import { Logo } from "./logo";

const SAMPLES = [
  "A pricing page for a note-taking app with 3 plans",
  "The onboarding of a habit tracker mobile app",
  "An analytics dashboard for an online store",
];

/** First steps in an empty chat: what is set up, what is next, and prompts to try. */
export function GettingStarted({
  modelReady,
  hasDesignSystem,
  hasBrief,
  onModels,
  onDesignSystem,
  onSend,
}: {
  modelReady: boolean;
  hasDesignSystem: boolean;
  hasBrief: boolean;
  onModels: () => void;
  onDesignSystem: () => void;
  onSend: (text: string) => void;
}) {
  const steps: { done: boolean; title: string; detail: string; action?: ReactNode }[] = [
    { done: true, title: "Companion connected", detail: "Designs, keys and files stay on this computer." },
    {
      done: modelReady,
      title: "Connect a model",
      detail: "Your Claude Code or Codex plan, or an API key.",
      action: (
        <Button size="xs" variant="outline" onClick={onModels}>
          Models
        </Button>
      ),
    },
    {
      done: hasDesignSystem,
      title: "Set up the design system",
      detail: "Style, colors, fonts: tokens, components and a style guide in this file. Or /brand <your site>.",
      action: (
        <Button size="xs" variant="outline" onClick={onDesignSystem}>
          Set up
        </Button>
      ),
    },
    {
      done: hasBrief,
      title: "Tell it about the product",
      detail: "/init reads this file and writes the project brief; /discovery starts from scratch.",
      action: (
        <Button size="xs" variant="outline" onClick={() => onSend("/init")}>
          Run /init
        </Button>
      ),
    },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="flex flex-col gap-3 py-2">
      <div className="flex items-center gap-2.5 px-1 pt-1">
        <Logo className="size-8" />
        <div className="flex flex-col">
          <span className="text-sm font-semibold">9design</span>
          <span className="text-xs text-muted-foreground">Describe a screen and it is drawn on your canvas.</span>
        </div>
      </div>
      <div className="flex flex-col gap-1 rounded-lg border p-2.5">
        <span className="px-1 text-xs font-medium text-muted-foreground">Getting started</span>
        {steps.map((s, i) => (
          <div
            key={s.title}
            className={cn("flex items-start gap-2 rounded-md px-1 py-1.5", i === next && "bg-accent/50")}
          >
            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
              {s.done ? (
                <CheckIcon className="size-3.5 text-success" />
              ) : (
                <CircleIcon className="size-3 text-muted-foreground" />
              )}
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className={cn("text-sm", s.done && "text-muted-foreground line-through")}>{s.title}</span>
              {!s.done && <span className="text-xs text-muted-foreground">{s.detail}</span>}
            </div>
            {!s.done && i === next && s.action}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <SparklesIcon className="size-3.5" /> Try a prompt (or paste a screenshot to start from it)
        </span>
        {SAMPLES.map((p) => (
          <Button
            key={p}
            variant="outline"
            size="sm"
            className="h-auto justify-start py-1.5 text-left font-normal whitespace-normal"
            disabled={!modelReady}
            onClick={() => onSend(p)}
          >
            {p}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">
          Select a frame first to edit it. Type / for commands: /responsive, /states, /review, /handoff…
        </span>
      </div>
    </div>
  );
}
