import { isCanvasTool, type AssetMap } from "@9design/shared/constants";
import type { CanvasToolName } from "@9design/shared";
import { activityDetail, activityLabel, isHiddenTool } from "../activity";
import type { HandlerContext } from "./context";

/** A tool call from the companion for the canvas. */
export interface ToolCall {
  callId: string;
  name: string;
  input: unknown;
  assets: AssetMap;
}

/** Validates a canvas tool call and hands it to the main thread, with a step line in the chat. */
export function runToolCall(ctx: HandlerContext, { callId, name, input, assets }: ToolCall) {
  showStep(ctx, callId, name, input);

  // The companion validates every tool input against the DSL schemas before it sends the call
  // (executeTool, and the MCP server's own schemas), so the UI only checks that the tool exists and
  // that the input is an object: parsing it again here would mean bundling Zod into the plugin.
  const problem = !isCanvasTool(name)
    ? `Unknown tool ${name}`
    : !input || typeof input !== "object" || Array.isArray(input)
      ? `${name}: input must be an object`
      : null;
  if (problem) {
    ctx.feed.setToolState(callId, "error");
    ctx.send({ type: "tool_result", callId, ok: false, error: problem });
    return;
  }

  ctx.toMain({ type: "run_tool", callId, name: name as CanvasToolName, input, assets });
}

/** A running step in the chat, or one more check on the /selftest progress line. */
function showStep(ctx: HandlerContext, callId: string, name: string, input: unknown) {
  const { store, feed } = ctx;
  if (store.getState().quiet) {
    store.setState((s) => ({ quiet: { done: (s.quiet?.done ?? 0) + 1, label: activityLabel(name, input) } }));
    return;
  }
  if (isHiddenTool(name)) return;

  const detail = activityDetail(name, input);
  feed.push({
    kind: "tool",
    callId,
    name,
    label: activityLabel(name, input),
    ...(detail ? { detail } : {}),
    state: "running",
  });
}
