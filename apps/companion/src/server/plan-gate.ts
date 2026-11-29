import type { DesignPlan, ToolSource } from "@9design/shared";

import type { PlanHooks } from "../local-tools";
import { planBrief, WAITING_FOR_APPROVAL, writesCanvas } from "../plan";
import { loadSession, type Session } from "../sessions";
import type { Connection } from "./connection";

/**
 * The current session's plan for a new screen (plan_design) and the approval gate. With approvals
 * on, a turn that plans (plan_design, or plan_flow for the page-by-page build) may not draw
 * anything after it: the user approves first ("Approve & build"), or answers with changes and the
 * model plans again. The plan is saved with the session, like its flow.
 */
export class PlanGate {
  private plan: DesignPlan | null = null;
  /** The session the plan belongs to. */
  private sessionId: string | null = null;
  /** The running turn made a plan that waits for the user: canvas writes are refused until it ends. */
  private holding = false;
  /** The plan the running prompt builds (approved by it, or shown without a gate): the review checks against it. */
  private building: DesignPlan | null = null;
  /** A pending plan the user answered by typing instead of approving. */
  private answered: DesignPlan | null = null;

  constructor(private conn: Connection) {}

  get current(): DesignPlan | null {
    return this.plan;
  }

  /** Tool hooks: only the built-in agent waits for approval; an external agent's plan is shown, not gated. */
  hooks(source: ToolSource): PlanHooks {
    return {
      approval: source === "agent" && this.conn.approvePlans(),
      propose: (plan) => {
        this.plan = plan;
        if (plan.approval === "pending") this.holding = true;
        else this.building = plan;
        this.send();
      },
      hold: () => {
        this.holding = true;
      },
    };
  }

  /** Why a tool call is refused, or null. Turns other than the built-in agent's are never held. */
  blocked(source: ToolSource, name: string, input: unknown): string | null {
    return source === "agent" && this.holding && writesCanvas(name, input) ? WAITING_FOR_APPROVAL : null;
  }

  /** Every model turn starts unheld: the hold covers only the rest of the turn that planned. */
  turnStarted() {
    this.holding = false;
  }

  /**
   * A user prompt starts. `approve`: the id of the plan the user approved with it. Returns the text
   * to add to the model's message (the approved plan), or "".
   */
  async promptStarted(sessionId: string | null, approve: string | undefined): Promise<string> {
    this.building = null;
    this.answered = null;
    // After a restart (or another plugin window) the session's plan is still on disk.
    if (sessionId && this.sessionId !== sessionId) {
      const session = await loadSession(this.conn.projectId, sessionId);
      if (session) this.adopt(session);
    }

    const plan = this.plan;
    if (!plan || plan.approval !== "pending" || this.sessionId !== sessionId) return "";
    if (approve !== plan.id) {
      this.answered = plan;
      return "";
    }

    plan.approval = "approved";
    this.building = plan;
    this.send();
    return `\n\n<approved_plan>\nThe user approved this plan. Build it now as planned, then verify each check.\n${planBrief(plan)}\n</approved_plan>`;
  }

  /** The prompt ended. A pending plan the user answered by typing, and that the model then built (without planning again), was approved by that reply. */
  promptEnded(rendered: boolean) {
    this.holding = false;
    const plan = this.answered;
    this.answered = null;
    if (!plan || plan !== this.plan || plan.approval !== "pending" || !rendered) return;

    plan.approval = "approved";
    this.building = plan;
    this.send();
  }

  /** The plan the last prompt built, for its review. */
  forReview(): DesignPlan | null {
    return this.building;
  }

  /** A session was opened in the panel: its plan becomes the current one. */
  opened(session: Session) {
    this.adopt(session);
    this.send();
  }

  /** A turn runs in `session`: when it is not the plan's session, the session's own plan takes over. */
  follow(session: Session) {
    if (this.sessionId === session.id) return;
    this.adopt(session);
    this.send();
  }

  /** Before `session` is saved: it keeps the plan if it is the plan's session. */
  storeIn(session: Session) {
    if (this.sessionId !== session.id) return;
    if (this.plan) session.plan = this.plan;
    else delete session.plan;
  }

  private adopt(session: Session) {
    this.plan = session.plan ?? null;
    this.sessionId = session.id;
    this.building = null;
    this.answered = null;
  }

  private send() {
    this.conn.send({ type: "plan", plan: this.plan });
  }
}
