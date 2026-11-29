import type { MainToUi } from "../../messages";
import type { HandlerContext } from "./context";

/** Applies one message from the plugin main thread (init, selection changes, tool results). */
export function handleMainMessage(ctx: HandlerContext, msg: MainToUi) {
  const { store } = ctx;
  switch (msg.type) {
    case "init":
      store.setState({
        projectId: msg.projectId,
        token: msg.token,
        context: msg.context,
        prefs: msg.prefs ?? {},
        hasDesigns: !!msg.hasDesigns,
        ready: true,
      });
      break;

    case "context":
      store.setState({ context: msg.context });
      // Tell the companion this file is the one being worked on (routes Claude Code's tool calls).
      ctx.send({ type: "focus", context: msg.context });
      break;

    case "undo_state":
      store.setState({ undoAvailable: msg.available });
      break;

    case "tool_done":
      ctx.feed.setToolState(msg.callId, msg.ok ? "ok" : "error");
      ctx.send(
        msg.ok
          ? { type: "tool_result", callId: msg.callId, ok: true, result: msg.result }
          : { type: "tool_result", callId: msg.callId, ok: false, error: msg.error },
      );
      break;
  }
}
