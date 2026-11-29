import { useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleIcon,
  Loader2Icon,
  PlayIcon,
  WorkflowIcon,
  XIcon,
} from "lucide-react";
import type { Flow } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { cn } from "./lib/utils";

const KIND_LABEL = { flow: "Flow", responsive: "Responsive", states: "States", directions: "Directions" } as const;

/** Progress of a multi-page flow: its pages, which one is being built, and Continue after a stop. */
export function FlowCard({
  flow,
  working,
  onShow,
  onContinue,
}: {
  flow: Flow;
  working: boolean;
  onShow: (frameId: string) => void;
  onContinue: () => void;
}) {
  const [open, setOpen] = useState(true);
  const done = flow.pages.filter((p) => p.status === "done").length;
  const left = flow.pages.length - done;
  return (
    <div className="mx-2.5 mb-1.5 flex shrink-0 flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
      <div className="flex items-center gap-2">
        <WorkflowIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {flow.kind && flow.kind !== "flow" && (
            <span className="text-muted-foreground">{KIND_LABEL[flow.kind]} · </span>
          )}
          {flow.name}
        </span>
        <Badge variant={flow.status === "done" ? "success" : "secondary"}>
          {flow.status === "done"
            ? `Done${flow.linked ? ` · ${flow.linked} links` : ""}`
            : `${done}/${flow.pages.length}`}
        </Badge>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={open ? "Hide pages" : "Show pages"}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Button>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${(done / flow.pages.length) * 100}%` }}
        />
      </div>
      {open && (
        <ScrollArea viewportClassName="max-h-36">
          <div className="flex flex-col">
            {flow.pages.map((p, i) => (
              <button
                key={p.id}
                disabled={!p.frameId}
                onClick={() => p.frameId && onShow(p.frameId)}
                title={p.frameId ? "Show in Figma" : p.purpose}
                className="flex items-center gap-2 rounded-sm px-1 py-1 text-left text-xs hover:bg-accent disabled:hover:bg-transparent"
              >
                <span className="flex size-4 shrink-0 items-center justify-center">
                  {p.status === "done" ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : p.status === "building" ? (
                    <Loader2Icon className="size-3.5 animate-spin" />
                  ) : p.status === "failed" ? (
                    <XIcon className="size-3.5 text-destructive-foreground" />
                  ) : (
                    <CircleIcon className="size-2.5 text-muted-foreground" />
                  )}
                </span>
                <span className={cn("min-w-0 flex-1 truncate", p.status === "pending" && "text-muted-foreground")}>
                  {i + 1}. {p.name}
                </span>
                {p.links.length > 0 && (
                  <span className="truncate text-[10px] text-muted-foreground">→ {p.links.join(", ")}</span>
                )}
              </button>
            ))}
          </div>
        </ScrollArea>
      )}
      {flow.status === "paused" && !working && left > 0 && (
        <Button size="sm" className="self-start" onClick={onContinue}>
          <PlayIcon /> Continue ({left} left)
        </Button>
      )}
      {flow.status === "done" && (flow.kind ?? "flow") === "flow" && (
        <p className="text-xs text-muted-foreground">
          Pages are in the “{flow.section}” section. Press Present in Figma to click through the prototype.
        </p>
      )}
      {flow.status === "done" && flow.kind === "directions" && (
        <p className="text-xs text-muted-foreground">Tell the agent which direction to develop, or what to mix.</p>
      )}
    </div>
  );
}
