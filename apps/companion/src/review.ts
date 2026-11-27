import { randomUUID } from "node:crypto";
import type { Review, ReviewIssue } from "@9design/shared";
import { z } from "zod";

/**
 * Design review: after a design turn, a reviewer turn with fresh context (no
 * build conversation, read-only canvas tools) scores the result against the
 * design-review rubric; the designer fixes the open issues and the reviewer
 * re-scores them (verdict pass), up to a few rounds.
 */

export const CRITERIA = ["hierarchy", "layout", "spacing", "typography", "color", "imagery", "consistency", "content"] as const;
const Score = z.number().int().min(0).max(4).nullable();

export const SubmitReviewInput = z.object({
  scores: z.object(Object.fromEntries(CRITERIA.map((c) => [c, Score])) as Record<(typeof CRITERIA)[number], typeof Score>).describe("0-4 per criterion, null when it cannot apply"),
  specificity: z.string().max(400).describe("Authored for this product, or generic? One or two sentences"),
  issues: z
    .array(
      z.object({
        severity: z.enum(["P0", "P1", "P2", "P3"]),
        criterion: z.enum(CRITERIA).optional(),
        nodeId: z.string().max(40).optional().describe("Figma id of the layer (from check_design or the sections list)"),
        problem: z.string().min(1).max(300).describe("What is wrong, with the evidence (measured or seen)"),
        fix: z.string().min(1).max(400).describe("A concrete change the designer can make on the canvas"),
      }),
    )
    .max(12)
    .describe("New issues, most important first (in a verdict pass: only regressions the fixes introduced, at most 3)"),
  verdicts: z
    .array(z.object({ issue: z.number().int().min(1), status: z.enum(["resolved", "partial", "unresolved"]) }))
    .max(30)
    .optional()
    .describe("Verdict pass only: one entry per previous issue number"),
  keep: z.string().max(300).describe("What must not be lost while fixing"),
  summary: z.string().max(400).describe("Two sentences for the user: overall impression and the biggest opportunity"),
  disposition: z.enum(["ship", "fix", "rebuild"]),
});
export type SubmitReviewInput = z.infer<typeof SubmitReviewInput>;

export interface ReviewTarget {
  id: string;
  name: string;
  width: number;
  height: number;
}

export function newReview(targets: ReviewTarget[], maxRounds: number): Review {
  return { id: randomUUID(), nodeIds: targets.map((t) => t.id), names: targets.map((t) => t.name), status: "reviewing", round: 1, maxRounds, issues: [], history: [] };
}

const BLOCKING = new Set(["P0", "P1", "P2"]);
const isOpen = (i: ReviewIssue) => i.status === "open" || i.status === "partial" || i.status === "unresolved";

/** Fold a submitted review into the running one. The disposition is derived from what is open, not taken on trust. */
export function applySubmission(review: Review, s: SubmitReviewInput): void {
  if (s.verdicts) {
    const open = review.issues.filter(isOpen);
    for (const v of s.verdicts) {
      const issue = open[v.issue - 1];
      if (issue) issue.status = v.status;
    }
  }
  const next = review.issues.length;
  s.issues.slice(0, review.round > 1 ? 3 : 12).forEach((i, k) =>
    review.issues.push({ n: next + k + 1, severity: i.severity, ...(i.criterion ? { criterion: i.criterion } : {}), ...(i.nodeId ? { nodeId: i.nodeId } : {}), problem: i.problem, fix: i.fix, status: "open", round: review.round }),
  );
  const values = Object.values(s.scores).filter((v): v is number => typeof v === "number");
  review.score = values.reduce((a, b) => a + b, 0);
  review.maxScore = values.length * 4;
  review.scores = s.scores;
  review.summary = s.summary;
  review.specificity = s.specificity;
  review.keep = s.keep;
  const blocking = review.issues.filter((i) => isOpen(i) && BLOCKING.has(i.severity)).length;
  review.disposition = s.disposition === "rebuild" ? "rebuild" : blocking ? "fix" : "ship";
  review.history.push({ round: review.round, score: review.score, maxScore: review.maxScore, open: review.issues.filter(isOpen).length });
}

export function openIssues(review: Review): ReviewIssue[] {
  return review.issues.filter(isOpen);
}

const issueLine = (i: ReviewIssue, n: number) =>
  `${n}. [${i.severity}${i.criterion ? ` · ${i.criterion}` : ""}] ${i.problem}${i.nodeId ? ` (layer ${i.nodeId})` : ""} → ${i.fix}`;

/** The reviewer's prompt: what to review, the rubric, and in later rounds the issues to give verdicts on. */
export function reviewPrompt(review: Review, targets: ReviewTarget[], request: string, rubric: string, opts: { placeholderPhotos?: boolean } = {}): string {
  const what = targets.map((t) => `- "${t.name}" (id ${t.id}, ${t.width}×${t.height}px)`).join("\n");
  const previous = openIssues(review);
  const verdict = review.round > 1 && previous.length;
  return `You are the design reviewer. Review ${targets.length > 1 ? "these designs" : "this design"} on the canvas:
${what}

The user asked for: "${request.slice(0, 600)}"
Check that the design covers what they asked for.
${opts.placeholderPhotos ? "\nThe photos are random placeholders (no photo service is set up), so their subjects cannot match the content. Judge photo slots by size, crop, placement and contrast with text, not by what they show, and do not file issues about a photo's subject.\n" : ""}
${verdict ? `This is a verdict pass (round ${review.round}). The designer changed the canvas to fix these issues from the last round:
${previous.map((i, k) => issueLine(i, k + 1)).join("\n")}
Give a verdict for each by its number in \`verdicts\`, judged only by fresh screenshots and check_design. Report only regressions the fixes introduced as new issues (at most 3).

` : ""}You can look (screenshot, check_design, get_design_context) but not edit. Follow the rubric below, then call submit_review exactly once and stop.

<skill name="design-review">
${rubric}
</skill>`;
}

/** The designer's prompt for one fix round. */
export function fixPrompt(review: Review): string {
  const open = openIssues(review);
  const blocking = open.filter((i) => BLOCKING.has(i.severity));
  return `A design review of ${review.names.map((n) => `"${n}"`).join(", ")} (round ${review.round}, score ${review.score}/${review.maxScore}, ${review.disposition}) found these issues:
${open.map((i, k) => issueLine(i, k + 1)).join("\n")}

${review.disposition === "rebuild" ? "The reviewer says the structure does not work: rebuild the named sections (render_html with replaceId), keeping what works." : `Fix ${blocking.length ? "every P0-P2 issue, and P3 ones when they are cheap" : "the P3 issues that are cheap to fix"}.`}
Use update for small changes (text, sizes, colors, spacing, fill/hug) and render_html with replaceId = the section's or layer's id for layout changes (keep its content and design language). Do not redesign what works. Keep: ${review.keep ?? "the overall direction"}.
Check the result with one screenshot, then reply with one short sentence.`;
}

export function reviewNotice(review: Review): string {
  const first = review.history[0];
  const last = review.history[review.history.length - 1];
  if (!last) return "Review did not finish.";
  const fixed = review.issues.filter((i) => i.status === "resolved").length;
  const open = openIssues(review);
  const score = (h: { score: number; maxScore: number }) => (h.maxScore ? `${h.score}/${h.maxScore}` : "unscored");
  const trend = first && first !== last ? `${score(first)} → ${score(last)}` : score(last);
  return `Review: ${trend} · ${review.disposition}${fixed ? ` · fixed ${fixed}` : ""}${open.length ? ` · ${open.length} open (${open.map((i) => i.severity).join(", ")})` : ""}`;
}
