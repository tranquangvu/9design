import type { ReactNode } from "react";
import { ChevronRightIcon, PaletteIcon, SparklesIcon } from "lucide-react";
import { Logo } from "./logo";

/**
 * The empty chat, centered in the whole height: what to ask for, and one next step as a card: /init
 * while the project has no brief (in a new file it also sets up the design system, or offers the
 * panel; a link opens the panel directly), else in a new file (no design system, no designs) choosing
 * the design system by hand (the first prompt otherwise sets it up). A quiet line at the bottom says
 * where commands and attachments are. A model is always connected here: without one the plugin shows
 * "Connect a model" instead.
 */
export function GettingStarted({
  canPrompt,
  hasBrief,
  newProject,
  onSend,
  onPickDesignSystem,
}: {
  canPrompt: boolean;
  hasBrief: boolean;
  newProject: boolean;
  onSend: (text: string) => void;
  onPickDesignSystem: () => void;
}) {
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center px-6 py-10">
      <div className="flex w-full max-w-[300px] flex-col items-center gap-6 text-center motion-safe:animate-rise">
        <Logo className="size-12 drop-shadow-sm" />

        <div className="flex flex-col gap-2">
          <h2 className="text-[19px] font-semibold tracking-tight">What will you design?</h2>
          <p className="text-[11.5px] leading-[18px] text-balance text-muted-foreground">
            Type an idea. Get a design you can ship, built right in Figma with real layers, tokens and components.
          </p>
        </div>

        {!hasBrief ? (
          <div className="flex w-full flex-col items-center gap-2">
            <NextStep
              icon={<SparklesIcon />}
              title="Set up your product"
              detail="A few questions, so every design fits it."
              disabled={!canPrompt}
              onClick={() => onSend("/init")}
            />
            {newProject && (
              <button
                type="button"
                onClick={onPickDesignSystem}
                className="text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Or choose the design system yourself
              </button>
            )}
          </div>
        ) : (
          newProject && (
            <NextStep
              icon={<PaletteIcon />}
              title="Choose a design system"
              detail="Or let 9design pick one with your first design."
              onClick={onPickDesignSystem}
            />
          )
        )}
      </div>

      <p className="absolute inset-x-0 bottom-3 text-center text-[11px] text-muted-foreground/70">
        Type <Kbd>/</Kbd> for commands · <Kbd>+</Kbd> to attach a style guide or logo
      </p>
    </div>
  );
}

/** The one suggested next step: an icon, what it is and why, as a single quiet card. */
function NextStep({
  icon,
  title,
  detail,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-xl border bg-card/60 px-3 py-2.5 text-left shadow-xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&>svg]:size-4">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs font-medium">{title}</span>
        <span className="truncate text-[11px] text-muted-foreground">{detail}</span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="mx-0.5 rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground">{children}</kbd>
  );
}
