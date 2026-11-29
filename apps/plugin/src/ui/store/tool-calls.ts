import { INTERNAL_TOOL_INPUTS, TOOL_INPUTS, type AssetMap, type CanvasToolName, type ToolName } from "@9design/shared";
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

  // Models can stream truncated or invented input: only a valid call reaches the canvas.
  const schema = TOOL_INPUTS[name as ToolName] ?? INTERNAL_TOOL_INPUTS[name as keyof typeof INTERNAL_TOOL_INPUTS];
  const parsed = schema?.safeParse(input);
  if (!parsed?.success) {
    ctx.feed.setToolState(callId, "error");
    ctx.send({ type: "tool_result", callId, ok: false, error: parsed ? parsed.error.message : `Unknown tool ${name}` });
    return;
  }

  ctx.toMain({ type: "run_tool", callId, name: name as CanvasToolName, input: parsed.data, assets });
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
