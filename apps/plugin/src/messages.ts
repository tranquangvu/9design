import type { CanvasToolName, PromptContext } from "@9design/shared";
import type { AssetMap } from "@9design/shared/constants";

/** Messages between the plugin UI iframe and the plugin main thread (figma.ui.postMessage). */

export type UiToMain =
  | { type: "ready" }
  | { type: "save_token"; token: string }
  | { type: "run_tool"; callId: string; name: CanvasToolName; input: unknown; assets: AssetMap }
  | { type: "notify"; text: string }
  /** Select a node and bring it into view (switching pages if needed). */
  | { type: "show_node"; id: string }
  /** A model turn starts or ends: each turn becomes one undo step. */
  | { type: "turn_boundary"; end: boolean }
  /** Undo the AI's last turn (only while the user has not edited since). */
  | { type: "undo_turn" };

export type MainToUi =
  | { type: "init"; projectId: string; token: string; context: PromptContext }
  | { type: "context"; context: PromptContext }
  | { type: "tool_done"; callId: string; ok: true; result: unknown }
  | { type: "tool_done"; callId: string; ok: false; error: string }
  | { type: "undo_state"; available: boolean };
