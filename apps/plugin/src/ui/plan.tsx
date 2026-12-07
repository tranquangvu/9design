import { useEffect, useState, type ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, ClipboardListIcon, HammerIcon, XIcon } from "lucide-react";
import { STYLE_PRESETS, type DesignPlan, type LearnedPrinciple, type PlannedDesignSystem } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";

const APPROVAL_LABEL: Record<DesignPlan["approval"], string> = {
  pending: "Waiting for you",
  approved: "Approved",
  not_required: "Plan",
};

/**
 * The plan for a new screen: what the agent understood and will build, and how it will be checked.
 * While it waits for approval the user approves it here, or types what to change.
 */
export function PlanCard({
  plan,
  working,
  onApprove,
  onDismiss,
}: {
  plan: DesignPlan;
  working: boolean;
  onApprove: () => void;
  onDismiss: () => void;
}) {
  const pending = plan.approval === "pending";
  const [open, setOpen] = useState(pending);
  // A new plan to approve opens; once it is approved it folds away to leave room for the build.
  useEffect(() => setOpen(plan.approval === "pending"), [plan.id, plan.approval]);

  return (
    <div className="mx-2.5 mb-1.5 flex shrink-0 flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
      <div className="flex items-center gap-2">
        <ClipboardListIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={plan.goal}>
          {plan.goal}
        </span>
        <Badge variant={plan.approval === "approved" ? "success" : "secondary"}>{APPROVAL_LABEL[plan.approval]}</Badge>
        {!pending && (
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss plan" onClick={onDismiss}>
            <XIcon />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={open ? "Hide plan" : "Show plan"}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Button>
      </div>
      {open && (
        <ScrollArea viewportClassName="max-h-56">
          <div className="flex flex-col gap-2 text-xs">
            <p className="text-muted-foreground">{plan.platform}</p>
            <PlanList title="Understood">
              {plan.research.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </PlanList>
            <div>
              <p className="font-medium">Direction</p>
              <p className="text-muted-foreground">{plan.direction}</p>
            </div>
            {plan.designSystem && <PlannedSystem planned={plan.designSystem} />}
            <PlanList title="Sections" ordered>
              {plan.sections.map((s, i) => (
                <li key={i}>
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted-foreground"> · {s.purpose}</span>
                </li>
              ))}
            </PlanList>
            {plan.states && plan.states.length > 0 && (
              <div>
                <p className="font-medium">States</p>
                <p className="text-muted-foreground">{plan.states.join(" · ")}</p>
              </div>
            )}
            {plan.learned && plan.learned.length > 0 && <LearnedList learned={plan.learned} />}
            <div>
              <p className="font-medium">Checks</p>
              <ul className="flex flex-col gap-0.5">
                {plan.checks.map((c, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-muted-foreground">
                    <CheckIcon className="mt-0.5 size-3 shrink-0" />
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </ScrollArea>
      )}
      {pending && !working && (
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onApprove}>
            <HammerIcon /> Approve & build
          </Button>
          <span className="text-xs text-muted-foreground">or type what to change</span>
        </div>
      )}
    </div>
  );
}

function PlanList({ title, ordered, children }: { title: string; ordered?: boolean; children: ReactNode }) {
  const List = ordered ? "ol" : "ul";
  return (
    <div>
      <p className="font-medium">{title}</p>
      <List className={ordered ? "list-decimal pl-4" : "list-disc pl-4 text-muted-foreground"}>{children}</List>
    </div>
  );
}

/** A reference's source as the card shows it: host and path for a URL ("shadcnblocks.com/block/pricing-9"), else the title. */
export function sourceLabel(source: string): string {
  try {
    const u = new URL(source);
    const path = u.pathname.replace(/\/$/, "");
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return source;
  }
}

/** What research took from references: principles, each with where it was seen, so the user sees what was taken. */
export function LearnedList({ learned }: { learned: LearnedPrinciple[] }) {
  return (
    <div>
      <p className="font-medium">Learned from references</p>
      <ul className="flex flex-col gap-0.5">
        {learned.map((l, i) => (
          <li key={i} className="text-muted-foreground">
            {l.principle}
            <span className="block truncate text-[10px]" title={l.source}>
              {sourceLabel(l.source)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The design system a plan proposes for a project without one: what will be set up, and why. */
export function PlannedSystem({ planned }: { planned: PlannedDesignSystem }) {
  const { system: ds, why } = planned;
  const style = STYLE_PRESETS.find((s) => s.id === ds.style)?.title ?? ds.style;
  const fonts = ds.headingFont && ds.headingFont !== ds.font ? `${ds.headingFont} / ${ds.font}` : ds.font;
  return (
    <div>
      <p className="font-medium">Design system</p>
      <div className="flex items-center gap-1.5 text-muted-foreground">
        {ds.brandColor && (
          <span
            className="size-3 shrink-0 rounded-full shadow-[inset_0_0_0_1px_var(--swatch-edge)]"
            style={{ background: ds.brandColor }}
          />
        )}
        <span className="min-w-0 truncate">
          {[ds.brandColor, fonts, `radius ${ds.radius}`, ds.mode === "dark" ? "Dark" : "Light", style]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <p className="text-muted-foreground">{why}</p>
    </div>
  );
}
