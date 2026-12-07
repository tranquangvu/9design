import { useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleIcon,
  HammerIcon,
  Loader2Icon,
  PlayIcon,
  WorkflowIcon,
  XIcon,
} from "lucide-react";
import type { Flow, FlowPage } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { cn } from "./lib/utils";
import { LearnedList, PlannedSystem } from "./plan";

const KIND_LABEL = { flow: "Flow", responsive: "Responsive", states: "States", directions: "Directions" } as const;

/**
 * The pages of a flow for the card: grouped by the planned journeys (a page can be in several),
 * then the pages in no journey. Without journeys, one group of every page.
 */
export function flowGroups(flow: Flow): { name: string | null; pages: FlowPage[] }[] {
  if (!flow.journeys?.length) return [{ name: null, pages: flow.pages }];
  const byId = new Map(flow.pages.map((p) => [p.id, p]));
  const groups = flow.journeys.map((j) => ({
    name: j.name,
    pages: j.pages.flatMap((id) => byId.get(id) ?? []),
  }));
  const covered = new Set(flow.journeys.flatMap((j) => j.pages));
  const rest = flow.pages.filter((p) => !covered.has(p.id));
  return rest.length ? [...groups, { name: "Other pages", pages: rest }] : groups;
}

/** Progress of a multi-page flow: its pages, which one is being built, and Continue after a stop. Before the build, the plan to approve. */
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
  const awaiting = flow.status === "awaiting_approval";
  const number = new Map(flow.pages.map((p, i) => [p.id, i + 1]));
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
          {awaiting
            ? `${flow.pages.length} pages · waiting for you`
            : flow.status === "done"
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
      {!awaiting && (
        <div className="h-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${(done / flow.pages.length) * 100}%` }}
          />
        </div>
      )}
      {open && (
        <ScrollArea viewportClassName={awaiting ? "max-h-56" : "max-h-36"}>
          <div className="flex flex-col">
            {flowGroups(flow).map((g, gi) => (
              <div key={gi} className="flex flex-col">
                {g.name && <p className="px-1 pt-1 text-[11px] font-medium text-muted-foreground">{g.name}</p>}
                {g.pages.map((p) => (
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
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        p.status === "pending" && !awaiting && "text-muted-foreground",
                      )}
                    >
                      {number.get(p.id)}. {p.name}
                    </span>
                    {p.links.length > 0 && (
                      <span className="truncate text-[10px] text-muted-foreground">→ {p.links.join(", ")}</span>
                    )}
                  </button>
                ))}
              </div>
            ))}
            {awaiting && flow.designSystem && (
              <div className="px-1 pt-1.5 text-xs">
                <PlannedSystem planned={flow.designSystem} />
              </div>
            )}
            {awaiting && flow.learned && flow.learned.length > 0 && (
              <div className="px-1 pt-1.5 text-xs">
                <LearnedList learned={flow.learned} />
              </div>
            )}
            {awaiting && flow.scope && flow.scope.length > 0 && (
              <div className="px-1 pt-1.5 text-xs">
                <p className="text-[11px] font-medium text-muted-foreground">Left out</p>
                <ul className="list-disc pl-4 text-muted-foreground">
                  {flow.scope.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </ScrollArea>
      )}
      {awaiting && !working && (
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onContinue}>
            <HammerIcon /> Approve & build
          </Button>
          <span className="text-xs text-muted-foreground">or type what to add or drop</span>
        </div>
      )}
      {flow.status === "paused" && !working && left > 0 && (
        <Button size="sm" className="self-start" onClick={onContinue}>
          <PlayIcon /> Continue ({left} left)
        </Button>
      )}
      {flow.status === "done" && (flow.kind ?? "flow") === "flow" && (
        <p className="text-xs text-muted-foreground">
          Pages are in the “{flow.section}” section{flow.figmaPage ? ` on the “${flow.figmaPage}” page` : ""}. Press
          Present in Figma to click through the prototype.
        </p>
      )}
      {flow.status === "done" && flow.kind === "directions" && (
        <p className="text-xs text-muted-foreground">Tell the agent which direction to develop, or what to mix.</p>
      )}
    </div>
  );
}
