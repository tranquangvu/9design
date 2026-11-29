import { z } from "zod";

/**
 * User-flow and sitemap diagrams on the canvas: a layered layout (sources on
 * the left, each node one layer right of its furthest parent) drawn as HTML
 * boxes with an SVG layer of curved arrows, so labels stay editable text.
 */

export const DiagramInput = z.object({
  title: z.string().min(1).max(100),
  direction: z.enum(["right", "down"]).default("right"),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label: z.string().min(1).max(80),
        kind: z.enum(["screen", "decision", "start", "end", "note", "system"]).default("screen"),
        detail: z.string().max(120).optional().describe("A second line, e.g. the screen's purpose"),
      }),
    )
    .min(1)
    .max(60),
  edges: z
    .array(z.object({ from: z.string(), to: z.string(), label: z.string().max(40).optional() }))
    .max(150)
    .default([]),
});
export type DiagramInput = z.infer<typeof DiagramInput>;

const W = 200;
const H = 72;
const GAP_MAJOR = 96;
const GAP_MINOR = 40;
const PAD = 48;
const TITLE_H = 72;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Longest-path layering; cycles fall back to the input order. */
export function layers(input: DiagramInput): Map<string, number> {
  const ids = input.nodes.map((n) => n.id);
  const order = new Map(ids.map((id, i) => [id, i]));
  const layer = new Map(ids.map((id) => [id, 0]));
  // Forward edges only (by input order) so cycles and back links cannot loop.
  const forward = input.edges.filter(
    (e) => order.has(e.from) && order.has(e.to) && order.get(e.from)! < order.get(e.to)!,
  );
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of forward) {
      const next = layer.get(e.from)! + 1;
      if (next > layer.get(e.to)!) {
        layer.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return layer;
}

/** Node ids per layer, in input order. */
function groupByLayer(input: DiagramInput, layer = layers(input)): Map<number, string[]> {
  const byLayer = new Map<number, string[]>();
  for (const n of input.nodes) {
    const l = layer.get(n.id)!;
    const list = byLayer.get(l);
    if (list) list.push(n.id);
    else byLayer.set(l, [n.id]);
  }
  return byLayer;
}

/** Node boxes for native FigJam diagrams (same layered layout, no HTML). */
export function diagramLayout(input: DiagramInput) {
  const right = input.direction === "right";
  const byLayer = groupByLayer(input);
  const maxCount = Math.max(...[...byLayer.values()].map((l) => l.length));
  const w = 240,
    h = 96,
    major = 140,
    minor = 60;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [l, list] of byLayer)
    list.forEach((id, i) => {
      const offset = ((maxCount - list.length) * ((right ? h : w) + minor)) / 2;
      const a = l * ((right ? w : h) + major),
        b = offset + i * ((right ? h : w) + minor);
      pos.set(id, right ? { x: 80 + a, y: 80 + b } : { x: 80 + b, y: 80 + a });
    });
  return input.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    ...(n.detail ? { detail: n.detail } : {}),
    kind: n.kind,
    ...pos.get(n.id)!,
    w,
    h,
  }));
}

export function diagramHtml(input: DiagramInput, themed: boolean): string {
  const right = input.direction === "right";
  const layer = layers(input);
  const byLayer = groupByLayer(input, layer);
  const maxCount = Math.max(...[...byLayer.values()].map((l) => l.length));
  const layerCount = Math.max(...byLayer.keys()) + 1;
  const across = (W + GAP_MAJOR) * layerCount - GAP_MAJOR;
  const along = (H + GAP_MINOR) * maxCount - GAP_MINOR;
  const width = PAD * 2 + (right ? across : (W + GAP_MINOR) * maxCount - GAP_MINOR);
  const height = PAD * 2 + TITLE_H + (right ? along : (H + GAP_MAJOR) * layerCount - GAP_MAJOR);

  const pos = new Map<string, { x: number; y: number }>();
  for (const [l, list] of byLayer) {
    list.forEach((id, i) => {
      // Center each layer on the widest one.
      const offset = ((maxCount - list.length) * ((right ? H : W) + GAP_MINOR)) / 2;
      const major = l * ((right ? W : H) + GAP_MAJOR);
      const minor = offset + i * ((right ? H : W) + GAP_MINOR);
      pos.set(id, right ? { x: PAD + major, y: PAD + TITLE_H + minor } : { x: PAD + minor, y: PAD + TITLE_H + major });
    });
  }

  const c = themed
    ? {
        bg: "bg-background",
        card: "bg-card text-card-foreground border-border",
        muted: "text-muted-foreground",
        primary: "bg-primary text-primary-foreground border-primary",
        accent: "bg-accent text-accent-foreground border-border",
        stroke: "currentColor",
        line: "text-muted-foreground",
      }
    : {
        bg: "bg-white",
        card: "bg-white text-neutral-900 border-neutral-200",
        muted: "text-neutral-500",
        primary: "bg-neutral-900 text-white border-neutral-900",
        accent: "bg-amber-50 text-amber-900 border-amber-200",
        stroke: "currentColor",
        line: "text-neutral-400",
      };

  const edges = input.edges
    .filter((e) => pos.has(e.from) && pos.has(e.to))
    .map((e) => {
      const a = pos.get(e.from)!,
        b = pos.get(e.to)!;
      const back = (right ? b.x <= a.x : b.y <= a.y) && e.from !== e.to;
      let d: string, mx: number, my: number, tip: [number, number], from: [number, number];
      if (right) {
        const [x1, y1, x2, y2] = back
          ? [a.x + W / 2, a.y + H, b.x + W / 2, b.y + H]
          : [a.x + W, a.y + H / 2, b.x, b.y + H / 2];
        const bend = back ? Math.max(60, Math.abs(x2 - x1) / 3) : Math.max(40, (x2 - x1) / 2);
        d = back
          ? `M${x1},${y1} C${x1},${y1 + bend} ${x2},${y2 + bend} ${x2},${y2 + 8}`
          : `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2 - 8},${y2}`;
        [mx, my] = [(x1 + x2) / 2, back ? Math.max(y1, y2) + bend * 0.75 : (y1 + y2) / 2];
        tip = [x2, y2];
        from = back ? [x2, y2 + 8] : [x2 - 8, y2];
      } else {
        const [x1, y1, x2, y2] = back
          ? [a.x + W, a.y + H / 2, b.x + W, b.y + H / 2]
          : [a.x + W / 2, a.y + H, b.x + W / 2, b.y];
        const bend = back ? Math.max(60, Math.abs(y2 - y1) / 3) : Math.max(40, (y2 - y1) / 2);
        d = back
          ? `M${x1},${y1} C${x1 + bend},${y1} ${x2 + bend},${y2} ${x2 + 8},${y2}`
          : `M${x1},${y1} C${x1},${y1 + bend} ${x2},${y2 - bend} ${x2},${y2 - 8}`;
        [mx, my] = [back ? Math.max(x1, x2) + bend * 0.75 : (x1 + x2) / 2, (y1 + y2) / 2];
        tip = [x2, y2];
        from = back ? [x2 + 8, y2] : [x2, y2 - 8];
      }
      const label = e.label
        ? `<div class="absolute rounded-sm px-1.5 py-0.5 text-xs ${c.bg} ${c.muted}" style="left:${Math.round(mx - 40)}px;top:${Math.round(my - 10)}px;width:80px;text-align:center" data-name="Edge label">${esc(e.label)}</div>`
        : "";
      return {
        path: `<path d="${d}" fill="none" stroke="${c.stroke}" stroke-width="1.5"${back ? ' stroke-dasharray="5 4"' : ""}/>${arrowHead(from, tip)}`,
        label,
      };
    });

  const box = (n: DiagramInput["nodes"][number]) => {
    const p = pos.get(n.id)!;
    const shape =
      n.kind === "start" || n.kind === "end"
        ? `rounded-full ${c.primary}`
        : n.kind === "decision"
          ? `rounded-xl border-2 border-dashed ${c.card}`
          : n.kind === "note"
            ? `rounded-md ${c.accent}`
            : n.kind === "system"
              ? `rounded-md ${c.card} border-dashed`
              : `rounded-xl shadow-sm ${c.card}`;
    return `<div class="absolute flex flex-col justify-center gap-0.5 border px-4 ${shape}" style="left:${p.x}px;top:${p.y}px;width:${W}px;height:${H}px" data-name="${esc(n.label)}">
    <span class="truncate text-sm font-semibold">${n.kind === "decision" ? "◇ " : ""}${esc(n.label)}</span>${n.detail ? `\n    <span class="truncate text-xs opacity-70">${esc(n.detail)}</span>` : ""}
  </div>`;
  };

  return `<div class="relative ${c.bg}" style="width:${width}px;height:${height}px" data-name="${esc(input.title)}">
  <div class="absolute flex flex-col" style="left:${PAD}px;top:${PAD - 8}px" data-name="Title">
    <span class="text-xl font-bold">${esc(input.title)}</span>
    <span class="text-sm ${c.muted}">${input.nodes.length} steps · ${input.edges.length} connections</span>
  </div>
  <svg class="absolute left-0 top-0 ${c.line}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-name="Connections">${edges.map((e) => e.path).join("")}</svg>
  ${input.nodes.map(box).join("\n  ")}
  ${edges
    .map((e) => e.label)
    .filter(Boolean)
    .join("\n  ")}
</div>`;
}

/** A filled triangle at `tip`, pointing away from `from` (SVG markers do not survive Figma's import). */
function arrowHead(from: [number, number], tip: [number, number]): string {
  const [dx, dy] = [tip[0] - from[0], tip[1] - from[1]];
  const len = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / len, dy / len];
  const size = 8;
  const base: [number, number] = [tip[0] - ux * size, tip[1] - uy * size];
  const left = [base[0] - uy * size * 0.55, base[1] + ux * size * 0.55];
  const rightPt = [base[0] + uy * size * 0.55, base[1] - ux * size * 0.55];
  const r = (n: number) => Math.round(n * 10) / 10;
  return `<path d="M${r(tip[0])},${r(tip[1])} L${r(left[0]!)},${r(left[1]!)} L${r(rightPt[0]!)},${r(rightPt[1]!)} Z" fill="currentColor"/>`;
}
