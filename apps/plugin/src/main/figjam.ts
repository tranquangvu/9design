import type { StickyNotesInput } from "@9design/shared";
import { loadFont } from "./fonts";

/** FigJam boards: native stickies, shapes and connectors (only in the FigJam editor). */

const STICKY: Record<string, RGB> = {
  yellow: { r: 1, g: 0.85, b: 0.4 },
  orange: { r: 1, g: 0.72, b: 0.45 },
  green: { r: 0.6, g: 0.88, b: 0.6 },
  blue: { r: 0.6, g: 0.8, b: 1 },
  violet: { r: 0.8, g: 0.7, b: 1 },
  pink: { r: 1, g: 0.7, b: 0.85 },
  gray: { r: 0.85, g: 0.85, b: 0.85 },
  red: { r: 1, g: 0.6, b: 0.6 },
  teal: { r: 0.5, g: 0.88, b: 0.85 },
};

function requireFigJam() {
  if (figma.editorType !== "figjam") throw new Error("This tool works in FigJam files only.");
}

/** Right of what the page already has. */
function origin(): { x: number; y: number } {
  const kids = figma.currentPage.children;
  return kids.length
    ? { x: Math.max(...kids.map((c) => c.x + c.width)) + 200, y: Math.min(...kids.map((c) => c.y)) }
    : { x: Math.round(figma.viewport.center.x), y: Math.round(figma.viewport.center.y) };
}

async function setText(node: StickyNode | ShapeWithTextNode | ConnectorNode, text: string) {
  await loadFont(node.text.fontName as FontName);
  node.text.characters = text;
}

export async function stickyNotes(input: StickyNotesInput) {
  requireFigJam();
  const o = origin();
  const created: SceneNode[] = [];
  const W = 240,
    GAP = 24,
    HEAD = 64;
  for (const [gi, g] of input.groups.entries()) {
    const x = o.x + gi * (W + 80);
    const heading = figma.createShapeWithText();
    heading.shapeType = "ROUNDED_RECTANGLE";
    heading.resize(W, 48);
    heading.x = x;
    heading.y = o.y;
    heading.fills = [{ type: "SOLID", color: { r: 0.12, g: 0.12, b: 0.12 } }];
    await setText(heading, g.name);
    created.push(heading);
    for (const [ni, text] of g.notes.entries()) {
      const s = figma.createSticky();
      s.x = x;
      s.y = o.y + HEAD + ni * (W + GAP);
      s.fills = [{ type: "SOLID", color: STICKY[g.color] ?? STICKY.yellow! }];
      await setText(s, text);
      created.push(s);
    }
  }
  if (input.title) {
    const section = figma.createSection();
    section.name = input.title;
    section.x = o.x - 80;
    section.y = o.y - 120;
    for (const n of created) {
      const ax = n.x,
        ay = n.y;
      section.appendChild(n);
      n.x = ax - section.x;
      n.y = ay - section.y;
    }
    section.resizeWithoutConstraints(
      Math.max(...created.map((n) => n.x + n.width)) + 80,
      Math.max(...created.map((n) => n.y + n.height)) + 80,
    );
  }
  figma.viewport.scrollAndZoomIntoView(created);
  return { notes: input.groups.reduce((a, g) => a + g.notes.length, 0), groups: input.groups.length };
}

const SHAPE: Record<string, ShapeWithTextNode["shapeType"]> = {
  decision: "DIAMOND",
  start: "ELLIPSE",
  end: "ELLIPSE",
  note: "SQUARE",
  system: "ROUNDED_RECTANGLE",
  screen: "ROUNDED_RECTANGLE",
};

export async function figjamDiagram(input: {
  title: string;
  nodes: { id: string; label: string; detail?: string; kind: string; x: number; y: number; w: number; h: number }[];
  edges: { from: string; to: string; label?: string }[];
}) {
  requireFigJam();
  const o = origin();
  const section = figma.createSection();
  section.name = input.title;
  section.x = o.x;
  section.y = o.y;
  const byId = new Map<string, SceneNode>();
  for (const n of input.nodes) {
    const node = n.kind === "note" ? figma.createSticky() : figma.createShapeWithText();
    if (node.type === "SHAPE_WITH_TEXT") {
      node.shapeType = SHAPE[n.kind] ?? "ROUNDED_RECTANGLE";
      node.resize(n.w, n.kind === "decision" ? n.h * 1.6 : n.h);
      if (n.kind === "start" || n.kind === "end")
        node.fills = [{ type: "SOLID", color: { r: 0.12, g: 0.12, b: 0.12 } }];
    }
    await setText(node, n.detail ? `${n.label}\n${n.detail}` : n.label);
    section.appendChild(node);
    node.x = n.x;
    node.y = n.y;
    byId.set(n.id, node);
  }
  for (const e of input.edges) {
    const a = byId.get(e.from),
      b = byId.get(e.to);
    if (!a || !b) continue;
    const c = figma.createConnector();
    c.connectorStart = { endpointNodeId: a.id, magnet: "AUTO" };
    c.connectorEnd = { endpointNodeId: b.id, magnet: "AUTO" };
    c.connectorEndStrokeCap = "ARROW_LINES";
    if (e.label) await setText(c, e.label);
    section.appendChild(c);
  }
  const kids = [...byId.values()];
  section.resizeWithoutConstraints(
    Math.max(...kids.map((k) => k.x + k.width)) + 80,
    Math.max(...kids.map((k) => k.y + k.height)) + 80,
  );
  figma.viewport.scrollAndZoomIntoView([section]);
  return { rootId: section.id, nodes: kids.length, edges: input.edges.length };
}
