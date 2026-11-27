import type { CheckDesignInput, CheckFinding, CheckResult } from "@9design/shared";
import { TAILWIND_SPACING } from "@9design/shared/constants";
import { LINK_KEY } from "./flow";
import { getLastRenderedId, PLACEHOLDER_KEY } from "./render";

/**
 * Deterministic design checks on the real Figma layout (real fonts, real
 * image sizes): what a reviewer cannot measure reliably from a screenshot.
 * Rule ids follow Impeccable's detector names where the meaning matches
 * (github.com/pbakaus/impeccable, Apache-2.0); the checks themselves are
 * written for Figma nodes. They cannot judge hierarchy, taste or fit.
 */

const MAX_NODES = 5000;
const MAX_FINDINGS = 60;
const MAX_IMAGES = 80;
const SCALE = new Set(Object.values(TAILWIND_SPACING));

type RGB3 = { r: number; g: number; b: number };
type Box = { x: number; y: number; width: number; height: number };

export async function checkDesign({ nodeId }: CheckDesignInput): Promise<CheckResult> {
  const id = nodeId ?? getLastRenderedId() ?? figma.currentPage.selection[0]?.id;
  if (!id) throw new Error("Nothing to check: pass nodeId or select a frame.");
  const root = await figma.getNodeByIdAsync(id);
  if (!root || !("absoluteBoundingBox" in root)) throw new Error(`Node ${id} cannot be checked.`);
  const top = root as SceneNode;
  const rootBox = box(top);
  if (!rootBox) throw new Error(`Node ${id} has no bounds.`);

  const all: SceneNode[] = [top, ...("findAll" in top ? (top as FrameNode).findAll(() => true) : [])].slice(0, MAX_NODES);
  const shown = all.filter((n) => isShown(n, top));
  // dynamic-page forbids the sync mainComponent getter; resolve instance names up front.
  const componentNames = new Map<SceneNode, string>();
  for (const n of shown) {
    if (n.type !== "INSTANCE") continue;
    const main = await n.getMainComponentAsync().catch(() => null);
    componentNames.set(n, main?.parent?.type === "COMPONENT_SET" ? main.parent.name : main?.name ?? "");
  }
  const interactive = (n: SceneNode) => isInteractive(n, componentNames);

  // Device screens: fixed layers (system bars, tab bar) stay put while the content scrolls under them.
  const screen = top.type === "FRAME" ? (top as FrameNode) : null;
  const fixedLayers = screen ? fixedChildren(screen) : [];
  const scrollMax = screen ? scrollRange(screen) : 0;
  const systemBar = (n: SceneNode) => /^(Status bar|Home indicator|Gesture handle)$/.test(n.name);
  const f = new Findings();
  const mobile = rootBox.width <= 480;
  const texts = shown.filter((n): n is TextNode => n.type === "TEXT" && n.characters.trim().length > 0);

  // ---------- text ----------
  const sizes = new Map<number, number>(); // font size → characters
  const families = new Set<string>();
  for (const t of texts) {
    const b = box(t);
    if (!b) continue;
    const segs = segments(t);
    for (const s of segs) {
      sizes.set(s.fontSize, (sizes.get(s.fontSize) ?? 0) + s.characters.length);
      families.add(s.fontName.family);
    }
    const size = Math.max(...segs.map((s) => s.fontSize));
    const minSize = Math.min(...segs.map((s) => s.fontSize));
    const lh = lineHeightPx(segs[0]);
    const lines = Math.max(1, Math.round(b.height / lh));

    // Overflow: cut off by a clipping ancestor, or spilling out of its parent.
    const clip = clippingAncestor(t, top);
    const clipBox = clip && box(clip);
    if (clipBox && outsideUnscrolled(b, clipBox, clip!) > 1) f.add("text-overflow", "P1", t, `Text is cut off by "${clip!.name}" (${Math.round(outsideUnscrolled(b, clipBox, clip!))}px outside).`, "Let the container grow (hug), shorten the copy or reduce the size.");
    else {
      const parent = t.parent && "absoluteBoundingBox" in t.parent ? box(t.parent as SceneNode) : null;
      if (parent && t.parent !== top && outside(b, parent) > 2) f.add("text-overflow", "P2", t, `Text spills ${Math.round(outside(b, parent))}px out of "${t.parent!.name}".`, "Make the text fill its container width or let the container hug its content.");
    }

    // Legibility.
    if (minSize < 12) f.add("tiny-text", minSize < 10 ? "P1" : "P2", t, `${minSize}px text.`, "Use at least 12px (14–16px for body copy).");
    if (lines >= 2 && size <= 20) {
      const ratio = lh / size;
      if (ratio < 1.3) f.add("tight-leading", "P2", t, `Line height ${Math.round(lh)}px on ${size}px text (${ratio.toFixed(2)}×) across ${lines} lines.`, "Use 1.4–1.7× for multi-line body text.");
      const perLine = t.characters.length / (lines - 0.4);
      if (perLine > 90) f.add("line-length", "P2", t, `About ${Math.round(perLine)} characters per line.`, "Keep body copy around 45–75 characters per line: narrow the text column.");
    }
    if (segs.some((s) => s.textCase === "UPPER") && t.characters.length > 80) f.add("all-caps-body", "P2", t, `${t.characters.length} characters set in uppercase.`, "Reserve uppercase for short labels.");

    // Contrast against what is painted behind the text.
    const bg = background(t, top);
    for (const s of segs) {
      const paint = s.fills.find((p) => p.visible !== false);
      if (!paint) continue;
      if (paint.type === "GRADIENT_LINEAR" || paint.type === "GRADIENT_RADIAL" || paint.type === "GRADIENT_ANGULAR" || paint.type === "GRADIENT_DIAMOND") {
        f.add("gradient-text", "P3", t, "Gradient-filled text.", "Emphasize with weight or size and a solid color.", "slop");
        continue;
      }
      if (paint.type !== "SOLID" || bg.kind !== "solid") continue;
      const alpha = (paint.opacity ?? 1) * opacityChain(t, top);
      const fg = mix(paint.color, bg.color, alpha);
      const ratio = contrast(fg, bg.color);
      const large = s.fontSize >= 24 || (s.fontSize >= 18.5 && s.fontWeight >= 700);
      const need = large ? 3 : 4.5;
      if (ratio < need) {
        f.add("low-contrast", ratio < need - 1.5 ? "P1" : "P2", t, `Contrast ${ratio.toFixed(2)}:1 (needs ${need}:1) for ${s.fontSize}px text on ${hex(bg.color)}.`, "Darken/lighten the text or the background (WCAG AA).");
        break;
      }
    }
    if (bg.kind === "image" && size < 24) f.add("text-on-image", "P3", t, "Text sits directly on a photo; contrast depends on the image.", "Add a scrim (gradient or solid overlay) behind the text, or move it off the photo.");

    // Phone frames: text must keep a margin from the screen edge.
    if (mobile && b.width > 40) {
      const edge = Math.min(b.x - rootBox.x, rootBox.x + rootBox.width - (b.x + b.width));
      if (edge < 12 && edge > -1) f.add("body-text-viewport-edge", "P2", t, `Text ${Math.round(edge)}px from the screen edge.`, "Keep at least 16px side padding on phones.");
    }
  }

  // Type system as a whole.
  if (texts.length >= 4 && sizes.size) {
    const body = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    const largest = Math.max(...sizes.keys());
    if (largest / body < 1.25) f.add("flat-type-hierarchy", "P2", top, `Largest text ${largest}px vs body ${body}px (${(largest / body).toFixed(2)}×).`, "Give headings a clearly larger step (≥1.25× per level) or more weight.");
    if (sizes.size > 8) f.add("type-scale-sprawl", "P3", top, `${sizes.size} different font sizes (${[...sizes.keys()].sort((a, b) => a - b).join(", ")}).`, "Consolidate on the type scale (text styles).");
    if (families.size > 3) f.add("font-sprawl", "P3", top, `${families.size} font families (${[...families].join(", ")}).`, "Use one or two families.");
  }

  // ---------- kickers above headings (an AI-template tell) ----------
  for (const t of texts) {
    const parent = t.parent;
    if (!parent || !("children" in parent)) continue;
    const kids = (parent as FrameNode).children.filter((c) => isShown(c, top));
    const next = kids[kids.indexOf(t) + 1];
    if (!next || next.type !== "TEXT") continue;
    const a = segments(t)[0], b = segments(next)[0];
    if (!a || !b) continue;
    const tracked = a.textCase === "UPPER" || (a.letterSpacing.unit === "PERCENT" ? a.letterSpacing.value >= 5 : a.letterSpacing.value / a.fontSize >= 0.05);
    if (tracked && a.fontSize <= 14 && b.fontSize >= a.fontSize * 2 && t.characters.length <= 40)
      f.add("kicker-above-heading", "P3", t, `Small tracked label "${t.characters.slice(0, 30)}" right above a ${b.fontSize}px heading.`, "Let the heading carry itself; drop the eyebrow or fold it into the copy.", "slop");
  }

  // ---------- layout ----------
  for (const n of shown) {
    if (!isFrameLike(n)) continue;
    const frame = n as FrameNode;
    const kids = frame.children.filter((c) => isShown(c, top) && !("layoutPositioning" in c && c.layoutPositioning === "ABSOLUTE"));

    if (frame.layoutMode === "HORIZONTAL" && kids.length >= 2) {
      const boxes = kids.map((k) => box(k)).filter(Boolean) as Box[];
      const frameBox = box(frame);
      const widths = boxes.map((b) => b.width);
      const heights = boxes.map((b) => b.height);
      const similar = Math.max(...widths) / Math.max(1, Math.min(...widths)) <= 1.15 && Math.min(...widths) >= 120;
      if (similar && kids.every(isFrameLike)) {
        const hi = Math.max(...heights), lo = Math.min(...heights);
        if (hi - lo > 8 && (hi - lo) / hi > 0.05)
          f.add("row-imbalance", "P2", frame, `Cards in this row have different heights (${unique(heights).join(" / ")}px).`, "Make them fill the row height (items-stretch / Fill) so their edges line up.");
        else {
          // Same height: do the last elements (usually the actions) line up?
          const lasts = kids.map((k) => lastShown(k as FrameNode, top)).map((c) => (c ? box(c) : null));
          if (lasts.every(Boolean)) {
            const ys = lasts.map((b) => Math.round(b!.y));
            if (Math.max(...ys) - Math.min(...ys) > 4 && kids.every((k) => (k as FrameNode).children.length >= 3))
              f.add("misaligned-actions", "P2", frame, `The cards' last elements start at different heights (${unique(ys.map((y) => y - Math.round(frameBox?.y ?? 0))).join(" / ")}px).`, "Push the actions to the bottom (mt-auto / a spacer) so they align across the row.");
          }
        }
      }
      // Wide columns side by side: one much taller than the others leaves dead space.
      const rowW = frameBox?.width ?? 0;
      if (rowW > 0 && boxes.length <= 4 && boxes.every((b) => b.width >= rowW * 0.25)) {
        const hi = Math.max(...heights), lo = Math.min(...heights);
        if (hi > lo * 1.6 && hi - lo > 160 && !similar)
          f.add("column-imbalance", "P2", frame, `Columns are ${unique(heights).join(" / ")}px tall: the short one floats in empty space.`, "Rebalance the content, align the short column to the center, or stack them.");
      }
    }

    // Overlapping layers: text covered by an opaque sibling (free-positioned frames and absolute children).
    const free = frame.layoutMode === "NONE" ? frame.children.filter((c) => isShown(c, top)) : frame.children.filter((c) => isShown(c, top) && "layoutPositioning" in c && c.layoutPositioning === "ABSOLUTE");
    if (free.length) {
      const all = frame.children.filter((c) => isShown(c, top));
      for (const upper of free) {
        if (!opaque(upper)) continue;
        const ub = box(upper);
        if (!ub) continue;
        for (const lower of all.slice(0, all.indexOf(upper))) {
          for (const t of textsIn(lower)) {
            const tb = box(t);
            // Content scrolls out from under a fixed layer: covered only if it is covered at rest and fully scrolled.
            const covered = (b: Box) => intersection(b, ub) > 0.15 * b.width * b.height;
            const sm = fixedChildren(frame).includes(upper) ? scrollRange(frame) : 0;
            if (tb && covered(tb) && !(sm > 0 && !covered(shifted(tb, sm)))) {
              f.add("text-occlusion", "P1", t, `Covered by "${upper.name}".`, "Move the overlapping layer or the text so the text stays readable.");
              break;
            }
          }
        }
      }
    }

    // Spacing off the Tailwind scale (bound spacing variables are on the scale by definition).
    if (frame.layoutMode !== "NONE") {
      const bound = (frame.boundVariables ?? {}) as Record<string, unknown>;
      const values: [string, number][] = [
        ["gap", frame.itemSpacing],
        ["padding-top", frame.paddingTop],
        ["padding-right", frame.paddingRight],
        ["padding-bottom", frame.paddingBottom],
        ["padding-left", frame.paddingLeft],
      ];
      const keys: Record<string, string> = { gap: "itemSpacing", "padding-top": "paddingTop", "padding-right": "paddingRight", "padding-bottom": "paddingBottom", "padding-left": "paddingLeft" };
      const fb = box(frame);
      const atTop = !!fb && fixedLayers.some((c) => c.name === "Status bar") && Math.abs(fb.y - rootBox.y) < 1;
      const atBottom = !!fb && fixedLayers.some((c) => /^(Home indicator|Gesture handle)$/.test(c.name)) && Math.abs(fb.y + fb.height - (rootBox.y + rootBox.height)) < 1;
      const safeArea = (k: string) => (k === "padding-top" && atTop) || (k === "padding-bottom" && atBottom);
      const off = values.filter(([k, v]) => v > 0 && !bound[keys[k]!] && !SCALE.has(v) && !safeArea(k) && !(k === "gap" && frame.primaryAxisAlignItems === "SPACE_BETWEEN"));
      if (off.length) f.add("off-scale-spacing", "P3", frame, off.map(([k, v]) => `${k} ${v}px`).join(", ") + " off the spacing scale.", "Use Tailwind steps (4, 8, 12, 16, 20, 24, 32…).");
    }

    // Cards nested in cards.
    if (n.type !== "INSTANCE" && cardLike(frame)) {
      const fb = box(frame);
      const inner = fb && frame.findAll((c) => c.type !== "INSTANCE" && isFrameLike(c) && cardLike(c as FrameNode) && isShown(c, top)).find((c) => (box(c)?.width ?? 0) >= fb.width * 0.5);
      if (inner) f.add("nested-cards", "P3", inner, `Card inside the card "${frame.name}".`, "Flatten: separate with spacing, a divider or a tint instead of a second card.", "slop");
    }

    // A colored stripe down one side of a rounded box.
    if (typeof frame.cornerRadius === "number" && frame.cornerRadius >= 4 && "strokeLeftWeight" in frame) {
      const sides = [frame.strokeTopWeight, frame.strokeRightWeight, frame.strokeBottomWeight, frame.strokeLeftWeight];
      if (frame.strokes.some((s) => s.visible !== false) && sides.filter((w) => w > 0).length === 1 && Math.max(...sides) >= 2)
        f.add("side-tab", "P3", frame, "Accent border on one side of a rounded card.", "Use a full border, a tint or a leading icon instead.", "slop");
    }
  }

  // Glows: zero-offset colored shadows.
  for (const n of shown) {
    if (!("effects" in n)) continue;
    const glow = (n.effects as Effect[]).find((e) => e.visible !== false && e.type === "DROP_SHADOW" && e.offset.x === 0 && e.offset.y === 0 && e.radius >= 8 && chroma(e.color) > 0.25);
    if (glow) f.add("dark-glow", "P3", n, "Colored glow shadow (zero offset).", "Use a soft offset shadow for depth, or none.", "slop");
  }

  // ---------- touch targets (phones) ----------
  if (mobile) {
    for (const n of shown) {
      if (!interactive(n)) continue;
      const b = box(n);
      if (!b) continue;
      const min = Math.min(b.width, b.height);
      if (min < 44) f.add("touch-target", min < 24 ? "P1" : "P2", n, `Tap target ${Math.round(b.width)}×${Math.round(b.height)}px.`, "Make tap targets at least 44×44px (pad the hit area).");
    }
  }

  // ---------- safe areas (device screens: system bars drawn as fixed layers) ----------
  if (fixedLayers.length) {
    const bars = fixedLayers.filter(systemBar).map((c) => ({ node: c, b: box(c) })).filter((x) => x.b);
    const inFixed = (n: SceneNode) => fixedLayers.some((c) => c === n || isInside(n, c));
    for (const n of shown) {
      if (n === top || inFixed(n) || !(n.type === "TEXT" || interactive(n))) continue;
      const b = box(n);
      const bar = b && bars.find((x) => overlaps(x.node.name === "Status bar" ? b : shifted(b, scrollMax), x.b!));
      if (bar) f.add("safe-area", "P1", n, `Sits under the ${bar.node.name.toLowerCase()}.`, bar.node.name === "Status bar" ? "Start the content below the safe area: pt-(--safe-top) on the screen or the top bar." : "Keep the content above the safe area: pb-(--safe-bottom) on the bottom bar.");
    }
  }

  // ---------- images ----------
  let imagesChecked = 0;
  for (const n of shown) {
    if (n.getPluginData(PLACEHOLDER_KEY)) {
      f.add("broken-image", "P1", n, "Image failed to load; a gray placeholder is shown.", "Use another image.");
      continue;
    }
    if (!("fills" in n) || !Array.isArray(n.fills) || imagesChecked >= MAX_IMAGES) continue;
    const img = (n.fills as Paint[]).find((p): p is ImagePaint => p.type === "IMAGE" && p.visible !== false && !!p.imageHash);
    const b = box(n);
    if (!img || !b || b.width < 24 || b.height < 24) continue;
    imagesChecked++;
    const size = await figma.getImageByHash(img.imageHash!)?.getSizeAsync().catch(() => null);
    if (!size) continue;
    const need = img.scaleMode === "FIT" ? Math.min(b.width / size.width, b.height / size.height) : Math.max(b.width / size.width, b.height / size.height);
    if (need > 1.05 && img.scaleMode !== "TILE")
      f.add("low-res-image", need > 1.6 ? "P1" : "P2", n, `${size.width}×${size.height}px image shown at ${Math.round(b.width)}×${Math.round(b.height)}px (${need.toFixed(1)}× upscale, blurry).`, "Use a larger image (2× the frame for sharp exports).");
    const crop = size.width / size.height / (b.width / b.height);
    if (img.scaleMode === "FILL" && Math.max(crop, 1 / crop) > 2.2)
      f.add("heavy-crop", "P3", n, `Only about ${Math.round(100 / Math.max(crop, 1 / crop))}% of the photo is visible.`, "Pick an image whose shape fits the frame.");
  }

  const sections = ("children" in top ? (top as FrameNode).children : [])
    .filter((c) => isShown(c, top))
    .slice(0, 30)
    .map((c) => ({ id: c.id, name: c.name, y: Math.round(c.y), height: Math.round(c.height) }));
  return {
    root: { id: top.id, name: top.name, width: Math.round(rootBox.width), height: Math.round(rootBox.height) },
    sections,
    findings: f.list(),
    counts: f.counts(),
    checkedNodes: shown.length,
    note: "Deterministic checks on the Figma layout. They cannot judge hierarchy, balance, taste or whether images fit the content: look at screenshots for that, and treat a finding as a false positive when the design clearly intends it.",
  };
}

class Findings {
  private items: CheckFinding[] = [];
  private seen = new Set<string>();
  add(rule: string, severity: CheckFinding["severity"], node: BaseNode, detail: string, fix: string, kind: CheckFinding["kind"] = "quality") {
    const key = `${rule}:${node.id}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({ rule, severity, kind, nodeId: node.id, layer: node.name.slice(0, 60), detail, fix });
  }
  list() {
    const order = { P0: 0, P1: 1, P2: 2, P3: 3 };
    return this.items.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, MAX_FINDINGS);
  }
  counts() {
    const c = { P0: 0, P1: 0, P2: 0, P3: 0 };
    for (const i of this.items) c[i.severity]++;
    return c;
  }
}

// ---------- helpers ----------

function box(n: SceneNode | BaseNode): Box | null {
  return "absoluteBoundingBox" in n ? ((n as SceneNode).absoluteBoundingBox as Box | null) : null;
}

const unique = (xs: number[]) => [...new Set(xs.map((x) => Math.round(x)))];

/** How far `inner` reaches outside `outer`, in px. */
function outside(inner: Box, outer: Box): number {
  return Math.max(0, outer.x - inner.x, outer.y - inner.y, inner.x + inner.width - (outer.x + outer.width), inner.y + inner.height - (outer.y + outer.height));
}

function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const shownCache = new WeakMap<BaseNode, boolean>();
function isShown(n: BaseNode, root: BaseNode): boolean {
  if (n === root) return !("visible" in n) || (n as SceneNode).visible;
  const cached = shownCache.get(n);
  if (cached !== undefined) return cached;
  const self = !("visible" in n) || ((n as SceneNode).visible && ("opacity" in n ? (n as BlendMixin).opacity > 0.01 : true));
  const result = self && (!n.parent || n.parent.type === "PAGE" || isShown(n.parent, root));
  shownCache.set(n, result);
  return result;
}

const isFrameLike = (n: BaseNode): boolean => n.type === "FRAME" || n.type === "COMPONENT" || n.type === "INSTANCE";

function segments(t: TextNode) {
  return t.getStyledTextSegments(["fontSize", "fontWeight", "fontName", "fills", "lineHeight", "letterSpacing", "textCase"]);
}

function lineHeightPx(s: { fontSize: number; lineHeight: LineHeight } | undefined): number {
  if (!s) return 16;
  if (s.lineHeight.unit === "PIXELS") return s.lineHeight.value;
  if (s.lineHeight.unit === "PERCENT") return (s.lineHeight.value / 100) * s.fontSize;
  return s.fontSize * 1.2;
}

/** Fixed (non-scrolling) children of a frame: Figma keeps them last. */
function fixedChildren(frame: SceneNode): SceneNode[] {
  if (frame.type !== "FRAME" || !frame.numberOfFixedChildren) return [];
  return frame.children.slice(frame.children.length - frame.numberOfFixedChildren);
}

/** How far a vertically scrolling frame's content can move up (0 when it does not scroll). */
function scrollRange(frame: SceneNode): number {
  if (frame.type !== "FRAME" || frame.overflowDirection === "NONE" || frame.overflowDirection === "HORIZONTAL") return 0;
  const fb = box(frame);
  const fixed = fixedChildren(frame);
  const bottoms = frame.children.filter((c) => c.visible && !fixed.includes(c)).map((c) => box(c)).filter((b): b is Box => !!b).map((b) => b.y + b.height);
  return fb && bottoms.length ? Math.max(0, Math.max(...bottoms) - (fb.y + fb.height)) : 0;
}

const shifted = (b: Box, dy: number): Box => ({ ...b, y: b.y - dy });

/** Like outside(), but a frame that scrolls along an axis reveals what lies beyond it on that axis. */
function outsideUnscrolled(inner: Box, outer: Box, clip: FrameNode): number {
  const dir = clip.overflowDirection;
  const v = dir === "VERTICAL" || dir === "BOTH" ? 0 : Math.max(0, outer.y - inner.y, inner.y + inner.height - (outer.y + outer.height));
  const h = dir === "HORIZONTAL" || dir === "BOTH" ? 0 : Math.max(0, outer.x - inner.x, inner.x + inner.width - (outer.x + outer.width));
  return Math.max(v, h);
}

function clippingAncestor(n: SceneNode, root: SceneNode): FrameNode | null {
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) {
    if (isFrameLike(p) && (p as FrameNode).clipsContent) return p as FrameNode;
    if (p === root) break;
  }
  return null;
}

function lastShown(frame: FrameNode, root: SceneNode): SceneNode | null {
  const kids = frame.children.filter((c) => isShown(c, root));
  return kids[kids.length - 1] ?? null;
}

function textsIn(n: SceneNode): TextNode[] {
  if (n.type === "TEXT") return [n];
  return "findAllWithCriteria" in n ? (n as FrameNode).findAllWithCriteria({ types: ["TEXT"] }) : [];
}

function visiblePaints(n: BaseNode): Paint[] {
  return "fills" in n && Array.isArray((n as GeometryMixin).fills) ? ((n as GeometryMixin).fills as Paint[]).filter((p) => p.visible !== false && (p.opacity ?? 1) > 0.01) : [];
}

function opaque(n: SceneNode): boolean {
  return visiblePaints(n).some((p) => (p.type === "SOLID" && (p.opacity ?? 1) > 0.85) || p.type === "IMAGE") && ("opacity" in n ? n.opacity > 0.85 : true);
}

function cardLike(f: FrameNode): boolean {
  const radius = typeof f.cornerRadius === "number" ? f.cornerRadius : f.topLeftRadius;
  const edged = f.strokes.some((s) => s.visible !== false) || f.effects.some((e) => e.visible !== false && e.type === "DROP_SHADOW");
  return radius >= 6 && edged && f.width >= 120 && f.height >= 80;
}

function isInteractive(n: SceneNode, componentNames: Map<SceneNode, string>): boolean {
  if (n.type === "TEXT") return false;
  if (n.getPluginData(LINK_KEY) || ("reactions" in n && n.reactions.length > 0)) return true;
  const name = n.type === "INSTANCE" ? componentNames.get(n) ?? "" : n.name;
  return /^(button|icon ?button|checkbox|switch|toggle|radio|tab)\b/i.test(name);
}

function opacityChain(n: SceneNode, root: SceneNode): number {
  let o = 1;
  for (let p: BaseNode | null = n; p && p.type !== "PAGE"; p = p.parent) {
    if ("opacity" in p) o *= (p as BlendMixin).opacity;
    if (p === root) break;
  }
  return o;
}

/** What is painted behind a node: walk up to the first ancestor with an opaque paint, compositing translucent ones. */
function background(n: SceneNode, root: SceneNode): { kind: "solid"; color: RGB3 } | { kind: "image" } | { kind: "unknown" } {
  const layers: { color: RGB3; alpha: number }[] = [];
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) {
    const paints = visiblePaints(p).reverse(); // topmost first
    for (const paint of paints) {
      if (paint.type === "IMAGE" || paint.type === "VIDEO") return layers.length && layers.some((l) => l.alpha > 0.85) ? solidOf(layers) : { kind: "image" };
      if (paint.type === "SOLID") {
        const alpha = (paint.opacity ?? 1) * ("opacity" in p ? (p as BlendMixin).opacity : 1);
        layers.push({ color: paint.color, alpha });
        if (alpha >= 0.99) return solidOf(layers);
      } else if ("gradientStops" in paint) {
        // Judge against the gradient's middle stop: a fair stand-in for most text placements.
        const stops = paint.gradientStops;
        const mid = stops[Math.floor(stops.length / 2)]!;
        layers.push({ color: mid.color, alpha: mid.color.a * (paint.opacity ?? 1) });
        if (mid.color.a * (paint.opacity ?? 1) >= 0.99) return solidOf(layers);
      }
    }
    if (p === root) break;
  }
  // Nothing opaque: the canvas behind a frame is effectively white in exports.
  layers.push({ color: { r: 1, g: 1, b: 1 }, alpha: 1 });
  return solidOf(layers);
}

function solidOf(layers: { color: RGB3; alpha: number }[]): { kind: "solid"; color: RGB3 } {
  // layers[0] is the closest (topmost); composite from the bottom up.
  let c: RGB3 = { r: 1, g: 1, b: 1 };
  for (const l of [...layers].reverse()) c = mix(l.color, c, l.alpha);
  return { kind: "solid", color: c };
}

const mix = (fg: RGB3, bg: RGB3, a: number): RGB3 => ({ r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) });

function luminance(c: RGB3): number {
  const ch = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}

function contrast(a: RGB3, b: RGB3): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

function chroma(c: RGB3): number {
  return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
}

function hex(c: RGB3): string {
  const ch = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}`;
}

function isInside(node: BaseNode, ancestor: BaseNode): boolean {
  for (let p = node.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width - 1 && a.x + a.width > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1;
}
