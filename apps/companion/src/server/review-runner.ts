import type { ModelRef, Review, ToolName } from "@9design/shared";

import { type LocalToolContext, type LocalToolName } from "../local-tools";
import { JOB_TOOLS } from "../tool-scope";
import {
  applySubmission,
  fixable,
  fixPrompt,
  newReview,
  reviewNotice,
  reviewPrompt,
  severeOpen,
  type ReviewTarget,
  type SubmitReviewInput,
} from "../review";
import type { PlanContext } from "../plan";
import { groupOf } from "../responsive";
import { responsiveNotes } from "./edit-tracking";
import { loadSkills } from "../skills";
import type { Connection } from "./connection";
import { STOPPED, type TurnEnd } from "./util";

/** The reviewer looks and measures; it cannot edit. */
const REVIEW_CANVAS_TOOLS: ToolName[] = ["screenshot", "check_design", "get_design_context"];
const REVIEW_LOCAL_TOOLS: LocalToolName[] = ["submit_review", "load_skill", "read_skill_file"];
/** Other breakpoints of the reviewed designs, on top of the (at most three) designs themselves. */
const MAX_VIEWPORTS = 3;
/** Designs one reviewer turn looks at (each costs screenshots); more are reviewed in separate runs. */
export const MAX_REVIEW_TARGETS = 3;

/** A review's inputs, kept after it ends for "Fix remaining issues". */
interface ReviewContext {
  sessionId: string | null;
  targets: ReviewTarget[];
  elsewhere: string[];
  request: string;
  model: ModelRef | null;
  plan?: PlanContext;
  second?: { reviewer: ModelRef; label: string; note: string };
}

/**
 * Design review (docs/architecture.md#design-review): review → fix → re-review. The reviewer runs
 * in a fresh, unsaved thread with read-only canvas tools; the designer fixes in the session thread.
 */
export class ReviewRunner {
  /** The running or last design review. */
  private review: Review | null = null;
  private running = false;
  private stopRequested = false;
  /** What the current reviewer turn submitted. */
  private submitted: SubmitReviewInput | null = null;
  /** submit_review works only while a reviewer turn runs. */
  private turnActive = false;
  /** What the last review ran with, so "Fix remaining issues" can continue it. */
  private context: ReviewContext | null = null;

  constructor(private conn: Connection) {}

  /** The running or last review (the job recap reports it). */
  get last(): Review | null {
    return this.review;
  }

  get isRunning() {
    return this.running;
  }

  /** Stop after the current turn (the turn itself is aborted by the caller). */
  stop() {
    if (this.running) this.stopRequested = true;
  }

  /** Another session was opened: its review panel starts empty, unless a review is still running. */
  reset() {
    if (this.running) return;
    this.review = null;
    this.context = null;
    this.send();
  }

  /** Hooks for submit_review; only live while a reviewer turn runs. */
  hooks(): LocalToolContext["review"] {
    return {
      submit: (r) => {
        if (!this.turnActive) throw new Error("submit_review is only available in design review turns.");
        this.submitted = r;
      },
    };
  }

  /** A render replaced `oldId` with `newId`: the running review follows it. */
  replaced(oldId: string, newId: string) {
    if (this.review) this.review.nodeIds = this.review.nodeIds.map((id) => (id === oldId ? newId : id));
  }

  /**
   * Review → fix → re-review, up to `maxFixes` fix rounds, plus one more when P0/P1 issues are still
   * open after the last (not for a second opinion, which only critiques). Null when there is nothing
   * to review (the frames are gone or too small).
   */
  async run(
    sessionId: string | null,
    ids: string[],
    request: string,
    model: ModelRef | null,
    maxFixes: number,
    /** The plan the design was built from: the reviewer checks its sections and checks. */
    plan?: PlanContext,
    /** A second opinion: this model reviews (not the routine one), told it is an outside look. */
    second?: { reviewer: ModelRef; label: string; note: string },
  ): Promise<Review | null> {
    let targets: ReviewTarget[];
    // Designs of the same request left out of this run: the reviewer must not file them as missing.
    let elsewhere: string[];
    try {
      ({ targets, elsewhere } = await this.targets(ids));
    } catch {
      return null;
    }
    if (!targets.length) return null;

    const review = newReview(targets, maxFixes + 1);
    this.review = review;
    this.context = {
      sessionId,
      targets,
      elsewhere,
      request,
      model,
      ...(plan ? { plan } : {}),
      ...(second ? { second } : {}),
    };
    return this.loop(review, this.context, maxFixes, { fixFirst: false, extraRound: !second });
  }

  /** The last review left issues open and nothing runs: "Fix remaining issues" can continue it. */
  get canFixMore(): boolean {
    return !this.running && !!this.review && !!this.context && fixable(this.review);
  }

  /**
   * "Fix remaining issues": one more fix round on the last review's open issues, then a verdict pass.
   * Null when there is nothing to continue.
   */
  async more(): Promise<Review | null> {
    const review = this.review;
    const context = this.context;
    if (!review || !context || this.running || !fixable(review)) return null;
    review.maxRounds = review.round + 1;
    return this.loop(review, context, review.round, { fixFirst: true, extraRound: false });
  }

  /** The review loop: reviewer turn, then (unless done) a fix turn, until the rounds run out. */
  private async loop(
    review: Review,
    context: ReviewContext,
    maxFixes: number,
    opts: { fixFirst: boolean; extraRound: boolean },
  ): Promise<Review> {
    let { sessionId } = context;
    const { request, model, plan, second } = context;
    const rubric =
      (await loadSkills(this.conn.projectId, { includeDisabled: true })).find((s) => s.name === "design-review")
        ?.body ?? "";
    const placeholderPhotos = !Object.keys(await this.conn.photoKeys()).length;
    let fixNext = opts.fixFirst;
    let extraRound = opts.extraRound;
    this.running = true;
    this.stopRequested = false;

    try {
      for (;;) {
        if (!fixNext) {
          review.status = "reviewing";
          this.send();
          const end = await this.reviewerTurn(
            sessionId,
            review,
            reviewPrompt(review, context.targets, request, rubric, {
              placeholderPhotos,
              elsewhere: context.elsewhere,
              ...(plan ? { plan } : {}),
            }) + (second ? `\n\n${second.note}` : ""),
            model,
            second,
          );
          this.conn.send(end);
          sessionId = this.conn.currentSessionId;

          const submitted = this.submitted;
          if (this.stopRequested || !submitted) {
            review.status = "stopped";
            if (!this.stopRequested) this.conn.notify("The reviewer did not submit a review.");
            break;
          }
          applySubmission(review, submitted);
          this.send();
          if (review.disposition === "ship") {
            review.status = "done";
            break;
          }
          if (review.round > maxFixes) {
            // Out of rounds with a serious problem left: one more round, once. Smaller ones are left
            // for the user ("Fix remaining issues"), so a review does not run on and on.
            if (!extraRound || !severeOpen(review)) {
              review.status = "done";
              break;
            }
            extraRound = false;
            maxFixes++;
            review.maxRounds++;
          }
        }
        fixNext = false;

        review.status = "fixing";
        this.send();
        // A weak structure is compared with references here, with no research budget: the design exists.
        // Only when a reference site shows this platform; otherwise the fix comes from the critique alone.
        const references =
          (await this.conn.hasReferencesFor(this.conn.mobileDesign() ? "mobile" : "web")) &&
          (await loadSkills(this.conn.projectId)).some((s) => s.name === "design-references");
        // The fix turn carries no selection, so it would not otherwise hear that these frames are
        // widths of one responsive design. Without the shared source it patches each frame with
        // `update`, the source keeps the problems the review just fixed, and the next change to the
        // design redraws them from it.
        const responsive = await responsiveNotes(this.conn.projectId, review.nodeIds);
        const fix = await this.conn.modelTurn(
          sessionId,
          `Fixing review issues · round ${review.round}`,
          responsive ? `${responsive}\n\n${fixPrompt(review, { references })}` : fixPrompt(review, { references }),
          this.conn.context,
          // A fix round redraws or patches the frames the critique names: the drawing tools, plus
          // references only on the rounds that compare with them.
          references ? [...JOB_TOOLS.local, "browse_reference"] : JOB_TOOLS.local,
          model,
          false,
          { secondOpinion: true, canvasTools: JOB_TOOLS.canvas },
        );
        this.conn.send(fix);
        sessionId = this.conn.currentSessionId;
        context.sessionId = sessionId;
        if (this.stopRequested || STOPPED.includes(fix.stopReason)) {
          review.status = "stopped";
          break;
        }

        review.round++;
        // Fixes may have replaced the frames; follow them. A responsive fix redraws every width, so
        // the other versions are looked up again instead of kept by id.
        context.targets = context.targets.map((t, i) => ({ ...t, id: review.nodeIds[i] ?? t.id }));
        if (context.targets.some((t) => t.viewportOf)) {
          ({ targets: context.targets } = await this.targets(
            context.targets.flatMap((t) => (t.viewportOf ? [] : [t.id])),
          ));
          review.nodeIds = context.targets.map((t) => t.id);
          review.names = context.targets.map((t) => t.name);
        }
      }
    } finally {
      this.running = false;
      this.stopRequested = false;
      this.send();
    }

    if (review.history.length) this.conn.notify(reviewNotice(review));
    return review;
  }

  /** One reviewer turn: a fresh thread on the routine model, with submit_review live. */
  private async reviewerTurn(
    sessionId: string | null,
    review: Review,
    prompt: string,
    model: ModelRef | null,
    second?: { reviewer: ModelRef; label: string },
  ): Promise<TurnEnd> {
    this.submitted = null;
    this.turnActive = true;
    try {
      return await this.conn.modelTurn(
        sessionId,
        `Design review · round ${review.round}`,
        prompt,
        this.conn.context,
        REVIEW_LOCAL_TOOLS,
        second?.reviewer ?? (await this.conn.routine(model)),
        false,
        { ephemeral: true, reviewer: true, canvasTools: REVIEW_CANVAS_TOOLS, label: second?.label ?? "Reviewer" },
      );
    } finally {
      this.turnActive = false;
    }
  }

  private send() {
    this.conn.send({ type: "review", review: this.review });
  }

  /**
   * The Figma frames to review: existing nodes, without ones nested in another target, plus the
   * other widths of a responsive design (where layouts actually break). At most MAX_REVIEW_TARGETS
   * designs, the newest; `elsewhere` names the ones left out.
   */
  private async targets(ids: string[]): Promise<{ targets: ReviewTarget[]; elsewhere: string[] }> {
    const unique = [...new Set(ids)];
    const info = (await this.conn.callTool("node_info", { ids: unique }, "agent")) as {
      nodes: (ReviewTarget & { top?: string })[];
    };
    const found = info.nodes.filter((n) => n.width >= 40 && n.height >= 40);
    const foundIds = new Set(found.map((n) => n.id));
    const roots = found.filter((n) => !n.top || n.top === n.id || !foundIds.has(n.top));
    const primary = roots.slice(-MAX_REVIEW_TARGETS);
    const elsewhere = roots.slice(0, -MAX_REVIEW_TARGETS).map((n) => n.name);
    return { targets: [...primary, ...(await this.otherViewports(primary))], elsewhere };
  }

  /** The same designs at their other breakpoints, newest first, at most MAX_VIEWPORTS of them. */
  private async otherViewports(primary: ReviewTarget[]): Promise<ReviewTarget[]> {
    const picked = new Set(primary.map((t) => t.id));
    const wanted: { id: string; of: string }[] = [];
    for (const target of primary) {
      const group = await groupOf(this.conn.projectId, target.id);
      if (!group) continue;
      for (const id of Object.values(group.frames)) {
        if (picked.has(id)) continue;
        picked.add(id);
        wanted.push({ id, of: target.name });
      }
    }
    if (!wanted.length) return [];
    const info = (await this.conn.callTool(
      "node_info",
      { ids: wanted.slice(0, MAX_VIEWPORTS).map((w) => w.id) },
      "agent",
    )) as { nodes: ReviewTarget[] };
    return info.nodes
      .filter((n) => n.width >= 40 && n.height >= 40)
      .map((n) => ({ ...n, viewportOf: wanted.find((w) => w.id === n.id)?.of ?? primary[0]!.name }));
  }
}
