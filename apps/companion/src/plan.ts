import { randomUUID } from "node:crypto";
import type { DesignPlan, Flow, LearnedPrinciple } from "@9design/shared";
import { z } from "zod";

/**
 * Plans: before a new screen (plan_design) or a flow (plan_flow) is drawn, the model writes down
 * what it found, what it will build and how the result will be checked. With approvals on, the
 * built-in agent stops there until the user approves; the checks then guide the self-check and the
 * reviewer.
 */

const Line = (max: number) => z.string().min(1).max(max);

/** What research took from references: abstract principles, never a layout, section order, copy or imagery. */
export const Learned = z
  .array(
    z.object({
      principle: Line(200).describe(
        "An abstract principle, e.g. 'the recommended tier stands out by contrast, not a border'",
      ),
      source: Line(300).describe("The reference's URL or title"),
    }),
  )
  .max(5)
  .optional()
  .describe(
    "Up to 5 principles learned from references (only when you looked at some), each with its source. Principles, never a layout to reproduce",
  );

export const PlanDesignInput = z.object({
  goal: Line(400).describe("What is being made and for whom, e.g. 'Pricing page for Quill, a note app for students'"),
  platform: Line(160).describe(
    "Frames and sizes: e.g. 'Responsive web 1440/768/390', 'iPhone screen 393×852', 'Desktop 1440'",
  ),
  research: z
    .array(Line(240))
    .min(2)
    .max(5)
    .describe(
      "2-5 short findings from analyzing the request: who it is for and what they need, the key content and data, tokens and screens to stay consistent with, and assumptions about gaps in the request (so the user can correct them)",
    ),
  direction: Line(400).describe(
    "The visual point of view: the one idea that makes this design specific (its signature)",
  ),
  sections: z
    .array(
      z.object({
        name: Line(60).describe("e.g. 'Hero', 'Plan comparison'"),
        purpose: Line(240),
        content: z.array(Line(160)).max(8).default([]).describe("Key content and components"),
      }),
    )
    .min(1)
    .max(14)
    .describe("The sections, top to bottom"),
  states: z
    .array(Line(120))
    .max(6)
    .optional()
    .describe("States the design must show or allow for (empty, loading, error, long content)"),
  checks: z
    .array(Line(200))
    .min(2)
    .max(6)
    .describe("2-6 acceptance criteria the result will be verified against (each one observable on the canvas)"),
  learned: Learned,
});
export type PlanDesignInput = z.infer<typeof PlanDesignInput>;

export function createPlan(input: PlanDesignInput, approval: DesignPlan["approval"]): DesignPlan {
  return {
    id: randomUUID(),
    goal: input.goal,
    platform: input.platform,
    research: input.research,
    direction: input.direction,
    sections: input.sections.map((s) => ({ name: s.name, purpose: s.purpose, content: s.content })),
    ...(input.states?.length ? { states: input.states } : {}),
    checks: input.checks,
    ...(input.learned?.length ? { learned: input.learned } : {}),
    approval,
    createdAt: new Date().toISOString(),
  };
}

/** The plan as text for a prompt (the build turn after approval, the reviewer). */
export function planBrief(
  plan: Pick<DesignPlan, "goal" | "platform" | "direction" | "sections" | "checks" | "states" | "learned">,
) {
  const sections = plan.sections
    .map((s, i) => `${i + 1}. ${s.name}: ${s.purpose}${s.content.length ? ` (${s.content.join("; ")})` : ""}`)
    .join("\n");
  return `Goal: ${plan.goal}
Platform: ${plan.platform}
Direction: ${plan.direction}
Sections:
${sections}${plan.states?.length ? `\nStates: ${plan.states.join("; ")}` : ""}
Checks:
${plan.checks.map((c) => `- ${c}`).join("\n")}${plan.learned?.length ? `\n${learnedBrief(plan.learned)}` : ""}`;
}

/** Learned principles for a prompt: to apply from the design's own direction, never to copy. */
export const learnedBrief = (learned: readonly LearnedPrinciple[]) =>
  `Learned from references (principles to apply in your own direction; never reproduce a reference's layout, section order, copy or imagery):\n${learned.map((l) => `- ${l.principle} (${l.source})`).join("\n")}`;

/** What the reviewer is told about a plan: enough to find what is missing, nothing else. */
export interface PlanContext {
  goal: string;
  sections: { name: string; purpose: string }[];
  checks: string[];
}

export const planContext = (plan: DesignPlan): PlanContext => ({
  goal: plan.goal,
  sections: plan.sections.map(({ name, purpose }) => ({ name, purpose })),
  checks: plan.checks,
});

/** A flow page's part of its flow's plan, for that page's review. */
export function flowPageContext(flow: Flow, pageId: string): PlanContext | undefined {
  const page = flow.pages.find((p) => p.id === pageId);
  if (!page || !flow.checks?.length) return undefined;
  return {
    goal: `${flow.name}: ${flow.summary}`.slice(0, 600),
    sections: page.content.map((c) => ({ name: c, purpose: page.purpose })),
    checks: flow.checks,
  };
}

/**
 * Tools that create or change canvas content (or start a build). While a plan waits for the
 * user's approval in the turn that made it, these are refused. Reads, screenshots and planning
 * tools stay available.
 */
const WRITES = new Set([
  "render_html",
  "render",
  "update",
  "duplicate",
  "prototype",
  "motion",
  "annotate",
  "organize",
  "componentize",
  "sticky_notes",
  "draw_diagram",
  "set_design_system",
  "import_tokens",
  "plan_variants",
]);

export function writesCanvas(name: string, input?: unknown): boolean {
  // An audit only reads unless it is asked to bind values in place.
  if (name === "audit_design_system") return (input as { fix?: boolean } | undefined)?.fix === true;
  return WRITES.has(name);
}

export const WAITING_FOR_APPROVAL =
  "Waiting for the user to approve the plan: nothing may be drawn or changed in this turn. End the turn now with one short sentence asking the user to approve the plan or say what to change.";

/** What plan_design returns to the model. */
export function planResult(plan: DesignPlan, gated: boolean): string {
  return gated
    ? `Plan saved and shown to the user for approval (${plan.sections.length} sections, ${plan.checks.length} checks). Stop here: draw nothing in this turn. Reply with one short sentence asking the user to approve the plan ("Approve & build") or tell you what to change.`
    : `Plan saved and shown to the user (${plan.sections.length} sections, ${plan.checks.length} checks). Now build it as planned, then verify each check with a screenshot and check_design.`;
}
