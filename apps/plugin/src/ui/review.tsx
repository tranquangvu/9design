import { useEffect, useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleDotIcon,
  Loader2Icon,
  ScanEyeIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import type { Review, ReviewIssue } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { cn } from "./lib/utils";

const SEVERITY_CLASS: Record<ReviewIssue["severity"], string> = {
  P0: "bg-destructive text-on-destructive",
  P1: "bg-destructive/15 text-destructive-foreground",
  P2: "bg-warning/20 text-foreground",
  P3: "bg-muted text-muted-foreground",
};

/** The running or last design review: score per round, issues with their status, click an issue to select its layer. */
export function ReviewCard({
  review,
  stale,
  working,
  onShow,
  onDismiss,
  onFix,
}: {
  review: Review;
  stale?: boolean;
  /** Something else runs: "Fix remaining issues" waits. */
  working?: boolean;
  onShow: (nodeId: string) => void;
  onDismiss: () => void;
  /** One more fix round and verdict pass on the open issues. */
  onFix: () => void;
}) {
  const [open, setOpen] = useState(true);
  // A later turn may have changed the canvas: the card no longer describes it, so fold it away.
  useEffect(() => {
    if (stale) setOpen(false);
  }, [stale]);
  const running = review.status === "reviewing" || review.status === "fixing";
  const last = review.history[review.history.length - 1];
  const first = review.history[0];
  const issues = review.issues.filter((i) => i.severity !== "P3" || i.status !== "resolved");
  const unresolved = review.issues.filter((i) => i.status !== "resolved").length;
  // A later turn may have changed the canvas (stale): its issues may no longer be there to fix.
  const canFix = !running && !stale && unresolved > 0;
  return (
    <div className="mx-2.5 mb-1.5 flex shrink-0 flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
      <div className="flex items-center gap-2">
        <ScanEyeIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {running
            ? review.status === "reviewing"
              ? `Reviewing · round ${review.round}`
              : `Fixing · round ${review.round}`
            : stale
              ? "Earlier review"
              : "Design review"}
        </span>
        {last && (
          <Badge variant={review.disposition === "ship" ? "success" : "secondary"}>
            {last.maxScore
              ? first && first !== last && first.maxScore
                ? `${first.score} → ${last.score}/${last.maxScore}`
                : `${last.score}/${last.maxScore}`
              : "unscored"}
            {review.disposition ? ` · ${review.disposition}` : ""}
          </Badge>
        )}
        {running ? (
          <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss review" onClick={onDismiss}>
            <XIcon />
          </Button>
        )}
        {issues.length > 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={open ? "Hide issues" : "Show issues"}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        )}
      </div>
      {review.summary && open && <p className="text-xs text-muted-foreground">{review.summary}</p>}
      {open && issues.length > 0 && (
        <ScrollArea viewportClassName="max-h-40">
          <div className="flex flex-col">
            {issues.map((i) => (
              <button
                key={i.n}
                disabled={!i.nodeId}
                onClick={() => i.nodeId && onShow(i.nodeId)}
                title={`${i.problem}\n→ ${i.fix}`}
                className="flex items-start gap-2 rounded-sm px-1 py-1 text-left text-xs hover:bg-accent disabled:hover:bg-transparent"
              >
                <span className="flex h-4 shrink-0 items-center">
                  {i.status === "resolved" ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : i.status === "partial" || i.status === "unresolved" ? (
                    <TriangleAlertIcon className="size-3.5 text-muted-foreground" />
                  ) : (
                    <CircleDotIcon className="size-3.5 text-muted-foreground" />
                  )}
                </span>
                <span
                  className={cn("shrink-0 rounded px-1 text-[10px] leading-4 font-medium", SEVERITY_CLASS[i.severity])}
                >
                  {i.severity}
                </span>
                <span className={cn("min-w-0 flex-1", i.status === "resolved" && "text-muted-foreground line-through")}>
                  {i.problem}
                </span>
              </button>
            ))}
          </div>
        </ScrollArea>
      )}
      {review.status === "stopped" && (
        <p className="text-xs text-muted-foreground">Review stopped. Type /review to run it again.</p>
      )}
      {canFix && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {unresolved === 1 ? "1 issue left" : `${unresolved} issues left`}
          </span>
          <Button variant="outline" size="xs" disabled={working} onClick={onFix}>
            <WrenchIcon /> Fix remaining issues
          </Button>
        </div>
      )}
    </div>
  );
}
