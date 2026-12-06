import { MonitorIcon, PaletteIcon, PaperclipIcon, SmartphoneIcon, SparklesIcon, WorkflowIcon } from "lucide-react";
import { Button } from "./components/ui/button";
import { Logo } from "./logo";

/** What one prompt can become, shown as quiet pills under the title. */
const KINDS = [
  { label: "Web pages", Icon: MonitorIcon },
  { label: "Mobile apps", Icon: SmartphoneIcon },
  { label: "User flows", Icon: WorkflowIcon },
];

/**
 * The empty chat, centered in the whole height: the mark, what to ask for, and /init while the
 * project has no brief. In a new file (no design system, no designs) it says how the first prompt
 * sets the project up, with a way to choose the design system by hand instead. A model is always
 * connected here: without one the plugin shows "Connect a model" instead.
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
    <div className="relative flex flex-1 flex-col items-center justify-center py-10 text-center">
      <div className="relative flex w-full max-w-sm flex-col items-center gap-5 motion-safe:animate-rise">
        <Logo className="size-14" />

        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl font-semibold tracking-tight">What will you design today?</h2>
          {/* Wider than the title and one step larger: two full lines, not a narrow balanced block. */}
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Describe a screen, a flow or a whole app, and get a polished, fully editable design in minutes.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {KINDS.map(({ label, Icon }) => (
            <span
              key={label}
              className="flex items-center gap-1.5 rounded-full border bg-background/80 px-2.5 py-1 text-xs text-muted-foreground [&>svg]:size-3.5"
            >
              <Icon />
              {label}
            </span>
          ))}
        </div>

        {newProject ? (
          <div className="flex w-full flex-col items-center gap-3 rounded-lg border bg-muted/40 p-3">
            <p className="flex gap-2 text-left text-xs leading-relaxed text-muted-foreground">
              <PaperclipIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>
                New file: describe the product and attach your brand guide (PDF or images), brief (Word or PDF) or
                design tokens. 9design reads them, sets up the design system and the project brief, then designs.
              </span>
            </p>
            <Button size="sm" variant="outline" onClick={onPickDesignSystem}>
              <PaletteIcon />
              Choose the design system myself
            </Button>
          </div>
        ) : (
          !hasBrief && (
            <Button size="sm" variant="outline" disabled={!canPrompt} onClick={() => onSend("/init")}>
              <SparklesIcon />
              Run /init to learn your product
            </Button>
          )
        )}
      </div>
    </div>
  );
}
