/**
 * References during research: before a turn's first drawing, the model may look at a few
 * references to raise the quality of a direction it already chose, not to pick one. Browser
 * actions are capped there so research cannot turn into browsing galleries and drifting toward
 * their templates. `search` and `read` stay free (text). Turns that look for a second opinion on
 * existing work (review fix rounds, a selected design) keep today's behaviour: no cap.
 */

/** Browser actions a turn may take before it draws anything. */
export const RESEARCH_BROWSER_ACTIONS = 16;

const BROWSER_ACTIONS = new Set(["open", "click", "scroll", "back", "watch"]);

export const researchBudgetSpent = (cap: number) =>
  `Reference budget for research used (${cap} browser actions before the first design of a turn). Write down the principles you learned (plan_design or plan_flow "learned") and design from your own direction; use search or read for anything else.`;

export class ReferenceBudget {
  private used = 0;
  private drawn = false;
  private exempt = false;

  constructor(private cap = RESEARCH_BROWSER_ACTIONS) {}

  /** A model turn starts. `secondOpinion`: references compare with work already drawn (no research cap). */
  turnStarted(secondOpinion: boolean) {
    this.used = 0;
    this.drawn = false;
    this.exempt = secondOpinion;
  }

  /** The turn drew on the canvas: research is over, later browsing is a comparison with what is there. */
  drew() {
    this.drawn = true;
  }

  /** Before a browse_reference action: throws when research has used its browser actions. */
  spend(action: string) {
    if (!BROWSER_ACTIONS.has(action) || this.exempt || this.drawn) return;
    if (this.used >= this.cap) throw new Error(researchBudgetSpent(this.cap));
    this.used++;
  }
}
