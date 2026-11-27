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
    selection: figma.currentPage.selection.slice(0, 20).map((n) => ({ id: n.id, name: n.name, type: n.type })),
  };
}

figma.on("selectionchange", () => post({ type: "context", context: context() }));
figma.on("currentpagechange", () => post({ type: "context", context: context() }));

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
      try {
        const result = await runTool(msg.name, msg.input, msg.assets ?? {});
        post({ type: "tool_done", callId: msg.callId, ok: true, result });
      } catch (err) {
        post({ type: "tool_done", callId: msg.callId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      break;
  }
};
