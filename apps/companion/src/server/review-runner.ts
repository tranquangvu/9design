import type { ModelRef, Review, ToolName } from "@9design/shared";

import { DEFAULT_LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "../local-tools";
import {
  applySubmission,
  fixPrompt,
  newReview,
  reviewNotice,
  reviewPrompt,
  type ReviewTarget,
  type SubmitReviewInput,
} from "../review";
import type { PlanContext } from "../plan";
import { loadSkills } from "../skills";
import type { Connection } from "./connection";
import { STOPPED, type TurnEnd } from "./util";

/** The reviewer looks and measures; it cannot edit. */
const REVIEW_CANVAS_TOOLS: ToolName[] = ["screenshot", "check_design", "get_design_context"];
const REVIEW_LOCAL_TOOLS: LocalToolName[] = ["submit_review", "load_skill", "read_skill_file"];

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
   * Review → fix → re-review, up to `maxFixes` fix rounds. Null when there is nothing to review
   * (the frames are gone or too small).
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
    try {
      targets = await this.targets(ids);
    } catch {
      return null;
    }
    if (!targets.length) return null;

    const rubric =
      (await loadSkills(this.conn.projectId, { includeDisabled: true })).find((s) => s.name === "design-review")
        ?.body ?? "";
    const placeholderPhotos = !Object.keys(await this.conn.photoKeys()).length;
    const review = newReview(targets, maxFixes + 1);
    this.review = review;
    this.running = true;
    this.stopRequested = false;

    try {
      for (;;) {
        review.status = "reviewing";
        this.send();
        const end = await this.reviewerTurn(
          sessionId,
          review,
          reviewPrompt(review, targets, request, rubric, {
            placeholderPhotos,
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
        if (review.disposition === "ship" || review.round > maxFixes) {
          review.status = "done";
          break;
        }

        review.status = "fixing";
        this.send();
        // A weak structure is compared with references here, with no research budget: the design exists.
        // Only when a reference site shows this platform; otherwise the fix comes from the critique alone.
        const references =
          (await this.conn.hasReferencesFor(this.conn.mobileDesign() ? "mobile" : "web")) &&
          (await loadSkills(this.conn.projectId)).some((s) => s.name === "design-references");
        const fix = await this.conn.modelTurn(
          sessionId,
          `Fixing review issues · round ${review.round}`,
          fixPrompt(review, { references }),
          this.conn.context,
          DEFAULT_LOCAL_TOOLS,
          model,
          false,
          { secondOpinion: true },
        );
        this.conn.send(fix);
        if (this.stopRequested || STOPPED.includes(fix.stopReason)) {
          review.status = "stopped";
          break;
        }

        review.round++;
        // Fixes may have replaced the frames; follow them.
        targets = targets.map((t, i) => ({ ...t, id: review.nodeIds[i] ?? t.id }));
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
        { ephemeral: true, canvasTools: REVIEW_CANVAS_TOOLS, label: second?.label ?? "Reviewer" },
      );
    } finally {
      this.turnActive = false;
    }
  }

  private send() {
    this.conn.send({ type: "review", review: this.review });
  }

  /** The Figma frames to review: existing nodes, without ones nested in another target. */
  private async targets(ids: string[]): Promise<ReviewTarget[]> {
    const unique = [...new Set(ids)];
    const info = (await this.conn.callTool("node_info", { ids: unique }, "agent")) as {
      nodes: (ReviewTarget & { top?: string })[];
    };
    const found = info.nodes.filter((n) => n.width >= 40 && n.height >= 40);
    const foundIds = new Set(found.map((n) => n.id));
    return found.filter((n) => !n.top || n.top === n.id || !foundIds.has(n.top)).slice(-3);
  }
}
