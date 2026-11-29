import { Button } from "./components/ui/button";
import { Logo } from "./logo";

/**
 * The empty chat: what to ask for, and /init while the project has no brief. A model is always
 * connected here: without one the plugin shows "Connect a model" instead.
 */
export function GettingStarted({
  canPrompt,
  hasBrief,
  onSend,
}: {
  canPrompt: boolean;
  hasBrief: boolean;
  onSend: (text: string) => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 py-12 text-center">
      <Logo className="size-11" />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">What should we design?</h2>
        <p className="text-sm text-balance text-muted-foreground">
          Describe a screen, a flow or a whole app. Select a frame to edit it, or type / for commands.
        </p>
      </div>
      {!hasBrief && (
        <Button size="sm" variant="outline" disabled={!canPrompt} onClick={() => onSend("/init")}>
          Run /init to learn your product
        </Button>
      )}
    </div>
  );
}
