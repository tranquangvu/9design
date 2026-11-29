import { useEffect, useState } from "react";
import { Loader2Icon, XIcon } from "lucide-react";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { cn } from "./lib/utils";
import type { Draft } from "./store/app-store";

/** The draft preview over the whole window: fit to width or 100%, follows the draft as it grows. */
export function DraftOverlay({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [actual, setActual] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
        <div className="flex-1 truncate text-sm">Draft · not in Figma yet</div>
        <Button variant="ghost" size="xs" onClick={() => setActual(!actual)}>
          {actual ? "Fit width" : "100%"}
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close the preview" onClick={onClose}>
          <XIcon />
        </Button>
      </header>
      <ScrollArea className="flex-1">
        <img
          src={`data:image/jpeg;base64,${draft.image}`}
          alt="Draft of the design being written"
          className={cn("block", actual ? "max-w-none" : "w-full")}
          style={actual ? { width: draft.width } : undefined}
        />
      </ScrollArea>
    </div>
  );
}
