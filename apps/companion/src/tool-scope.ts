import type { ToolName } from "@9design/shared";

import { DEFAULT_LOCAL_TOOLS, type LocalToolName } from "./local-tools";

/**
 * Which tools a turn is given.
 *
 * Every tool's description and JSON schema is sent again on every step of every turn. The full set
 * is about 20k tokens — more than the base prompt and the design system together — so it is the
 * largest fixed cost of a turn, and a flow pays it once per page of the app it builds.
 *
 * A turn whose prompt 9design writes (a flow page, /states, /responsive, /explore, /dark) has a
 * scope we decided: it is told to call render_html once and check the result, so it may use the
 * tools for that and nothing else. On a kept thread that scope is enforced, not sent: the provider's
 * cache prefix starts with the tool list, so a different list would re-write the whole conversation
 * (a miss on 100k tokens costs far more than ~1k of cached schema a step). Only a fresh thread
 * (the reviewer, the tester) is sent its own small list (`sentTools`). A free-form chat turn keeps everything the editor can run: what
 * the user asks for next is not ours to predict, and a missing tool there costs more than it saves.
 */

/** Drawing one screen and checking it: what a flow page and every job page turn is asked to do. */
const DRAW_CANVAS: ToolName[] = [
  "render",
  "update",
  "get_selection",
  "get_design_context",
  "screenshot",
  "check_design",
  "find_layers",
  "duplicate",
  "get_texts",
];

const DRAW_LOCAL: LocalToolName[] = [
  "render_html",
  "load_skill",
  "read_skill_file",
  "view_attachment",
  "read_attachment",
  "read_data",
  "make_chart",
];

/**
 * Setting the project up before its first design: a flow planned in a project with no design system
 * is drawn by page turns, so the first of them must be able to set it up from the user's materials
 * (the plan defers it until approval). Without these, the first render applies the neutral default.
 */
export const SETUP_LOCAL: LocalToolName[] = ["set_design_system", "import_tokens", "write_project_brief"];

/** Tools for a turn 9design wrote the prompt for: one page of a flow, or of a job (/states, /dark, …). */
export const JOB_TOOLS: { canvas: ToolName[]; local: LocalToolName[] } = {
  canvas: DRAW_CANVAS,
  local: DRAW_LOCAL,
};

/** Canvas tools that only work in one editor, so sending them anywhere else only wastes the schema. */
const EDITOR_ONLY: Partial<Record<ToolName, "figma" | "figjam" | "slides">> = {
  // figjam.ts refuses outside FigJam ("This tool works in FigJam files only.").
  sticky_notes: "figjam",
};

/**
 * Canvas tools for a free-form prompt: everything except what this editor cannot run. Undefined
 * (every tool) when nothing is dropped, so the tool list and its cached prefix stay as they were.
 */
export function chatCanvasTools(editor: "figma" | "figjam" | "slides" | undefined): ToolName[] | undefined {
  const here = editor ?? "figma";
  const dropped = (Object.keys(EDITOR_ONLY) as ToolName[]).filter((name) => EDITOR_ONLY[name] !== here);
  if (!dropped.length) return undefined;
  return (Object.keys(CANVAS_TOOL_ORDER) as ToolName[]).filter((name) => !dropped.includes(name));
}

/**
 * Every canvas tool. Written out rather than read from TOOL_INPUTS so that adding a tool is a
 * deliberate choice here too: the type refuses a new name until it is listed. toolSpecs keeps its
 * own order, so this is a set, not a sequence.
 */
const CANVAS_TOOL_ORDER: Record<ToolName, true> = {
  render: true,
  update: true,
  get_selection: true,
  screenshot: true,
  get_design_context: true,
  get_page_overview: true,
  prototype: true,
  motion: true,
  duplicate: true,
  find_layers: true,
  get_texts: true,
  annotate: true,
  organize: true,
  save_version: true,
  audit_design_system: true,
  componentize: true,
  sticky_notes: true,
  check_design: true,
};

/**
 * The tool list sent with a turn. A kept thread always gets the chat's list (plus any tool its
 * turn adds, like reply_comment), so every turn on it — chat, flow page, review fix — shares one
 * cached prefix; executeTool still refuses what the turn may not use. A fresh thread gets its own.
 */
export function sentTools(
  scope: { localTools: LocalToolName[]; canvasTools?: ToolName[] },
  keptThread: boolean,
  editor: "figma" | "figjam" | "slides" | undefined,
): { localTools: LocalToolName[]; canvasTools?: ToolName[] } {
  if (!keptThread) return scope;
  const extra = scope.localTools.filter((name) => !DEFAULT_LOCAL_TOOLS.includes(name));
  const canvas = chatCanvasTools(editor);
  return { localTools: [...DEFAULT_LOCAL_TOOLS, ...extra], ...(canvas ? { canvasTools: canvas } : {}) };
}
