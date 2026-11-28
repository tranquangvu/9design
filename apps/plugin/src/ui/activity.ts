/**
 * The chat's activity lines: what the agent is doing, in plain words, instead of raw tool names.
 * Internal tools (bookkeeping the companion does) are not shown at all.
 */

const HIDDEN = new Set(["inspect_node", "nodes_exist", "node_info", "kit_read", "kit_write", "use_page", "selftest_cleanup", "prototype_map", "swap_components"]);

export const isHiddenTool = (name: string) => HIDDEN.has(name);

type Input = {
  nodes?: { name?: string }[];
  changes?: unknown[];
  delete?: unknown[];
  name?: string;
  interactions?: unknown[];
  tracks?: unknown[];
  styles?: unknown[];
  notes?: unknown[];
  pages?: unknown[];
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A short sentence for a tool call; `input` is absent for calls replayed from history. */
export function activityLabel(name: string, input?: unknown): string {
  const i = (input ?? {}) as Input;
  switch (name) {
    case "render": {
      const root = i.nodes?.[0]?.name;
      const count = i.nodes?.length;
      return `Drawing${root ? ` "${root}"` : ""}${count ? ` (${plural(count, "layer")})` : ""}`;
    }
    case "update": {
      const n = i.changes?.length ?? 0;
      const d = i.delete?.length ?? 0;
      return [n && `Editing ${plural(n, "layer")}`, d && `removing ${d}`].filter(Boolean).join(", ") || "Editing layers";
    }
    case "get_selection":
      return "Reading the selection";
    case "screenshot":
      return "Looking at the result";
    case "check_design":
      return "Checking spacing, contrast and text";
    case "get_texts":
      return "Reading the copy";
    case "get_design_context":
      return "Reading the design system";
    case "get_page_overview":
      return "Looking over the page";
    case "duplicate":
      return "Making a copy";
    case "annotate":
      return i.notes?.length ? `Adding ${plural(i.notes.length, "note")} for developers` : "Adding notes for developers";
    case "prototype":
      return i.interactions?.length ? `Linking ${plural(i.interactions.length, "interaction")}` : "Linking the prototype";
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
    case "load_skill":
      return i.name ? `Using the ${i.name} skill` : "Using a skill";
    default:
      return name.replace(/_/g, " ");
  }
}

export interface ToolLine {
  label: string;
  /** The raw tool name, for a tooltip. */
  name: string;
  state: "running" | "ok" | "error";
  count: number;
}

/** Consecutive lines with the same label and outcome fold into one ("Looking at the result ×3"). */
export function foldRepeats(lines: { label: string; name: string; state: ToolLine["state"] }[]): ToolLine[] {
  const out: ToolLine[] = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.label === l.label && last.state === l.state && l.state !== "running") last.count++;
    else out.push({ ...l, count: 1 });
  }
  return out;
}
