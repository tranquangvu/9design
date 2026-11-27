import type { PromptContext } from "@9design/shared";
import type { MainToUi, UiToMain } from "../messages";
import { runTool } from "./tools";

const PROJECT_KEY = "9design:projectId";
const TOKEN_KEY = "pairToken";

figma.showUI(__html__, { width: 420, height: 680, themeColors: true, title: "9design" });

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
const READ_ONLY = new Set(["get_selection", "screenshot", "get_design_context", "get_page_overview", "check_design", "get_texts", "node_info", "nodes_exist", "inspect_node", "kit_read", "kit_write", "prototype_map"]);
let toolsRunning = 0;
let turnChanged = false;
let undoAvailable = false;
const setUndo = (available: boolean) => {
  if (undoAvailable === available) return;
  undoAvailable = available;
  post({ type: "undo_state", available });
};
let watched: PageNode | null = null;
const onNodeChange = () => {
  // Changes while no tool runs are the user's own edits: undoing now would undo them.
  if (!toolsRunning) setUndo(false);
};
function watchPage() {
  // The page may be gone (selftest deletes its scratch page); off() on a removed node throws.
  if (watched && !watched.removed) watched.off("nodechange", onNodeChange);
  watched = figma.currentPage;
  watched.on("nodechange", onNodeChange);
}
watchPage();

figma.ui.onmessage = async (msg: UiToMain) => {
  switch (msg.type) {
    case "ready": {
      const token = ((await figma.clientStorage.getAsync(TOKEN_KEY)) as string | undefined) ?? "";
      post({ type: "init", projectId: projectId(), token, context: context() });
      break;
    }
    case "save_token":
      await figma.clientStorage.setAsync(TOKEN_KEY, msg.token);
      break;
    case "turn_boundary":
      figma.commitUndo();
      if (msg.end) setUndo(turnChanged);
      else setUndo(false);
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
      toolsRunning++;
      if (!READ_ONLY.has(msg.name)) turnChanged = true;
      try {
        const result = await runTool(msg.name, msg.input, msg.assets ?? {});
        post({ type: "tool_done", callId: msg.callId, ok: true, result });
      } catch (err) {
        post({ type: "tool_done", callId: msg.callId, ok: false, error: err instanceof Error ? err.message : String(err) });
      } finally {
        // Node change events arrive asynchronously after the edits; keep them attributed to the tool.
        setTimeout(() => toolsRunning--, 300);
      }
      break;
  }
};
