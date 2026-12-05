import type { ServerMessage } from "@9design/shared";
import { designCss, loadDesignSystem } from "./design/system";
import { DEVICES, withDeviceChrome, type DeviceId } from "./devices";
import { buildDocument, splitTailwindBlocks } from "./html";
import { previewHtml } from "./html/browser";
import { tailwindCss } from "./html/tailwind";

/**
 * Draft previews: while the model is still writing a render_html call, its HTML
 * arrives piece by piece (Anthropic's input_json_delta, which Claude Code also
 * streams). Every few seconds we lay out what has arrived and show the user a
 * small picture, so a long turn is not just "Working…".
 */

/** Anthropic-format stream events (Messages API and Claude Code's stream-json). */
export interface StreamEvent {
  type?: string;
  index?: number;
  content_block?: { type?: string; name?: string };
  delta?: { type?: string; partial_json?: string };
}

/** Follows tool_use blocks in a stream and reports each one's input JSON as it grows. */
export class ToolInputStream {
  private blocks = new Map<number, { name: string; json: string }>();
  constructor(
    private onInput: (tool: string, json: string) => void,
    private onEnd: (tool: string) => void = () => {},
  ) {}

  event(ev: StreamEvent | undefined) {
    if (!ev || typeof ev.index !== "number") return;
    if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use" && ev.content_block.name) {
      // MCP tools reach Claude Code as mcp__<server>__<tool>.
      this.blocks.set(ev.index, { name: ev.content_block.name.replace(/^mcp__.+?__/, ""), json: "" });
    } else if (ev.type === "content_block_delta" && ev.delta?.type === "input_json_delta" && ev.delta.partial_json) {
      const b = this.blocks.get(ev.index);
      if (!b) return;
      b.json += ev.delta.partial_json;
      this.onInput(b.name, b.json);
    } else if (ev.type === "content_block_stop") {
      const b = this.blocks.get(ev.index);
      if (b) this.onEnd(b.name);
      this.blocks.delete(ev.index);
    }
  }
}

const ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

/** The value of a top-level string field in JSON that may stop anywhere, decoded as far as it goes. */
export function partialString(json: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!m) return null;
  let out = "";
  for (let i = m.index + m[0].length; i < json.length; i++) {
    const c = json[i]!;
    if (c === '"') return out;
    if (c !== "\\") {
      out += c;
      continue;
    }
    const e = json[i + 1];
    if (e === undefined) break; // the escape is cut off
    if (e === "u") {
      const hex = json.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      out += ESCAPES[e] ?? e;
      i += 1;
    }
  }
  return out;
}

/** A complete scalar field (number or string) of partial JSON, or undefined while it is still arriving. */
export function partialScalar(json: string, key: string): string | number | undefined {
  const m = new RegExp(`"${key}"\\s*:\\s*(?:"([^"\\\\]*)"|(-?\\d+(?:\\.\\d+)?)\\s*[,}])`).exec(json);
  if (!m) return undefined;
  return m[1] !== undefined ? m[1] : Number(m[2]);
}

/** Cut a half-written tag at the end, which the browser would otherwise show as text. */
export function trimPartialHtml(html: string): string {
  const open = html.lastIndexOf("<");
  return open > html.lastIndexOf(">") ? html.slice(0, open) : html;
}

/**
 * A soft picture with a landscape mark, for described photos and illustrations in a draft. They are
 * only found after layout (they need the laid-out size), so without a stand-in the draft shows the
 * broken-image alt text where every photo goes.
 */
const STAND_IN = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eceef2"/><stop offset="1" stop-color="#d5d9e0"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><g fill="none" stroke="#a3a9b4" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><rect x="160" y="115" width="80" height="70" rx="10"/><circle cx="182" cy="137" r="7"/><path d="M162 178l26-26 22 20 12-12 18 18"/></g></svg>`,
)}`;

/** Gives every <img data-photo> / <img data-illustration> without a src the stand-in picture. */
export function withPhotoStandIns(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) =>
    /\sdata-(photo|illustration)\s*=/i.test(tag) && !/\ssrc\s*=/i.test(tag)
      ? tag.replace(/^<img\b/i, `<img src="${STAND_IN}"`)
      : tag,
  );
}

type Render = (
  document: string,
  width: number,
  viewportHeight: number,
  maxHeight: number,
) => Promise<{ base64: string; width: number; height: number }>;

export interface DraftPreviewOptions {
  projectId: string;
  send(msg: ServerMessage): void;
  /** The device of the flow being built, when the call does not name one yet. */
  device?: DeviceId;
  /** Shoots the page (headless Chrome); tests replace it. */
  render?: Render;
  everyMs?: number;
}

const MIN_CHARS = 300;

export class DraftPreview {
  private latest = "";
  private shown = 0;
  private lastAt = 0;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private sent = false;

  constructor(private opts: DraftPreviewOptions) {}

  /** Partial input of a tool call. Only render_html is previewed. */
  input(tool: string, json: string) {
    if (this.stopped || tool !== "render_html") return;
    this.latest = json;
    this.schedule();
  }

  /** The call is complete: the real render starts, the draft goes away. */
  end(tool: string) {
    if (tool !== "render_html") return;
    this.clear();
    this.latest = "";
    this.shown = 0;
  }

  /** The turn is over. */
  stop() {
    this.stopped = true;
    this.clear();
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.sent) this.opts.send({ type: "draft_preview", image: null });
    this.sent = false;
  }

  private schedule() {
    if (this.busy || this.timer) return;
    const wait = Math.max(0, this.lastAt + (this.opts.everyMs ?? 2500) - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.shoot();
    }, wait);
  }

  private async shoot() {
    const json = this.latest;
    const raw = partialString(json, "html");
    if (this.stopped || !raw || raw.length < MIN_CHARS || raw.length - this.shown < MIN_CHARS) return;
    this.busy = true;
    this.lastAt = Date.now();
    try {
      const deviceId = (partialScalar(json, "device") as DeviceId | undefined) ?? this.opts.device;
      const device = deviceId ? DEVICES[deviceId] : undefined;
      const width = Number(partialScalar(json, "width")) || device?.width || 1440;
      const height = Number(partialScalar(json, "height")) || device?.height;
      const split = splitTailwindBlocks(withPhotoStandIns(trimPartialHtml(raw)));
      const blocks = split.blocks;
      const ds = await loadDesignSystem(this.opts.projectId);
      const html = device
        ? withDeviceChrome(split.html, device, ds?.system.mode === "dark" ? "light" : "dark")
        : split.html;
      const css = await tailwindCss(html, ds ? [designCss(ds.system), ...blocks] : blocks);
      const viewport = height ?? (width < 600 ? 844 : 900);
      const shot = await (this.opts.render ?? previewHtml)(
        buildDocument(html, css),
        width,
        viewport,
        height ?? viewport * 4,
      );
      if (this.stopped || this.latest === "") return; // ended while shooting
      this.shown = raw.length;
      this.sent = true;
      this.opts.send({ type: "draft_preview", image: shot.base64, width: shot.width, height: shot.height });
    } catch {
      // A preview is a nicety: half-written HTML that does not lay out is skipped.
    } finally {
      this.busy = false;
      if (!this.stopped && this.latest !== json) this.schedule();
    }
  }
}
