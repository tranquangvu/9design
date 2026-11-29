import type { DeviceId } from "../devices";
import { DraftPreview, ToolInputStream, type StreamEvent } from "../preview";
import type { Connection } from "./connection";

/**
 * A preview of render_html input while it streams, plus the event sink that feeds it. The caller
 * stops the preview when the turn ends.
 */
export function draftPreview(conn: Connection) {
  const device = conn.flows.current?.device;
  const preview = new DraftPreview({
    projectId: conn.projectId,
    send: (m) => conn.send(m),
    ...(device ? { device: device as DeviceId } : {}),
  });
  const tracker = new ToolInputStream(
    (tool, json) => preview.input(tool, json),
    (tool) => preview.end(tool),
  );
  return { preview, stream: (ev: unknown) => tracker.event(ev as StreamEvent) };
}
