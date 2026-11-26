import type { PromptContext, ToolName } from "@9design/shared";

/** Messages between the plugin UI iframe and the plugin main thread (figma.ui.postMessage). */

export type UiToMain =
  | { type: "ready" }
  | { type: "save_token"; token: string }
  | { type: "run_tool"; callId: string; name: ToolName; input: unknown }
  | { type: "notify"; text: string };

export type MainToUi =
  | { type: "init"; projectId: string; token: string; context: PromptContext }
  | { type: "context"; context: PromptContext }
  | { type: "tool_done"; callId: string; ok: true; result: unknown }
  | { type: "tool_done"; callId: string; ok: false; error: string };
