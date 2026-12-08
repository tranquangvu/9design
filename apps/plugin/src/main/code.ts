import type { PromptContext, UserEdits } from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { runTool } from "./tools";

const PROJECT_KEY = "9design:projectId";
const TOKEN_KEY = "pairToken";

const DEFAULT_SIZE = { width: 420, height: 680 };
const SIZE_KEY = "ui-size";
const PREFS_KEY = "prefs";
figma.showUI(__html__, { ...DEFAULT_SIZE, themeColors: true, title: "9design" });
// Reopen at the size the user dragged the window to last time.
void figma.clientStorage.getAsync(SIZE_KEY).then((size: { width?: number; height?: number } | undefined) => {
  if (size?.width && size?.height) figma.ui.resize(clampWidth(size.width), clampHeight(size.height));
});
function clampWidth(w: number) {
  return Math.round(Math.min(1000, Math.max(360, w)));
}
function clampHeight(h: number) {
  return Math.round(Math.min(1200, Math.max(480, h)));
}

const post = (msg: MainToUi) => figma.ui.postMessage(msg);

/** Project identity lives in the file, so every collaborator maps to the same project. */
function projectId(): string {
  let id = figma.root.getPluginData(PROJECT_KEY);
  if (!id) {
    id = randomId();
    figma.root.setPluginData(PROJECT_KEY, id);
  }
  return id;
}

function randomId(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 24; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function context(): PromptContext {
  return {
    fileName: figma.root.name,
    pageName: figma.currentPage.name,
    editor: figma.editorType === "figjam" ? "figjam" : figma.editorType === "slides" ? "slides" : "figma",
    selection: figma.currentPage.selection.slice(0, 20).map((n) => ({ id: n.id, name: n.name, type: n.type })),
  };
}

figma.on("selectionchange", () => post({ type: "context", context: context() }));
figma.on("currentpagechange", () => {
  post({ type: "context", context: context() });
  watchPage();
});

// ---------- one undo step per AI turn ----------
// Plugin edits pile up in one undo entry until commitUndo; committing at every turn
// boundary makes each turn one step. "Undo" is offered only until the user edits.
const READ_ONLY = new Set([
  "get_selection",
  "screenshot",
  "get_design_context",
  "get_page_overview",
  "check_design",
  "get_texts",
  "find_layers",
  "node_info",
  "nodes_exist",
  "user_edits",
  "file_design_system",
  "survey_designs",
  "inspect_node",
  "kit_read",
  "kit_write",
  "prototype_map",
]);
let toolsRunning = 0;
let turnChanged = false;
let undoAvailable = false;
const setUndo = (available: boolean) => {
  if (undoAvailable === available) return;
  undoAvailable = available;
  post({ type: "undo_state", available });
};
let watched: PageNode | null = null;

// ---------- which frames changed (edit tracking) ----------
// The companion compares snapshots of the frames it drew with what is there now, to tell the model
// what the designer changed by hand. Reading every tracked frame on every turn is slow, so the
// plugin notes what changed and the companion reads only those. Ids of the node and its ancestors.
const MAX_CHANGED = 2000;
const changed = { user: new Set<string>(), agent: new Set<string>(), userAll: false, agentAll: false };
function noteChanged(node: SceneNode | RemovedNode, byAgent: boolean) {
  const set = byAgent ? changed.agent : changed.user;
  // A removed node has no parent left: its frame is unknown, so everything counts as changed.
  if (node.removed || set.size > MAX_CHANGED) {
    if (byAgent) changed.agentAll = true;
    else changed.userAll = true;
    return;
  }
  for (let n: BaseNode | null = node as SceneNode; n && n.type !== "PAGE" && n.type !== "DOCUMENT"; n = n.parent)
    set.add(n.id);
}
function takeChanged(agent: boolean): UserEdits {
  const out = agent
    ? { ids: [...changed.agent], all: changed.agentAll }
    : { ids: [...changed.user], all: changed.userAll };
  if (agent) {
    changed.agent.clear();
    changed.agentAll = false;
  } else {
    changed.user.clear();
    changed.userAll = false;
  }
  return out;
}

const onNodeChange = (event: NodeChangeEvent) => {
  // Changes while no tool runs are the user's own edits: undoing now would undo them.
  if (!toolsRunning) setUndo(false);
  for (const c of event.nodeChanges) noteChanged(c.node, toolsRunning > 0);
};
function watchPage() {
  // The page may be gone (selftest deletes its scratch page); off() on a removed node throws.
  if (watched && !watched.removed) watched.off("nodechange", onNodeChange);
  watched = figma.currentPage;
  watched.on("nodechange", onNodeChange);
}
watchPage();

// ---------- the viewport follows the work ----------
// After a tool draws or edits, bring its frame into view, unless the user has moved the view
// during this turn (then they are looking at something else) or it is on another page.
const FOLLOW_EVERY_MS = 2500;
let follow = true;
let lastFollow = 0;
let leftView: { x: number; y: number; zoom: number } | null = null;
const viewNow = () => ({ x: figma.viewport.center.x, y: figma.viewport.center.y, zoom: figma.viewport.zoom });
const sameView = (a: { x: number; y: number; zoom: number }, b: { x: number; y: number; zoom: number }) =>
  Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.zoom - b.zoom) < 0.001;

function touchedIds(name: string, input: unknown, result: unknown): string[] {
  const r = (result ?? {}) as { rootId?: string; id?: string };
  if (name === "render" && r.rootId) return [r.rootId];
  if (name === "duplicate" && r.id) return [r.id];
  if (name === "update") return (((input ?? {}) as { changes?: { id: string }[] }).changes ?? []).map((c) => c.id);
  return [];
}

async function followWork(ids: string[]) {
  if (!follow || !ids.length || Date.now() - lastFollow < FOLLOW_EVERY_MS) return;
  if (leftView && !sameView(leftView, viewNow())) {
    follow = false; // the user moved the view
    return;
  }
  const tops = new Set<SceneNode>();
  for (const id of ids.slice(0, 20)) {
    let n = (await figma.getNodeByIdAsync(id)) as BaseNode | null;
    if (!n || n.type === "DOCUMENT" || n.type === "PAGE" || ("removed" in n && n.removed)) continue;
    while (n.parent && n.parent.type !== "PAGE" && n.parent.type !== "SECTION") n = n.parent;
    if (n.parent?.id === figma.currentPage.id || n.parent?.type === "SECTION") tops.add(n as SceneNode);
  }
  const shown = [...tops].filter((t) => {
    let p: BaseNode | null = t;
    while (p && p.type !== "PAGE") p = p.parent;
    return p?.id === figma.currentPage.id;
  });
  if (!shown.length) return;
  figma.viewport.scrollAndZoomIntoView(shown);
  lastFollow = Date.now();
  leftView = viewNow();
}

// Figma ignores the handler's return value: a failure outside run_tool (client storage, page switch) is logged.
figma.ui.onmessage = (msg: UiToMain) => {
  handleMessage(msg).catch((err: unknown) => console.error(`9design: ${msg.type} failed`, err));
};

async function handleMessage(msg: UiToMain) {
  switch (msg.type) {
    case "ready": {
      const token = ((await figma.clientStorage.getAsync(TOKEN_KEY)) as string | undefined) ?? "";
      const prefs = ((await figma.clientStorage.getAsync(PREFS_KEY)) as Record<string, unknown> | undefined) ?? {};
      post({
        type: "init",
        projectId: projectId(),
        token,
        context: context(),
        prefs,
        hasDesigns: figma.currentPage.children.length > 0,
      });
      break;
    }
    case "save_token":
      await figma.clientStorage.setAsync(TOKEN_KEY, msg.token);
      break;
    case "turn_boundary":
      figma.commitUndo();
      if (msg.end) setUndo(turnChanged);
      else {
        setUndo(false);
        follow = true;
        leftView = null;
        lastFollow = 0;
      }
      turnChanged = false;
      break;
    case "undo_turn":
      if (undoAvailable) {
        figma.triggerUndo();
        figma.notify("Undid the AI's last changes");
      }
      setUndo(false);
      break;
    case "notify":
      figma.notify(msg.text);
      break;
    case "resize": {
      const width = clampWidth(msg.width);
      const height = clampHeight(msg.height);
      figma.ui.resize(width, height);
      if (msg.save) await figma.clientStorage.setAsync(SIZE_KEY, { width, height });
      break;
    }
    case "set_pref": {
      const prefs = ((await figma.clientStorage.getAsync(PREFS_KEY)) as Record<string, unknown> | undefined) ?? {};
      prefs[msg.key] = msg.value;
      await figma.clientStorage.setAsync(PREFS_KEY, prefs);
      break;
    }
    case "show_node": {
      const node = await figma.getNodeByIdAsync(msg.id);
      if (!node || node.type === "DOCUMENT" || node.type === "PAGE") break;
      let page: BaseNode | null = node;
      while (page && page.type !== "PAGE") page = page.parent;
      if (page && page.id !== figma.currentPage.id) await figma.setCurrentPageAsync(page as PageNode);
      figma.currentPage.selection = [node as SceneNode];
      figma.viewport.scrollAndZoomIntoView([node as SceneNode]);
      break;
    }
    case "run_tool":
      if (msg.name === "user_edits") {
        const result = takeChanged(!!(msg.input as { agent?: boolean } | null)?.agent);
        post({ type: "tool_done", callId: msg.callId, ok: true, result });
        break;
      }
      toolsRunning++;
      if (!READ_ONLY.has(msg.name)) turnChanged = true;
      try {
        const result = await runTool(msg.name, msg.input, msg.assets ?? {});
        // The self-test removed what it drew: there is nothing of the turn to undo (undoing would bring it back).
        if (msg.name === "selftest_cleanup") turnChanged = false;
        post({ type: "tool_done", callId: msg.callId, ok: true, result });
        await followWork(touchedIds(msg.name, msg.input, result)).catch(() => undefined);
      } catch (err) {
        post({
          type: "tool_done",
          callId: msg.callId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        // Node change events arrive asynchronously after the edits; keep them attributed to the tool.
        setTimeout(() => toolsRunning--, 300);
      }
      break;
  }
}
