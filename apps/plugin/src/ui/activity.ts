/**
 * The chat's activity lines: what the agent is doing, in plain words, instead of raw tool names.
 * Internal tools (bookkeeping the companion does) are not shown at all.
 */

const HIDDEN = new Set([
  "inspect_node",
  "nodes_exist",
  "user_edits",
  "file_design_system",
  "survey_designs",
  "node_info",
  "kit_read",
  "kit_write",
  "use_page",
  "selftest_cleanup",
  "prototype_map",
  "swap_components",
]);

export const isHiddenTool = (name: string) => HIDDEN.has(name);

type Input = {
  allowed?: boolean;
  nodes?: { name?: string; type?: string }[];
  replaceId?: string;
  page?: string;
  section?: string;
  ids?: string[];
  nodeId?: string;
  changes?: { set?: Record<string, unknown> }[];
  delete?: unknown[];
  name?: string;
  interactions?: unknown[];
  tracks?: unknown[];
  styles?: unknown[];
  notes?: unknown[];
  pages?: unknown[];
  // Companion-side tools.
  title?: string;
  type?: string;
  format?: string;
  index?: number;
  path?: string;
  url?: string;
  action?: string;
  find?: string;
  skill?: string;
  scope?: string;
  file?: string;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const host = (url?: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/** A short sentence for a tool call; `input` is absent for calls replayed from history. */
export function activityLabel(name: string, input?: unknown): string {
  const i = (input ?? {}) as Input;
  switch (name) {
    case "render": {
      const root = i.nodes?.[0]?.name;
      return `Drawing${root ? ` "${root}"` : ""}`;
    }
    case "update": {
      const n = i.changes?.length ?? 0;
      const d = i.delete?.length ?? 0;
      return (
        [n && `Editing ${plural(n, "layer")}`, d && `removing ${d}`].filter(Boolean).join(", ") || "Editing layers"
      );
    }
    case "get_selection":
      return "Reading the selection";
    case "screenshot":
      return "Looking at the result";
    case "check_design":
      return "Checking spacing, contrast and text";
    case "get_texts":
      return "Reading the copy";
    case "find_layers":
      return "Finding the same layers on every screen";
    case "get_design_context":
      return "Reading the design system";
    case "get_page_overview":
      return "Looking over the page";
    case "duplicate":
      return "Making a copy";
    case "annotate":
      return i.notes?.length
        ? `Adding ${plural(i.notes.length, "note")} for developers`
        : "Adding notes for developers";
    case "prototype":
      return i.interactions?.length
        ? `Linking ${plural(i.interactions.length, "interaction")}`
        : "Linking the prototype";
    case "link_flow":
      return "Linking the flow";
    case "motion": {
      const n = (i.tracks?.length ?? 0) + (i.styles?.length ?? 0);
      return n ? `Adding ${plural(n, "animation")}` : "Adding animation";
    }
    case "organize":
      return "Organizing pages";
    case "save_version":
      return "Saving a version";
    case "audit_design_system":
      return "Auditing the design system";
    case "componentize":
      return "Turning repeats into components";
    case "apply_design_system":
      return "Applying the design system";
    case "wire_states":
      return "Wiring hover and press states";
    case "sticky_notes":
      return "Adding sticky notes";
    case "figjam_diagram":
      return "Drawing a diagram";
    case "submit_review":
      return "Submit review";
    case "submit_usability":
      return "Submit usability findings";
    case "render_html":
      return i.name ? `Laying out "${i.name}"` : "Laying out the design";
    case "plan_flow":
      return "Planning the flow";
    case "plan_design":
      return "Planning the design";
    case "plan_variants":
      return "Planning variations";
    case "export_code":
      return i.format === "html" ? "Exporting HTML" : i.format === "react" ? "Exporting React code" : "Exporting code";
    case "export_tokens":
      return "Exporting the design tokens";
    case "draw_diagram":
      return i.title ? `Drawing the "${i.title}" diagram` : "Drawing a diagram";
    case "make_chart":
      return i.type ? `Making a ${i.type.replace(/-/g, " ")} chart` : "Making a chart";
    case "reply_comment":
      return "Replying to a comment";
    case "view_attachment":
      return i.index ? `Looking at attachment ${i.index}` : "Looking at an attachment";
    case "read_attachment":
      return i.path ? `Reading ${i.path}` : "Reading an attached file";
    case "read_data":
      return i.path ? `Reading the data in ${i.path}` : "Reading the data";
    case "save_brand_asset":
      return i.delete
        ? `Removing the brand asset "${i.name ?? ""}"`
        : `Saving "${i.name ?? "the logo"}" as a brand asset`;
    case "brand_from_url":
      return host(i.url) ? `Reading the brand from ${host(i.url)}` : "Reading the brand from its website";
    case "browse_reference": {
      const site = host(i.url);
      switch (i.action) {
        case "search":
          return i.find ? `Searching references for "${i.find}"` : "Searching references";
        case "open":
          return site ? `Opening ${site}` : "Opening a reference";
        case "click":
          return "Clicking through a reference";
        case "scroll":
          return "Scrolling a reference";
        case "back":
          return "Going back a page";
        case "read":
          return "Reading a reference";
        case "watch":
          return "Watching a reference move";
        default:
          return "Browsing references";
      }
    }
    case "import_tokens":
      return i.file ? `Reading the design tokens in ${i.file}` : "Reading the design tokens";
    case "set_design_system":
      return "Setting up the design system";
    case "read_skill_file":
      return i.skill ? `Reading the ${i.skill} skill` : "Reading a skill file";
    case "remember":
      return i.scope === "user"
        ? "Remembering your preference"
        : i.scope === "project"
          ? "Remembering for this project"
          : "Remembering";
    case "save_example":
      return i.delete
        ? `Removing the example "${i.name ?? ""}"`
        : `Keeping "${i.title ?? i.name ?? "this design"}" as an example`;
    case "load_example":
      return i.name ? `Reading the ${i.name} example` : "Reading a kept example";
    case "write_project_brief":
      return "Writing the project brief";
    case "set_stock_photos":
      return i.allowed ? "Allowing stock photos again" : "Drawing the images: no stock photos";
    case "get_project_context":
      return "Reading the project";
    case "load_skill":
      return i.name ? `Using the ${i.name} skill` : "Using a skill";
    default:
      return name.replace(/_/g, " ");
  }
}

/**
 * The second, quieter half of a step line: what the call worked on ("12 layers · page Screens"),
 * from its input. Empty when there is nothing to add (or for calls replayed from history).
 */
export function activityDetail(name: string, input?: unknown): string {
  const i = (input ?? {}) as Input;
  const parts: (string | false | undefined)[] = [];
  switch (name) {
    case "render": {
      const n = i.nodes?.length ?? 0;
      const texts = i.nodes?.filter((x) => x.type === "text").length ?? 0;
      parts.push(
        n > 0 && plural(n, "layer"),
        texts > 0 && plural(texts, "text"),
        i.replaceId && "replacing the selection",
        i.section && `in ${i.section}`,
        i.page && `on ${i.page}`,
      );
      break;
    }
    case "update": {
      // Which properties change, by name: "fills, padding, text".
      const keys = new Set<string>();
      for (const c of i.changes ?? []) for (const k of Object.keys(c?.set ?? {})) keys.add(k);
      const list = [...keys];
      parts.push(list.length > 0 && list.slice(0, 4).join(", ") + (list.length > 4 ? ` +${list.length - 4}` : ""));
      break;
    }
    case "get_selection":
      parts.push(!!i.ids?.length && plural(i.ids.length, "layer"));
      break;
    case "duplicate":
    case "screenshot":
    case "check_design":
      parts.push(!i.nodeId && name !== "duplicate" && "latest design");
      break;
    case "organize":
      parts.push(!!i.pages?.length && plural(i.pages.length, "page"));
      break;
  }
  return parts.filter(Boolean).join(" · ");
}

/** Past-tense phrases for a finished run of steps, most telling first. */
const DONE: Record<string, [one: string, many: (n: number) => string]> = {
  render: ["drew a design", (n) => `drew ${n} designs`],
  update: ["made an edit", (n) => `made ${n} edits`],
  check_design: ["checked the design", (n) => `checked the design ${n}×`],
  screenshot: ["looked at the result", (n) => `looked at the result ${n}×`],
  duplicate: ["made a copy", (n) => `made ${n} copies`],
  annotate: ["added notes", () => "added notes"],
  prototype: ["linked the prototype", () => "linked the prototype"],
  link_flow: ["linked the flow", () => "linked the flow"],
  motion: ["added animation", () => "added animation"],
  componentize: ["made components", () => "made components"],
  apply_design_system: ["applied the design system", () => "applied the design system"],
  audit_design_system: ["audited the design system", () => "audited the design system"],
  organize: ["organized pages", () => "organized pages"],
  save_version: ["saved a version", () => "saved a version"],
  wire_states: ["wired states", () => "wired states"],
  sticky_notes: ["added sticky notes", () => "added sticky notes"],
  figjam_diagram: ["drew a diagram", (n) => `drew ${n} diagrams`],
};
const READS = new Set([
  "get_selection",
  "get_texts",
  "find_layers",
  "get_design_context",
  "get_page_overview",
  "load_skill",
]);

/** One line for a run of steps: "Drew 3 designs, checked the design 2×, read the file". */
export function summarizeRun(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(READS.has(n) ? "read" : n, (counts.get(READS.has(n) ? "read" : n) ?? 0) + 1);
  const order = [...Object.keys(DONE), "read"];
  const phrases = [...counts.keys()]
    .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map((k) => {
      const n = counts.get(k)!;
      if (k === "read") return "read the file";
      const d = DONE[k];
      return d ? (n === 1 ? d[0] : d[1](n)) : activityLabel(k).toLowerCase();
    });
  const text = phrases.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface ToolLine {
  label: string;
  detail?: string;
  /** The raw tool name, for a tooltip. */
  name: string;
  state: "running" | "ok" | "error";
  count: number;
}

/** Consecutive lines with the same label and outcome fold into one ("Looking at the result ×3"). */
export function foldRepeats(
  lines: { label: string; detail?: string; name: string; state: ToolLine["state"] }[],
): ToolLine[] {
  const out: ToolLine[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (
      last &&
      last.label === l.label &&
      (last.detail ?? "") === (l.detail ?? "") &&
      last.state === l.state &&
      l.state !== "running"
    )
      last.count++;
    else out.push({ ...l, count: 1 });
  }
  return out;
}

/** The four phases of a design turn: research → plan → execute → verify. */
export type Phase = "research" | "plan" | "build" | "verify";

export const PHASE_LABEL: Record<Phase, string> = {
  research: "Researching",
  plan: "Planning",
  build: "Building",
  verify: "Verifying",
};

const PHASES: Record<string, Phase> = {
  get_selection: "research",
  get_texts: "research",
  find_layers: "research",
  get_design_context: "research",
  get_page_overview: "research",
  get_project_context: "research",
  load_skill: "research",
  read_skill_file: "research",
  view_attachment: "research",
  read_attachment: "research",
  read_data: "research",
  save_brand_asset: "research",
  save_example: "research",
  load_example: "research",
  brand_from_url: "research",
  browse_reference: "research",
  plan_design: "plan",
  plan_flow: "plan",
  plan_variants: "plan",
  render_html: "build",
  render: "build",
  update: "build",
  duplicate: "build",
  prototype: "build",
  motion: "build",
  annotate: "build",
  organize: "build",
  componentize: "build",
  sticky_notes: "build",
  figjam_diagram: "build",
  draw_diagram: "build",
  make_chart: "build",
  set_design_system: "build",
  import_tokens: "build",
  apply_design_system: "build",
  wire_states: "build",
  link_flow: "build",
  screenshot: "verify",
  check_design: "verify",
  audit_design_system: "verify",
  submit_review: "verify",
};

/** The phase a tool call belongs to, or null for bookkeeping that says nothing about it (memory, internal reads). */
export const toolPhase = (name: string): Phase | null => PHASES[name] ?? null;

/** Research < plan < build/verify: once a turn draws, reading the canvas again is part of building, not research. */
const PHASE_RANK: Record<Phase, number> = { research: 0, plan: 1, build: 2, verify: 2 };

/** The turn's phase after a tool call: it only moves forward, except that build and verify alternate. */
export function nextPhase(current: Phase | null, name: string): Phase | null {
  const phase = toolPhase(name);
  if (!phase) return current;
  if (current && PHASE_RANK[phase] < PHASE_RANK[current]) return current;
  return phase;
}
