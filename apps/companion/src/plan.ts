import { randomUUID } from "node:crypto";
import {
  BASE_COLOR_IDS,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  ICON_LIBRARIES,
  parseDesignSystem,
  STYLE_PRESETS,
  THEME_TOKENS,
  type DesignPlan,
  type DesignSystem,
  type Flow,
  type LearnedPrinciple,
  type PlannedDesignSystem,
} from "@9design/shared";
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

const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Exact token colors per appearance (set_design_system's overrides, a plan's designSystem). */
export const TOKEN_COLORS = z.partialRecord(z.enum(THEME_TOKENS), HEX);

/** The design system a plan proposes for a project that has none yet (plan_design, plan_flow). */
export const PlannedDesignSystemInput = z
  .object({
    brandColor: HEX.describe("The product's main color (hex): the brand's exact one, or your deliberate pick"),
    font: z.string().describe("Body font, a curated Google Font"),
    headingFont: z.string().nullable().optional().describe("Heading font when it differs from the body font"),
    radius: z.number().min(0).max(1.5).describe("rem, e.g. 0.625"),
    mode: z.enum(["light", "dark"]),
    style: z
      .enum(STYLE_PRESETS.map((s) => s.id) as [string, ...string[]])
      .describe("Kit style id (web pages); what each looks like is in set_design_system's style"),
    baseColor: z.enum(BASE_COLOR_IDS as [string, ...string[]]).describe("Neutral family of surfaces, text and borders"),
    icons: z.enum(ICON_LIBRARIES.map((i) => i.id) as [string, ...string[]]),
    overrides: z
      .object({ light: TOKEN_COLORS.optional(), dark: TOKEN_COLORS.optional() })
      .optional()
      .describe("Other exact token colors the brand prescribes, per appearance"),
    why: Line(240).describe("One line on why these choices fit the product, shown to the user"),
  })
  .optional()
  .describe(
    "Only while the project has no design system (see 'Design system (none yet)'): the one you chose for this product. Shown with the plan and applied before its first design. Leave it out for a graphic (banner, poster, social post, illustration, …): graphics need none",
  );
type PlannedDesignSystemInput = NonNullable<z.infer<typeof PlannedDesignSystemInput>>;

export const CURATED_FONTS = new Set(FONTS.map((f) => f.family));

/** Fonts must be curated Google Fonts: the error names them so the model can pick again. */
export function checkCuratedFonts(...fonts: (string | null | undefined)[]) {
  for (const f of fonts) {
    if (f && !CURATED_FONTS.has(f))
      throw new Error(
        `"${f}" is not one of the curated fonts. Pick the closest from: ${FONTS.map((x) => x.family).join(", ")}`,
      );
  }
}

/** A plan's proposed design system → a complete, valid one (every choice is the model's; only structure comes from the default). */
export function plannedDesignSystem({ why, ...choices }: PlannedDesignSystemInput): PlannedDesignSystem {
  checkCuratedFonts(choices.font, choices.headingFont);
  const system = parseDesignSystem({
    ...DEFAULT_DESIGN_SYSTEM,
    ...Object.fromEntries(Object.entries(choices).filter(([, v]) => v !== undefined)),
    accent: null,
  });
  if (!system) throw new Error("designSystem: invalid choices.");
  return { system: system as DesignSystem, why };
}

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
  designSystem: PlannedDesignSystemInput,
});
export type PlanDesignInput = z.infer<typeof PlanDesignInput>;

/** `designSystem`: the input's proposal, resolved, when the project has no design system yet. */
export function createPlan(
  input: PlanDesignInput,
  approval: DesignPlan["approval"],
  designSystem?: PlannedDesignSystem,
): DesignPlan {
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
    ...(designSystem ? { designSystem } : {}),
    approval,
    createdAt: new Date().toISOString(),
  };
}

/** The plan as text for a prompt (the build turn after approval, the reviewer). */
export function planBrief(
  plan: Pick<
    DesignPlan,
    "goal" | "platform" | "direction" | "sections" | "checks" | "states" | "learned" | "designSystem"
  >,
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
${plan.checks.map((c) => `- ${c}`).join("\n")}${plan.learned?.length ? `\n${learnedBrief(plan.learned)}` : ""}${plan.designSystem ? `\n${plannedBrief(plan.designSystem)}` : ""}`;
}

/** A proposed design system for a prompt: it is applied before the first design (DesignSystems.ensure). */
export const plannedBrief = ({ system: s, why }: PlannedDesignSystem) =>
  `Design system (applied before the first design, do not set it again): brand ${s.brandColor}, ${s.font}${s.headingFont ? ` / headings ${s.headingFont}` : ""}, radius ${s.radius}rem, ${s.mode}, ${s.style}. ${why}`;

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
