import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { PROTOCOL_VERSION, type ModelRef, type Review, type ServerMessage } from "@9design/shared";
import { WebSocket } from "ws";
import { HOME, type Config } from "./config";
import { buildDocument } from "./html";
import { fetchIcon } from "./assets";
import { browserPool, screenshotHtml } from "./html/browser";
import { dslToHtml } from "./html/from-dsl";
import { tailwindCss } from "./html/tailwind";
import { startServer } from "./server";

/**
 * `9design eval`: a fixed set of design prompts through the real companion
 * (system prompt, tools, review loop) with the chosen model, against an
 * in-memory canvas that renders the DSL back to HTML in Chrome for
 * screenshots. The product's reviewer scores each design; results, scores
 * and screenshots are written per run and compared with the previous run.
 */

export const EVAL_PROMPTS: { id: string; prompt: string }[] = [
  {
    id: "saas-landing",
    prompt:
      "Design a landing page for Ledgerly, an invoicing tool for freelancers: hero, social proof, features, pricing, FAQ, footer.",
  },
  {
    id: "pricing",
    prompt:
      "Design a pricing page with three plans (Free, Pro, Team), a monthly/yearly toggle and a feature comparison table.",
  },
  {
    id: "dashboard",
    prompt:
      "Design an analytics dashboard for an online store: sidebar, KPI cards, a revenue chart, top products table and recent orders.",
  },
  {
    id: "mobile-home",
    prompt:
      "Design the home screen of a habit tracker mobile app: today's habits with progress, a streak, and a bottom tab bar.",
  },
  {
    id: "sign-up",
    prompt:
      "Design a sign-up screen for a desktop web app with email/password, Google sign-in, terms checkbox and validation states.",
  },
  {
    id: "settings",
    prompt: "Design an account settings page: profile, notifications, security (2FA), billing and a danger zone.",
  },
  {
    id: "product-page",
    prompt:
      "Design an e-commerce product page for a ceramic coffee mug: gallery, price, variants, add to cart, reviews.",
  },
  {
    id: "blog-article",
    prompt:
      "Design a long-form blog article page about remote work: title, author, reading time, body with headings, pull quote and related posts.",
  },
  { id: "empty-inbox", prompt: "Design the empty state of an email inbox for a new user, with a clear next step." },
  {
    id: "mobile-checkout",
    prompt: "Design a mobile checkout screen: order summary, shipping address, payment method and a sticky pay button.",
  },
  {
    id: "restaurant",
    prompt:
      "Design a website home page for a neighborhood Vietnamese restaurant in Hanoi: menu highlights, story, reservations.",
  },
  {
    id: "responsive-landing",
    prompt:
      "Design a responsive landing page for a yoga studio that works on desktop, tablet and phone: hero, classes, teachers, schedule, sign-up.",
  },
  {
    id: "kanban",
    prompt:
      "Design a kanban board for a product team: columns, cards with assignees and labels, filters and a search bar.",
  },
];

interface DslNode {
  id: string;
  parent?: string | null;
  [k: string]: unknown;
}

/** The DSL the model drew, kept like Figma would: replace, update, delete, duplicate. */
class Canvas {
  nodes: DslNode[] = [];
  roots: string[] = [];
  private seq = 0;

  render(input: { nodes: DslNode[]; replaceId?: string }) {
    const prefix = `${++this.seq}:`;
    const created: Record<string, string> = {};
    for (const n of input.nodes) created[n.id] = prefix + n.id;
    const fresh = input.nodes.map((n) => ({
      ...n,
      id: created[n.id]!,
      parent: n.parent ? (created[n.parent] ?? null) : null,
    }));
    const rootId = fresh.find((n) => !n.parent)!.id;
    const old = input.replaceId ? this.nodes.find((n) => n.id === input.replaceId) : undefined;
    if (old) {
      fresh[0]!.parent = old.parent ?? null;
      const at = this.nodes.indexOf(old);
      const wasRoot = this.roots.indexOf(old.id);
      this.remove(old.id);
      this.nodes.splice(Math.min(at, this.nodes.length), 0, ...fresh);
      if (wasRoot >= 0) this.roots.splice(wasRoot, 0, rootId);
    } else {
      this.nodes.push(...fresh);
      this.roots.push(rootId);
    }
    return { rootId, created, warnings: [] };
  }

  subtree(id: string): DslNode[] {
    const out: DslNode[] = [];
    const walk = (pid: string) => {
      const n = this.nodes.find((x) => x.id === pid);
      if (!n) return;
      out.push(n);
      for (const c of this.nodes.filter((x) => x.parent === pid)) walk(c.id);
    };
    walk(id);
    return out;
  }

  remove(id: string) {
    const gone = new Set(this.subtree(id).map((n) => n.id));
    this.nodes = this.nodes.filter((n) => !gone.has(n.id));
    this.roots = this.roots.filter((r) => !gone.has(r));
  }

  /** The design to judge: the first frame drawn if it still exists, else the latest one. */
  main(): string | undefined {
    return this.roots.find((r) => this.nodes.some((n) => n.id === r));
  }

  update(input: { changes?: { id: string; set: Record<string, unknown> }[]; delete?: string[] }) {
    for (const c of input.changes ?? []) {
      const n = this.nodes.find((x) => x.id === c.id);
      if (n) Object.assign(n, c.set);
    }
    for (const id of input.delete ?? []) this.remove(id);
    return { updated: input.changes?.length ?? 0, warnings: [] };
  }

  duplicate(id: string) {
    const nodes = this.subtree(id);
    if (!nodes.length) throw new Error(`Node ${id} not found`);
    const r = this.render({ nodes: nodes.map((n, i) => ({ ...n, parent: i === 0 ? null : n.parent })) });
    return { id: r.rootId, warnings: [] };
  }

  size(id: string) {
    const n = this.nodes.find((x) => x.id === id);
    return {
      width: typeof n?.width === "number" ? n.width : 1440,
      height: typeof n?.height === "number" ? n.height : 900,
    };
  }
}

/** Icons are <iconify-icon> elements, which need a script to draw: put their SVGs in, as Figma would. */
async function inlineIcons(html: string): Promise<string> {
  const tags = [...html.matchAll(/<iconify-icon\b([^>]*)><\/iconify-icon>/g)];
  const svgs = await Promise.all(tags.map((t) => fetchIcon(/\bicon="([^"]+)"/.exec(t[1]!)?.[1] ?? "")));
  let i = 0;
  return html.replace(/<iconify-icon\b([^>]*)><\/iconify-icon>/g, (_, attrs: string) => {
    const asset = svgs[i++]!;
    const svg = asset.kind === "svg" ? asset.svg.replace(/<svg\b/, '<svg width="100%" height="100%"') : "";
    return `<span${attrs} style="display:inline-block">${svg}</span>`;
  });
}

async function screenshot(canvas: Canvas, id: string) {
  const nodes = canvas.subtree(id);
  if (!nodes.length) throw new Error(`Node ${id} not found`);
  const html = await inlineIcons(dslToHtml(nodes as never)[0]?.html ?? "");
  const css = await tailwindCss(html, []);
  const { width } = canvas.size(id);
  const shot = await screenshotHtml(buildDocument(html, css), Math.round(width));
  return { kind: "image", mediaType: "image/png", ...shot };
}

interface RunResult {
  id: string;
  prompt: string;
  score?: number;
  maxScore?: number;
  disposition?: string;
  rounds?: number;
  openIssues?: string[];
  turns: number;
  tools: number;
  tokens: number;
  costUsd: number;
  seconds: number;
  error?: string;
}

export async function runEval(
  config: Config,
  opts: { model: ModelRef | null; limit?: number; only?: string[]; out?: string },
) {
  const prompts = EVAL_PROMPTS.filter((p) => !opts.only?.length || opts.only.includes(p.id)).slice(
    0,
    opts.limit ?? EVAL_PROMPTS.length,
  );
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const root = opts.out ?? join(HOME, "evals");
  const dir = join(root, stamp);
  await mkdir(dir, { recursive: true });
  const server = startServer({ ...config, port: 0 });
  await new Promise<void>((r) => (server.listening ? r() : server.once("listening", () => r())));
  const port = (server.address() as AddressInfo).port;
  const results: RunResult[] = [];

  try {
    for (const p of prompts) {
      console.log(`▶ ${p.id}`);
      const result = await runOne(port, config.token, p, opts.model, dir).catch((err): RunResult => ({
        id: p.id,
        prompt: p.prompt,
        turns: 0,
        tools: 0,
        tokens: 0,
        costUsd: 0,
        seconds: 0,
        error: String(err),
      }));
      results.push(result);
      console.log(
        `  ${result.error ? `error: ${result.error}` : `${result.score ?? "–"}/${result.maxScore ?? "–"} ${result.disposition ?? ""} · ${result.turns} turns · ${result.seconds}s · $${result.costUsd.toFixed(2)}`}`,
      );
    }
  } finally {
    server.close();
    await browserPool.close();
  }

  const previous = await previousRun(root, stamp);
  const report = summary(results, previous, opts.model);
  await writeFile(join(dir, "results.json"), JSON.stringify({ model: opts.model, at: stamp, results }, null, 2));
  await writeFile(join(dir, "summary.md"), report);
  console.log(`\n${report}\nWritten to ${dir}`);
}

async function runOne(
  port: number,
  token: string,
  p: { id: string; prompt: string },
  model: ModelRef | null,
  dir: string,
): Promise<RunResult> {
  const canvas = new Canvas();
  const started = Date.now();
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "null" });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  let lastActivity = Date.now();
  let turnsEnded = 0;
  let tools = 0;
  let tokens = 0;
  let cost = 0;
  let review: Review | null = null;
  let flowBuilding = false;
  let sessionId: string | null = null;
  let autoReview = true;
  let error: string | undefined;
  const context = { fileName: "Eval", pageName: "Page 1", selection: [] };

  const onMessage = async (raw: WebSocket.RawData) => {
    lastActivity = Date.now();
    const m = JSON.parse(String(raw)) as ServerMessage;
    switch (m.type) {
      case "session":
        sessionId = m.session.id;
        break;
      case "workspace":
        autoReview = m.workspace.autoReview;
        break;
      case "turn_end":
        turnsEnded++;
        tokens += m.usage.inputTokens + m.usage.outputTokens + m.usage.cacheReadTokens + m.usage.cacheWriteTokens;
        cost += m.costUsd ?? 0;
        break;
      case "review":
        review = m.review;
        break;
      case "flow":
        flowBuilding = m.flow?.status === "building";
        break;
      case "error":
        error = m.message;
        break;
      case "tool_call": {
        tools++;
        let result: unknown;
        try {
          // The simulated canvas reads tool inputs loosely, like the plugin before validation.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each case picks the fields it needs
          const input = m.input as Record<string, any>;
          switch (m.name) {
            case "render":
              result = canvas.render(input as never);
              break;
            case "update":
              result = canvas.update(input as never);
              break;
            case "get_selection":
              result = {
                nodes: (input.ids ?? canvas.roots.slice(-1)).flatMap((id: string) => canvas.subtree(id)),
                truncated: false,
              };
              break;
            case "screenshot":
              result = await screenshot(canvas, input.nodeId ?? canvas.roots[canvas.roots.length - 1]!);
              break;
            case "node_info":
              result = {
                nodes: (input.ids as string[])
                  .filter((id) => canvas.nodes.some((n) => n.id === id))
                  .map((id) => ({
                    id,
                    name: String(canvas.nodes.find((n) => n.id === id)?.name ?? "Frame"),
                    type: "FRAME",
                    ...canvas.size(id),
                    top: canvas.roots.includes(id) ? id : undefined,
                  })),
              };
              break;
            case "nodes_exist":
              result = { existing: (input.ids as string[]).filter((id) => canvas.nodes.some((n) => n.id === id)) };
              break;
            case "duplicate":
              result = canvas.duplicate(input.nodeId);
              break;
            case "check_design":
              result = {
                root: { id: input.nodeId },
                sections: [],
                findings: [],
                counts: { P0: 0, P1: 0, P2: 0, P3: 0 },
                checkedNodes: 0,
                note: "check_design needs Figma and is not available in evals: judge from screenshots.",
              };
              break;
            case "get_texts":
              result = { count: 0, texts: [] };
              break;
            default:
              result = { ok: true, note: "not simulated in evals" };
          }
          send({ type: "tool_result", callId: m.callId, ok: true, result });
        } catch (err) {
          send({
            type: "tool_result",
            callId: m.callId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        break;
      }
    }
  };
  ws.on("message", (raw) => void onMessage(raw));

  send({ type: "hello", token, projectId: "eval", protocol: PROTOCOL_VERSION });
  send({ type: "get_workspace" });
  const idle = async (minTurns: number) => {
    const deadline = Date.now() + 20 * 60_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      const r = review as Review | null;
      const reviewing = r?.status === "reviewing" || r?.status === "fixing";
      if (turnsEnded >= minTurns && !reviewing && !flowBuilding && Date.now() - lastActivity > 4000) return;
    }
    throw new Error("timed out");
  };
  send({ type: "prompt", sessionId: null, text: p.prompt, model, context });
  await idle(1);
  // Without automatic review, score the design with /review (which also fixes, like the product would after a request).
  if (!review && !autoReview && canvas.main()) {
    const before = turnsEnded;
    send({
      type: "prompt",
      sessionId,
      text: "/review",
      model,
      context: { ...context, selection: [{ id: canvas.main()!, name: "Design", type: "FRAME" }] },
    });
    await idle(before + 1);
  }
  ws.close();

  const main = canvas.main();
  if (main) {
    try {
      const shot = await screenshot(canvas, main);
      await writeFile(join(dir, `${p.id}.png`), Buffer.from(shot.base64, "base64"));
    } catch (err) {
      error ??= `screenshot: ${err instanceof Error ? err.message : err}`;
    }
  } else error ??= "nothing was drawn";

  const r = review as Review | null;
  const last = r?.history[r.history.length - 1];
  return {
    id: p.id,
    prompt: p.prompt,
    ...(last ? { score: last.score, maxScore: last.maxScore, rounds: r!.history.length } : {}),
    ...(r?.disposition ? { disposition: r.disposition } : {}),
    ...(r
      ? { openIssues: r.issues.filter((i) => i.status !== "resolved").map((i) => `${i.severity} ${i.problem}`) }
      : {}),
    turns: turnsEnded,
    tools,
    tokens,
    costUsd: Math.round(cost * 100) / 100,
    seconds: Math.round((Date.now() - started) / 1000),
    ...(error ? { error } : {}),
  };
}

async function previousRun(root: string, current: string): Promise<RunResult[] | null> {
  const runs = (await readdir(root).catch(() => [] as string[])).filter((d) => d < current).sort();
  for (const d of runs.reverse()) {
    try {
      return (JSON.parse(await readFile(join(root, d, "results.json"), "utf8")) as { results: RunResult[] }).results;
    } catch {
      // incomplete run
    }
  }
  return null;
}

const pct = (r: RunResult) => (r.score !== undefined && r.maxScore ? (r.score / r.maxScore) * 100 : undefined);

export function summary(results: RunResult[], previous: RunResult[] | null, model: ModelRef | null): string {
  const scored = results.map(pct).filter((x): x is number => x !== undefined);
  const avg = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : undefined;
  const prevScored = (previous ?? []).map(pct).filter((x): x is number => x !== undefined);
  const prevAvg = prevScored.length ? prevScored.reduce((a, b) => a + b, 0) / prevScored.length : undefined;
  const rows = results.map((r) => {
    const before = previous?.find((x) => x.id === r.id);
    const now = pct(r),
      then = before ? pct(before) : undefined;
    const delta =
      now !== undefined && then !== undefined ? ` (${now - then >= 0 ? "+" : ""}${Math.round(now - then)})` : "";
    return `| ${r.id} | ${now !== undefined ? `${Math.round(now)}%${delta}` : r.error ? `error: ${r.error.slice(0, 60)}` : "–"} | ${r.disposition ?? "–"} | ${r.openIssues?.filter((i) => !i.startsWith("P3")).length ?? "–"} | ${r.turns} | ${r.seconds}s | $${r.costUsd.toFixed(2)} |`;
  });
  return `# 9design eval${model ? ` · ${model.provider}/${model.model}` : ""}

Average score: ${avg !== undefined ? `${Math.round(avg)}%` : "–"}${avg !== undefined && prevAvg !== undefined ? ` (previous run ${Math.round(prevAvg)}%, ${avg - prevAvg >= 0 ? "+" : ""}${Math.round(avg - prevAvg)})` : ""} · total cost $${results.reduce((a, r) => a + r.costUsd, 0).toFixed(2)}

| Prompt | Score | Disposition | Open P0-P2 | Turns | Time | Cost |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join("\n")}
`;
}
