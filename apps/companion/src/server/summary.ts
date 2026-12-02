import type { Flow, JobSummary, Review } from "@9design/shared";

/**
 * The recap at the end of a prompt's whole job (its turn, the flow it built, the review rounds), like
 * the one Claude shows when it is done: what was made, how the review went, and what is left. Written
 * from what happened, not by the model: it is always there, costs nothing and cannot invent anything.
 */

export interface JobFacts {
  /** How the job ended: finished, stopped by the user, or cut off by an error. */
  end: JobSummary["status"];
  /** Top-level frames drawn or changed in this job, with their layer names (flow screens apart). */
  frames: { id: string; name: string }[];
  /** Edits in place (update, duplicate, annotate…), and the names of the layers the user had selected. */
  edits?: number;
  edited?: string[];
  /** The flow this job built screens of, if any. */
  flow?: Flow | null;
  /** The review this job ran, if any. */
  review?: Review | null;
}

const MAX_NAMES = 4;
const MAX_NEXT = 3;

const quoteList = (names: string[]) => {
  const shown = names.slice(0, MAX_NAMES).map((n) => `"${n}"`);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
};

const clip = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The recap, or null when the job changed nothing on the canvas (a question answered in chat). */
export function jobSummary(facts: JobFacts): JobSummary | null {
  const { flow, review } = facts;
  const flowPages = new Set(flow?.pages.flatMap((p) => (p.frameId ? [p.frameId] : [])) ?? []);
  if (flow?.diagramId) flowPages.add(flow.diagramId);
  const frames = facts.frames.filter((f) => !flowPages.has(f.id));
  const edits = facts.edits ?? 0;
  if (!flow && !review && !frames.length && !edits) return null;

  const points: string[] = [];
  const next: string[] = [];

  if (flow) {
    const built = flow.pages.filter((p) => p.status === "done");
    const failed = flow.pages.filter((p) => p.status === "failed");
    const left = flow.pages.length - built.length;
    const what = (flow.kind ?? "flow") === "flow" ? "screens" : "versions";
    points.push(
      `Built ${built.length}/${flow.pages.length} ${what} of "${flow.name}"${
        flow.figmaPage ? ` on the "${flow.figmaPage}" page` : ` in the "${flow.section}" section`
      }${flow.linked ? `, linked as a clickable prototype (${plural(flow.linked, "link")})` : ""}.`,
    );
    if (failed.length) points.push(`Could not build ${quoteList(failed.map((p) => p.name))}.`);
    if (left > 0) next.push(`Press Continue on the flow card to build the ${plural(left, "screen")} left.`);
    else if (flow.linked) next.push("Press Present in Figma to click through the prototype.");
  }

  if (frames.length) points.push(`Worked on ${quoteList(frames.map((f) => f.name))}.`);
  else if (edits && !flow) {
    const names = facts.edited ?? [];
    points.push(names.length ? `Edited ${quoteList(names)} in place.` : `Made ${plural(edits, "edit")} on the canvas.`);
  }

  const rounds = review?.history ?? [];
  if (review && rounds.length) {
    const first = rounds[0]!;
    const last = rounds[rounds.length - 1]!;
    const fixed = review.issues.filter((i) => i.status === "resolved").length;
    const open = review.issues.filter((i) => i.status !== "resolved");
    const score =
      rounds.length > 1 && first.score !== last.score
        ? `${first.score} → ${last.score}/${last.maxScore}`
        : `${last.score}/${last.maxScore}`;
    points.push(
      `Reviewed: ${score}${fixed ? `, ${plural(fixed, "issue")} fixed` : ""}${
        open.length ? `, ${open.length} still open` : ", nothing left open"
      }.`,
    );
    for (const issue of open.slice(0, MAX_NEXT)) next.push(`${issue.severity}: ${clip(issue.problem)}`);
  }

  const title = { done: "Done", stopped: "Stopped", failed: "Stopped by an error" }[facts.end];
  return { status: facts.end, title, points, next: next.slice(0, MAX_NEXT + 1) };
}
