import type { Flow, ModelRef, RenderResult } from "@9design/shared";

import { htmlDesign, loadDesignSystem, loadFileDesignSystem } from "../design/system";
import { flowPlatform } from "../devices";
import { diagramHtml } from "../diagram";
import { jobPrompt, journeyProblems, nextPage, pagePrompt } from "../flow";
import { htmlToDsl } from "../html";
import { type FlowHooks } from "../local-tools";
import { JOB_TOOLS, SETUP_LOCAL } from "../tool-scope";
import { flowPageContext } from "../plan";
import { createSession, loadSession, saveSession, summary, type Session } from "../sessions";
import type { Connection } from "./connection";
import { MAX_REVIEW_TARGETS } from "./review-runner";
import { errorText, STOPPED } from "./util";

const PAGE_LABELS = { flow: "Page", responsive: "Version", states: "State", directions: "Direction" } as const;

/**
 * The current session's flow (multi-page flows and jobs: responsive versions, states, directions),
 * kept in memory while its pages are built and saved with the session. `Connection.prompt` hands a
 * planned flow over to `run`, which drives one model turn per page and links the prototype.
 */
export class FlowRunner {
  private flow: Flow | null = null;
  /** The session the flow belongs to. */
  private sessionId: string | null = null;
  private running = false;
  /** Screens built in this run that wait for the review at its end (the first one is reviewed right away). */
  private toReview: string[] = [];
  private reviewedFirst = false;
  private stopRequested = false;

  constructor(private conn: Connection) {}

  get current(): Flow | null {
    return this.flow;
  }

  get isRunning() {
    return this.running;
  }

  /** Stop after the current page. */
  stop() {
    if (this.running) this.stopRequested = true;
  }

  /** The frames of a built flow (not a job), for commands that work on its screens. */
  frameIds(): string[] {
    return this.flow?.pages.flatMap((p) => (p.frameId ? [p.frameId] : [])) ?? [];
  }

  /** Tool hooks for the current session's flow. `auto`: the companion builds the pages itself. */
  hooks(auto: boolean): FlowHooks {
    return {
      auto,
      current: () => this.flow,
      set: (flow) => {
        this.flow = flow;
        this.send();
      },
      rendered: (pageId, frameId) => {
        // A page frame is reviewed with its page (in `run`), not by the turn's auto review.
        this.conn.renderedRoots = this.conn.renderedRoots.filter((id) => id !== frameId);
        const page = this.flow?.pages.find((p) => p.id === pageId);
        if (!page) return;
        page.frameId = frameId;
        page.status = "done";
        this.send();
      },
    };
  }

  /** A session was opened in the panel: its flow becomes the current one, unless a build is running. */
  opened(session: Session) {
    if (!this.running) {
      this.flow = session.flow ?? null;
      this.sessionId = session.id;
      // A build interrupted by a restart is paused, not running.
      if (this.flow?.status === "building") this.flow.status = "paused";
    }
    this.send();
  }

  /** A turn runs in `session`: when it is not the flow's session, the session's own flow takes over. */
  follow(session: Session) {
    if (this.sessionId === session.id) return;
    this.flow = session.flow ?? null;
    this.sessionId = session.id;
    this.send();
  }

  /** Before `session` is saved: it keeps the flow if it is the flow's session. */
  storeIn(session: Session) {
    if (this.sessionId !== session.id) return;
    if (this.flow) session.flow = this.flow;
    else delete session.flow;
  }

  /** A render replaced `oldId` with `newId`: the flow's page follows it. */
  replaced(oldId: string, newId: string) {
    for (const p of this.flow?.pages ?? []) if (p.frameId === oldId) p.frameId = newId;
  }

  /** Continue: retry every page that is not done. False when there is no flow. */
  resume(): boolean {
    if (!this.flow) return false;
    for (const p of this.flow.pages) if (p.status !== "done") p.status = "pending";
    this.flow.status = "building";
    return true;
  }

  /** Start a job (responsive versions) without a planning turn: attach it to the session and build it. */
  async startJob(sessionId: string | null, title: string, job: Flow) {
    let session = sessionId ? await loadSession(this.conn.projectId, sessionId) : null;
    if (!session) {
      session = createSession(this.conn.projectId, title);
      await saveSession(session);
      this.conn.send({ type: "session", session: summary(session) });
    }
    this.conn.currentSessionId = session.id;
    this.sessionId = session.id;
    this.flow = job;
    this.send();
  }

  /** The planning turn did not finish: keep the plan, paused. */
  async pause() {
    if (!this.flow || !this.sessionId) return;
    this.flow.status = "paused";
    await this.save(this.sessionId);
    this.send();
  }

  /** Build the flow's pending pages, one model turn each, then link them as a prototype. */
  async run(model: ModelRef | null) {
    const flow = this.flow;
    const sessionId = this.sessionId;
    if (!flow || !sessionId) return;

    this.running = true;
    this.stopRequested = false;
    this.toReview = [];
    this.reviewedFirst = false;
    // Show the new status (an approved plan is building) before the diagram, which takes a moment.
    this.send();
    if (flow.figmaPage && !flow.diagramId && !flow.pages.some((p) => p.frameId))
      this.conn.notify(`The ${flow.pages.length} screens are drawn on a page of their own: "${flow.figmaPage}".`);
    try {
      if ((flow.kind ?? "flow") === "flow" && !flow.diagramId) await this.drawDiagram(flow);
      for (
        let page = nextPage(flow);
        page && flow.status === "building" && !this.stopRequested;
        page = nextPage(flow)
      ) {
        await this.buildPage(flow, page, sessionId, model);
      }
      // The other screens, reviewed together once they are all built: one reviewer turn and one fix round
      // per group of screens instead of a pair per screen (each re-reads the whole conversation). A
      // reviewer looks at MAX_REVIEW_TARGETS screens at most, so larger flows are reviewed in groups:
      // one run with them all would review only the last ones and report the others as missing.
      const ids = flow.pages.flatMap((p) => (p.frameId && this.toReview.includes(p.frameId) ? [p.frameId] : []));
      for (let i = 0; i < ids.length && flow.status === "building" && !this.stopRequested; i += MAX_REVIEW_TARGETS) {
        const group = ids.slice(i, i + MAX_REVIEW_TARGETS);
        const names = flow.pages.filter((p) => p.frameId && group.includes(p.frameId)).map((p) => p.name);
        const review = await this.conn.reviews.run(sessionId, group, `${flow.name}: ${names.join(", ")}`, model, 1);
        if (review?.status === "stopped" || this.stopRequested) flow.status = "paused";
      }
      if (flow.status === "building") await this.finish(flow);
    } finally {
      this.running = false;
      this.stopRequested = false;
      await this.save(sessionId);
      this.send();
    }
  }

  /** One page: a model turn, then (with auto review) one review round before the next page. */
  private async buildPage(flow: Flow, page: Flow["pages"][number], sessionId: string, model: ModelRef | null) {
    page.status = "building";
    this.send();

    const index = flow.pages.indexOf(page) + 1;
    const kind = flow.kind ?? "flow";
    // A project with no design system: this turn may set it up (a new flow from the user's materials,
    // unless its plan proposed one, applied at its first render). There is no default to fall back
    // on, so a job's turn (directions, states) gets the setup tools too.
    const setup = await this.needsDesignSystem();
    const prompt =
      kind === "flow"
        ? pagePrompt(flow, page, setup)
        : jobPrompt(flow, page, page.sourceId ? await this.conn.nodeHtml(page.sourceId) : undefined);
    // States and responsive versions follow an existing design: the routine model is enough.
    const turnModel = kind === "states" || kind === "responsive" ? await this.conn.routine(model) : model;
    // The prompt tells this turn to draw one page and check it, so it may use only the tools for that
    // (planning, prototyping, handoff and references are refused). The thread is still sent the chat's
    // tool list, so the page turns read the conversation from the cache (sentTools).
    const end = await this.conn.modelTurn(
      sessionId,
      `${PAGE_LABELS[kind]} ${index}/${flow.pages.length} · ${page.name}`,
      prompt,
      this.conn.context,
      setup ? [...JOB_TOOLS.local, ...SETUP_LOCAL] : JOB_TOOLS.local,
      turnModel,
      false,
      { canvasTools: JOB_TOOLS.canvas },
    );
    this.conn.send(end);

    let stopped = this.stopRequested || STOPPED.includes(end.stopReason);
    // render_html (inside the turn) marks the page done; the type does not know the turn changed it.
    const built = () => (page.status as string) === "done";
    // The first screen built is reviewed (one fix round) before moving on, so later screens copy a reviewed
    // design language; the others are reviewed together at the end of the run.
    const frameId = page.frameId;
    const reviews = !stopped && built() && frameId && this.conn.autoReview() && flow.kind !== "states";
    if (reviews && this.reviewedFirst) this.toReview.push(frameId);
    else if (reviews) {
      this.reviewedFirst = true;
      const review = await this.conn.reviews.run(
        sessionId,
        [frameId],
        `${page.name}: ${page.purpose}`,
        model,
        1,
        flowPageContext(flow, page.id),
      );
      if (review?.status === "stopped" || this.stopRequested) stopped = true;
    }

    if (!built()) page.status = stopped ? "pending" : "failed";
    if (stopped) flow.status = "paused";
  }

  /** A Figma file whose project has neither a 9design system nor one of its own (which it would keep). */
  private async needsDesignSystem(): Promise<boolean> {
    if ((this.conn.context.editor ?? "figma") !== "figma") return false;
    const { projectId } = this.conn;
    return !(await loadDesignSystem(projectId)) && !(await loadFileDesignSystem(projectId));
  }

  /** The flow's user journey as a diagram, first in its section (before the screens). */
  private async drawDiagram(flow: Flow) {
    try {
      const ds = await loadDesignSystem(this.conn.projectId);
      const input = {
        title: `${flow.name} · user flow`,
        direction: "right" as const,
        nodes: flow.pages.map((p) => ({
          id: p.id,
          label: p.name,
          kind: "screen" as const,
          detail: p.purpose.slice(0, 100),
        })),
        edges: flow.pages.flatMap((p) => p.links.map((to) => ({ from: p.id, to }))),
      };
      const html = diagramHtml(input, !!ds);
      const width = Number(/width:(\d+)px/.exec(html)![1]);
      const converted = await htmlToDsl({ html, width, ...(ds ? { design: htmlDesign(ds.system) } : {}) });
      const rendered = (await this.conn.callTool(
        "render",
        { nodes: converted.nodes, section: flow.section, ...(flow.figmaPage ? { page: flow.figmaPage } : {}) },
        "agent",
      )) as RenderResult;
      flow.diagramId = rendered.rootId;
    } catch (err) {
      this.conn.notify(`Could not draw the flow diagram: ${errorText(err)}`);
    }
  }

  /** Every page was tried: report, and link a flow's pages as a prototype. */
  private async finish(flow: Flow) {
    const built = flow.pages.filter((p) => p.status === "done" && p.frameId);
    const failed = flow.pages.filter((p) => p.status === "failed");
    flow.status = failed.length ? "paused" : "done";

    if (flow.kind && flow.kind !== "flow") {
      const retry = failed.length ? ` ${failed.length} failed: press Continue to retry.` : "";
      const text = {
        responsive: `Built ${built.length} responsive version(s), next to their originals.${retry}`,
        states: `Built ${built.length} state(s) below the screen.${retry}`,
        directions: `Built ${built.length} directions in the "${flow.section}" section. Tell me which one to develop (e.g. "go with ${built[0]?.name ?? "the first"}"), or what to mix.${retry}`,
      }[flow.kind];
      this.conn.notify(text);
      return;
    }

    let edges: string[] | undefined;
    if (built.length) {
      try {
        const linked = (await this.conn.callTool(
          "link_flow",
          {
            name: flow.name,
            pages: built.map((p) => ({
              id: p.id,
              frameId: p.frameId!,
              ...(p.presentation ? { presentation: p.presentation } : {}),
            })),
            startFrameId: built[0]!.frameId!,
            platform: flowPlatform(flow),
          },
          "agent",
        )) as { links: number; edges?: string[] };
        flow.linked = linked.links;
        edges = linked.edges;
      } catch (err) {
        this.conn.send({ type: "error", message: `Could not link the prototype: ${errorText(err)}` });
      }
    }

    this.conn.notify(
      `Built ${built.length}/${flow.pages.length} pages of "${flow.name}" in the "${flow.section}" section${flow.linked ? `, ${flow.linked} prototype links (press Present to click through)` : ""}.${failed.length ? ` ${failed.length} page(s) failed: press Continue to retry.` : ""}`,
    );
    // The planned journeys, end to end: a page missing or a step without a link breaks one.
    const problems = journeyProblems(flow, edges);
    if (problems.length) this.conn.notify(`Journeys to check:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  }

  private async save(sessionId: string) {
    const session = await loadSession(this.conn.projectId, sessionId);
    if (!session) return;
    if (this.flow && this.sessionId === sessionId) session.flow = this.flow;
    await saveSession(session);
  }

  private send() {
    this.conn.send({ type: "flow", flow: this.flow });
  }
}
