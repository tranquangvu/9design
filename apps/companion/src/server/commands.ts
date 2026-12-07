import type { ModelRef, PromptContext } from "@9design/shared";

import { commentsPrompt, openThreads, parseFileKey, projectFileKey, saveFileKey } from "../comments";
import { resolveFigmaToken } from "../config";
import { loadDesignSystem } from "../design/system";
import { listExamples, saveExample } from "../examples";
import { responsiveJob, VIEWPORTS, type Viewport } from "../flow";
import { DEFAULT_LOCAL_TOOLS } from "../local-tools";
import { addMemory } from "../memory";
import { INIT_EMPTY_PROMPT, INIT_PROMPT } from "../prompt";
import { groupOf, syncPrompt } from "../responsive";
import { runSelfTest, selftestReport } from "../selftest";
import { createSession, listSessions, loadSession, saveSession, summary, type Session } from "../sessions";
import { loadSkills, skillBriefing } from "../skills";
import {
  A11Y_PROMPT,
  AUDIT_PROMPT,
  BRAND_PROMPT,
  COMMANDS_HELP,
  COMPARE_PROMPT,
  EXPLORE_PROMPT,
  HANDOFF_PROMPT,
  ORGANIZE_PROMPT,
  STATES_PROMPT,
} from "./command-prompts";
import type { Connection } from "./connection";
import { quickTextSync } from "./edit-tracking";
import { pickSecondOpinion } from "./second-opinion";
import { usabilityTest, type Screen } from "./usability-test";
import { endWith, errorText, type TurnEnd } from "./util";

/** How many chat items /compact carries into the new session. */
const COMPACT_KEEP = 40;

/** A slash command as the user typed it. */
interface Command {
  sessionId: string | null;
  /** The whole prompt, trimmed: what the chat shows. */
  text: string;
  /** What follows the command name, trimmed. */
  arg: string;
  context: PromptContext;
  model: ModelRef | null;
}

type Handler = (conn: Connection, c: Command) => Promise<TurnEnd>;

/** Run a slash command (`text` starts with "/"). Unknown names may be skills: /<skill name>. */
export async function runCommand(
  conn: Connection,
  sessionId: string | null,
  text: string,
  context: PromptContext,
  model: ModelRef | null,
): Promise<TurnEnd> {
  const name = text.split(/\s+/, 1)[0]!.toLowerCase();
  const c: Command = { sessionId, text, arg: text.slice(name.length).trim(), context, model };
  const handler = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  return handler ? handler(conn, c) : skillCommand(conn, name, c);
}

/** Whether the Figma file has nothing on any page (a lookup that fails counts as not empty). */
async function fileIsEmpty(conn: Connection): Promise<boolean> {
  const overview = (await conn.callTool("get_page_overview", {}, "agent").catch(() => null)) as {
    pages?: { topLevelCount?: number }[];
  } | null;
  const pages = overview?.pages;
  return Array.isArray(pages) && pages.length > 0 && pages.every((p) => p.topLevelCount === 0);
}

/** Show an error in the chat and end the command. */
function fail(conn: Connection, message: string): TurnEnd {
  conn.send({ type: "error", message });
  return endWith("error");
}

/** A model turn with the default local tools. */
const turn = (conn: Connection, c: Command, modelText: string, withSelection: boolean, model = c.model) =>
  conn.modelTurn(c.sessionId, c.text, modelText, c.context, DEFAULT_LOCAL_TOOLS, model, withSelection);

const COMMANDS: Record<string, Handler> = {
  "/init": async (conn, c) =>
    conn.modelTurn(
      c.sessionId,
      c.text,
      // An empty file has nothing to learn from: the model asks about the product instead.
      (await fileIsEmpty(conn))
        ? INIT_EMPTY_PROMPT(c.arg)
        : `${INIT_PROMPT}${c.arg ? `\nThe user adds: ${c.arg}` : ""}`,
      c.context,
      DEFAULT_LOCAL_TOOLS,
      c.model,
    ),

  "/compact": (conn, c) => compact(conn, c.sessionId),

  "/responsive": (conn, c) => (/^sync\b/i.test(c.arg) ? responsiveSync(conn, c) : responsive(conn, c)),

  "/states": async (conn, c) => {
    const target = c.context.selection[0];
    if (!target) return fail(conn, "Select the screen to make states for.");
    return turn(conn, c, `${STATES_PROMPT(target.id, target.name)}${c.arg ? `\nThe user adds: ${c.arg}` : ""}`, true);
  },

  "/explore": async (conn, c) => {
    const { selection } = c.context;
    const what =
      c.arg ||
      (selection.length ? `the selected design (${selection.map((n) => `"${n.name}" id ${n.id}`).join(", ")})` : "");
    if (!what) return fail(conn, "Usage: /explore <what to design>, or select a design to explore alternatives for.");
    return turn(conn, c, EXPLORE_PROMPT(what), true);
  },

  "/a11y": async (conn, c) => {
    const first = c.context.selection[0];
    const scope = first
      ? `the frame "${first.name}" (id ${first.id})`
      : "the last design, or every frame on the current page";
    return turn(conn, c, A11Y_PROMPT(scope, first?.id), false);
  },

  "/audit": async (conn, c) => {
    const first = c.context.selection[0];
    const scope = first ? `the frame "${first.name}" (id ${first.id})` : "every frame on the current page";
    return turn(conn, c, AUDIT_PROMPT(scope, first?.id), false);
  },

  "/selftest": async (conn, c) => {
    if ((c.context.editor ?? "figma") !== "figma") return fail(conn, "Run /selftest in a Figma Design file.");
    conn.notify("Self-test: exercising every canvas tool on a scratch page…");
    const ds = await loadDesignSystem(conn.projectId);
    const results = await runSelfTest(
      (name, input) => conn.callTool(name, input, "agent"),
      conn.toolContext("agent"),
      c.context.pageName,
      !!ds?.appliedAt,
    );
    conn.notify(selftestReport(results));
    return endWith("command");
  },

  "/usability-test": async (conn, c) => {
    const ids = c.context.selection.length ? c.context.selection.map((n) => n.id) : conn.flows.frameIds();
    if (!ids.length)
      return fail(
        conn,
        "Select the prototype's screens (first screen first), or build a flow first. Usage: /usability-test [task]",
      );

    const info = (await conn.callTool("node_info", { ids: ids.slice(0, 40) }, "agent")) as { nodes: Screen[] };
    const flow = conn.flows.current;
    const task =
      c.arg ||
      `Use this product for what it is for, starting on "${info.nodes[0]?.name ?? "the first screen"}", and reach the goal of this flow${flow ? ` (${flow.summary || flow.name})` : ""}.`;
    await usabilityTest(conn, c.sessionId, info.nodes, task, c.model);
    return endWith("command");
  },

  "/comments": comments,

  "/kit": async (conn, c) => {
    if (c.arg.toLowerCase() === "pull") await conn.kit.pull();
    else conn.notify(await conn.kit.push(true));
    return endWith("command");
  },

  "/snapshot": async (conn, c) => {
    const title = c.arg || `Snapshot ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
    try {
      await conn.callTool("save_version", { title }, "agent");
      conn.notify(`Saved "${title}" in the file's version history.`);
    } catch (err) {
      conn.send({ type: "error", message: `Could not save a version: ${errorText(err)}` });
    }
    return endWith("command");
  },

  "/organize": (conn, c) => turn(conn, c, ORGANIZE_PROMPT(c.arg), false),

  "/translate": async (conn, c) => {
    if (!c.arg || !c.context.selection.length)
      return fail(conn, "Select the frames to translate. Usage: /translate <language>");
    const skill = (await loadSkills(conn.projectId, { includeDisabled: true })).find((s) => s.name === "ux-writing");
    const frames = c.context.selection.map((n) => `"${n.name}" (id ${n.id})`).join(", ");
    const text = `Translate ${frames} into ${c.arg}: for each, duplicate it next to the original, translate every text with get_texts and one update call, then check the layout with check_design and a screenshot and fix what breaks. Follow the localization part of the ux-writing skill.${skill ? `\n\n<skill name="ux-writing">\n${await skillBriefing(skill)}\n</skill>` : ""}`;
    return turn(conn, c, text, false, await conn.routine(c.model));
  },

  "/brand": async (conn, c) => {
    if (!/^https?:\/\//.test(c.arg)) return fail(conn, "Usage: /brand https://your-site.com");
    return turn(conn, c, BRAND_PROMPT(c.arg), false);
  },

  "/handoff": async (conn, c) => {
    const flow = conn.flows.current;
    const targets = c.context.selection.length
      ? c.context.selection.map((n) => `"${n.name}" (id ${n.id})`).join(", ")
      : flow?.pages.some((p) => p.frameId)
        ? flow.pages.flatMap((p) => (p.frameId ? [`"${p.name}" (id ${p.frameId})`] : [])).join(", ")
        : "";
    if (!targets) return fail(conn, "Select the screens to hand off (or build a flow first).");
    return turn(conn, c, HANDOFF_PROMPT(targets, c.arg), false);
  },

  "/dark": dark,

  "/review": async (conn, c) => {
    const ids = c.context.selection.map((n) => n.id).slice(0, 3);
    const targets = ids.length ? ids : conn.renderedRoots.slice(-1);
    if (!targets.length) return fail(conn, "Select the frame to review, or design something first.");
    // The review starts once the command has returned (Connection.handle).
    conn.pendingReview = targets;
    return endWith("command");
  },

  "/second-opinion": async (conn, c) => {
    const ids = c.context.selection.map((n) => n.id).slice(0, 3);
    const targets = ids.length ? ids : conn.renderedRoots.slice(-1);
    if (!targets.length) return fail(conn, "Select the frame for a second opinion, or design something first.");
    const current = c.model ?? conn.catalog.defaultModel(await conn.catalog.list());
    const reviewer = pickSecondOpinion(await conn.catalog.list(), current, c.arg);
    if (!reviewer)
      return fail(
        conn,
        c.arg
          ? `No model "${c.arg}" is set up. Add its key (or sign in to its CLI) under Models.`
          : "A second opinion needs another model: add a key for another provider (or sign in to Codex / Claude Code) under Models.",
      );
    // The review starts once the command has returned (Connection.handle), with this reviewer and no fixes.
    conn.pendingReview = targets;
    conn.pendingSecondOpinion = reviewer;
    return endWith("command");
  },

  "/compare": async (conn, c) => {
    const ids = c.context.selection.map((n) => n.id).slice(0, 1);
    const target = ids[0] ?? conn.renderedRoots.at(-1);
    if (!target) return fail(conn, "Select the frame to compare, or design something first.");
    const words = c.arg.split(/\s+/).filter(Boolean);
    const link = words.find((w) => /^(https?:\/\/|www\.)/i.test(w));
    const attachments = conn.takeFreshAttachments();
    let url: string | undefined;
    if (link) {
      const parsed = safeUrl(link);
      // The reference browser only reaches public https sites; a local or staging build is compared from a screenshot.
      if (!parsed || parsed.protocol !== "https:" || isLocalHost(parsed.hostname))
        return fail(
          conn,
          "/compare opens public https pages only. For a local or private build, attach a screenshot of it and run /compare again.",
        );
      url = parsed.href;
    } else if (!attachments)
      return fail(conn, "Usage: /compare <https://your-product…> [match], or attach a screenshot of the product.");
    const info = (await conn.callTool("node_info", { ids: [target] }, "agent")) as { nodes: { width: number }[] };
    const width = Math.round(info.nodes[0]?.width ?? 1440);
    const match = words.some((w) => /^(match|sync|update)$/i.test(w));
    const extra = words.filter((w) => w !== link && !/^(match|sync|update)$/i.test(w)).join(" ");
    return conn.modelTurn(
      c.sessionId,
      c.text,
      COMPARE_PROMPT({ target: `(id ${target})`, ...(url ? { url } : {}), width, attachments, match, extra }),
      c.context,
      DEFAULT_LOCAL_TOOLS,
      c.model,
      false,
      // Comparing existing work: no research cap on browsing.
      { secondOpinion: true },
    );
  },

  "/remember": async (conn, c) => {
    if (!c.arg) return fail(conn, "Usage: /remember <something to keep in mind for this project>");
    await addMemory("project", conn.projectId, c.arg);
    conn.notify(`Remembered (project): ${c.arg}`);
    await conn.sendWorkspace();
    return endWith("command");
  },

  "/example": example,
};

/** /example [name]: keep the selected frame as an example of how this project should look. */
async function example(conn: Connection, c: Command): Promise<TurnEnd> {
  const target = c.context.selection[0];
  if (!target) {
    const saved = await listExamples(conn.projectId);
    return fail(
      conn,
      saved.length
        ? `Select a design, then run /example to keep it. Kept so far: ${saved.map((e) => e.name).join(", ")}.`
        : "Select the design to keep, then run /example [name].",
    );
  }
  // The frame as the HTML + Tailwind that would draw it again, without nodeHtml's Figma id comments.
  const read = (await conn.callTool("get_selection", { ids: [target.id] }, "agent").catch(() => null)) as {
    html?: { html: string }[];
  } | null;
  const html = read?.html?.[0]?.html;
  if (!html) return fail(conn, `Could not read "${target.name}" as HTML.`);
  try {
    const saved = await saveExample(conn.projectId, {
      name: c.arg || target.name,
      title: target.name,
      html,
    });
    conn.notify(`Kept "${saved.title}" as the example "${saved.name}". Later designs will follow it.`);
    await conn.sendWorkspace();
  } catch (err) {
    return fail(conn, errorText(err));
  }
  return endWith("command");
}

/** /<skill name> runs the prompt with that skill's guide in hand. */
async function skillCommand(conn: Connection, name: string, c: Command): Promise<TurnEnd> {
  const skill = (await loadSkills(conn.projectId, { includeDisabled: true })).find((s) => `/${s.name}` === name);
  if (!skill) return fail(conn, `Unknown command ${name}. Available: ${COMMANDS_HELP}, or /<skill name>.`);

  const request = c.arg || "Apply this skill to the current selection, or to a new design if nothing is selected.";
  const modelText = `The user invoked the "${skill.name}" skill for this request. Follow it.\n\n<skill name="${skill.name}">\n${await skillBriefing(skill)}\n</skill>\n\n${request}`;
  return turn(conn, c, modelText, true);
}

/** /responsive sync: carry hand edits of one version over to the others. */
async function responsiveSync(conn: Connection, c: Command): Promise<TurnEnd> {
  const id = c.context.selection[0]?.id;
  const group = await groupOf(conn.projectId, id);
  if (!id || !group)
    return fail(
      conn,
      "Select a version of a responsive design (drawn with breakpoints) that you edited by hand, then run /responsive sync.",
    );

  // Copy edits only: carry them over directly, without redrawing every width.
  const call = (name: Parameters<Connection["callTool"]>[0], input: unknown) => conn.callTool(name, input, "agent");
  const quick = await quickTextSync(call, conn.projectId, c.sessionId, group, id);
  if (quick) {
    conn.send({ type: "text_delta", text: quick });
    return endWith("command");
  }
  return turn(conn, c, syncPrompt(group, id, await conn.nodeHtml(id)), false);
}

/** /responsive [mobile] [tablet] [desktop]: versions of the selection (or the flow) at other widths. */
async function responsive(conn: Connection, c: Command): Promise<TurnEnd> {
  const viewports = c.arg
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((v): v is Viewport => v in VIEWPORTS);
  const ids = c.context.selection.map((n) => n.id);
  const flow = conn.flows.current;
  const fromFlow = !ids.length && flow && (flow.kind ?? "flow") === "flow" ? conn.flows.frameIds() : [];
  const targets = ids.length ? ids : fromFlow;
  if (!targets.length)
    return fail(
      conn,
      "Select the frames to adapt (or build a flow first). Usage: /responsive [mobile] [tablet] [desktop]",
    );

  const info = (await conn.callTool("node_info", { ids: targets.slice(0, 20) }, "agent")) as { nodes: Screen[] };
  const job = responsiveJob(info.nodes, viewports.length ? viewports : (Object.keys(VIEWPORTS) as Viewport[]));
  if (!job.pages.length) return fail(conn, "Those frames already have these widths.");

  await conn.flows.startJob(c.sessionId, c.text, job);
  return endWith("command");
}

/** /comments [file link]: work through the file's open comment threads. */
async function comments(conn: Connection, c: Command): Promise<TurnEnd> {
  const fromArg = c.arg ? parseFileKey(c.arg) : null;
  if (c.arg && !fromArg)
    return fail(conn, "Usage: /comments [link to this Figma file] (the link is needed once per project).");
  if (fromArg) await saveFileKey(conn.projectId, fromArg);

  const fileKey = fromArg ?? (await projectFileKey(conn.projectId));
  const token = await resolveFigmaToken(conn.config);
  if (!token)
    return fail(
      conn,
      "Add a Figma personal access token (Models → Figma comments) with the file_comments scope first.",
    );
  if (!fileKey) return fail(conn, "Paste this file's link once: /comments https://www.figma.com/design/…");

  let threads;
  try {
    threads = await openThreads(token, fileKey);
  } catch (err) {
    return fail(conn, errorText(err));
  }
  if (!threads.length) {
    conn.notify("No open comments on this file.");
    return endWith("command");
  }

  conn.commentsFileKey = fileKey;
  try {
    return await conn.modelTurn(
      c.sessionId,
      `/comments (${threads.length} open)`,
      commentsPrompt(threads),
      c.context,
      [...DEFAULT_LOCAL_TOOLS, "reply_comment"],
      c.model,
      false,
    );
  } finally {
    conn.commentsFileKey = null;
  }
}

/** What `applyMode` (apps/plugin/src/main/design.ts) warns when no collection has the named mode. */
const NO_MODE = /^No variable collection has a/;

/** /dark: copies of the selected frames in the Dark mode, checked for contrast. */
async function dark(conn: Connection, c: Command): Promise<TurnEnd> {
  const ids = c.context.selection.map((n) => n.id).slice(0, 10);
  if (!ids.length) return fail(conn, "Select the frames to check in dark mode.");

  const copies: string[] = [];
  // One by one: each copy is placed beside its original, after the previous copy.
  for (const id of ids) {
    const info = (await conn.callTool("node_info", { ids: [id] }, "agent")) as { nodes: { name: string }[] };
    const copy = (await conn.callTool(
      "duplicate",
      { nodeId: id, name: `${info.nodes[0]?.name ?? "Frame"} · Dark`, mode: "Dark", side: "right" },
      "agent",
    )) as { id: string; warnings: string[] };
    // Several Figma plans allow one mode per collection, so a file can have no Dark mode at all. The
    // copy then looks exactly like the original and measures the same: it would be a junk frame and
    // a "no contrast problems" that means nothing.
    if (copy.warnings.some((w) => NO_MODE.test(w))) {
      await conn.callTool("update", { delete: [copy.id, ...copies] }, "agent");
      return fail(
        conn,
        'This file has no "Dark" mode: its theme holds one set of colors, so there is nothing to check in dark. Add a Dark mode to the Theme collection in Figma (it needs a plan that allows several modes), then apply the design system again.',
      );
    }
    copies.push(copy.id);
    if (copy.warnings.length) conn.notify(copy.warnings.join(" "));
  }

  const checks = await Promise.all(
    copies.map(
      (id) => conn.callTool("check_design", { nodeId: id }, "agent") as Promise<{ findings: { rule: string }[] }>,
    ),
  );
  const contrast = checks.flatMap((ch) => ch.findings.filter((f) => f.rule === "low-contrast")).length;
  conn.notify(
    `Made ${copies.length} dark copy(ies). ${contrast ? `${contrast} contrast problem(s) found: ask me to fix them, or run /review on the copies.` : "No contrast problems measured."}`,
  );
  conn.renderedRoots = copies;
  return endWith("command");
}

/**
 * /compact: start a new session that carries the conversation text over
 * (user and assistant messages, no tool payloads or screenshots). Works the
 * same for every model, without a model call; the first prompt in the new
 * session gets it as a recap.
 */
async function compact(conn: Connection, sessionId: string | null): Promise<TurnEnd> {
  const old = sessionId ? await loadSession(conn.projectId, sessionId) : null;
  const carried = (old?.log ?? []).filter((i) => i.role !== "tool").slice(-COMPACT_KEEP);
  if (!old || carried.length < 2) return fail(conn, "Nothing to compact yet.");

  const next: Session = createSession(conn.projectId, `${old.title} (continued)`);
  next.log = carried;
  if (old.lastModel) next.lastModel = old.lastModel;
  await saveSession(next);

  conn.send({ type: "session", session: summary(next) });
  conn.send({ type: "history", sessionId: next.id, items: next.log });
  conn.send({ type: "sessions", items: await listSessions(conn.projectId) });
  conn.notify("Started a fresh session with the conversation carried over (tool data dropped).");
  return endWith("command");
}

function safeUrl(text: string): URL | null {
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

const isLocalHost = (host: string) =>
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|0\.0\.0\.0)/.test(host) ||
  host.endsWith(".local") ||
  host.endsWith(".localhost");
