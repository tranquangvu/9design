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
/** Findings sent back, most severe first: each one costs the model tokens, and the first few matter most. */
const MAX_FINDINGS = 20;
const MAX_IMAGES = 80;
const SCALE = new Set(Object.values(TAILWIND_SPACING));
const SYSTEM_BAR = /^(Status bar|Home indicator|Gesture handle)$/;
const BOTTOM_BAR = /^(Home indicator|Gesture handle)$/;

type RGB3 = { r: number; g: number; b: number };
type Box = { x: number; y: number; width: number; height: number };

/** What every check needs: the checked tree, its visible layers and where findings go. */
interface Check {
  top: SceneNode;
  rootBox: Box;
  scene: Scene;
  /** Visible layers of the tree (capped at MAX_NODES), in document order. */
  shown: SceneNode[];
  /** Visible text layers with non-blank text. */
  texts: TextNode[];
  /** Phone-sized root: touch targets and screen-edge margins apply. */
  mobile: boolean;
  /** Fixed layers of a device screen (system bars, tab bar) and how far its content scrolls under them. */
  fixedLayers: SceneNode[];
  scrollMax: number;
  interactive: (n: SceneNode) => boolean;
  /**
   * A paint's color. A paint bound to a variable resolves in the mode being measured, so the same
   * tree can be checked in the theme's other mode without touching the document.
   */
  color: (p: SolidPaint) => RGB3;
  f: Findings;
}

/**
 * Color variables by id, with their value per mode: enough to resolve a bound paint in any mode.
 * One lookup for the whole check (a design system has hundreds of variables).
 */
type ColorModes = Map<string, { collection: string; values: Map<string, RGB3> }>;

async function colorModes(): Promise<ColorModes> {
  const out: ColorModes = new Map();
  for (const v of await figma.variables.getLocalVariablesAsync("COLOR")) {
    const values = new Map<string, RGB3>();
    for (const [modeId, value] of Object.entries(v.valuesByMode))
      if (value && typeof value === "object" && "r" in value) values.set(modeId, value as RGB3);
    if (values.size) out.set(v.id, { collection: v.variableCollectionId, values });
  }
  return out;
}

/**
 * Resolves a paint bound to a variable in the mode each collection is set to here. Figma already
 * returns the resolved color when the paint is read, so this agrees with it; it is what lets the
 * same tree be measured in another mode without touching the document.
 */
const resolver =
  (vars: ColorModes, target: Map<string, string>) =>
  (p: SolidPaint): RGB3 => {
    const alias = p.boundVariables?.color;
    if (!alias) return p.color;
    const v = vars.get(alias.id);
    const modeId = v && target.get(v.collection);
    return (modeId && v!.values.get(modeId)) || p.color;
  };

/**
 * The modes the checked tree resolves its colors in, and the other mode of the theme: what the
 * design also has to work in. The other one is the first collection with two or more color modes
 * (9design writes one, with Light and Dark) and in it the first mode the tree is not already in.
 */
async function themeModes(
  node: SceneNode,
  vars: ColorModes,
): Promise<{ current: Map<string, string>; other: { name: string; target: Map<string, string> } | null }> {
  const current = new Map<string, string>();
  if (!vars.size) return { current, other: null };
  const used = new Set([...vars.values()].map((v) => v.collection));
  const resolved = "resolvedVariableModes" in node ? node.resolvedVariableModes : {};
  let other: { name: string; modeId: string; collection: string } | null = null;
  for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
    if (!used.has(c.id)) continue;
    const mode = resolved[c.id] ?? c.defaultModeId;
    current.set(c.id, mode);
    if (!other && c.modes.length > 1) {
      const next = c.modes.find((m) => m.modeId !== mode);
      if (next) other = { name: next.name, modeId: next.modeId, collection: c.id };
    }
  }
  return {
    current,
    other: other ? { name: other.name, target: new Map(current).set(other.collection, other.modeId) } : null,
  };
}

export async function checkDesign({ nodeId }: CheckDesignInput): Promise<CheckResult> {
  const id = nodeId ?? getLastRenderedId() ?? figma.currentPage.selection[0]?.id;
  if (!id) throw new Error("Nothing to check: pass nodeId or select a frame.");
  const root = await figma.getNodeByIdAsync(id);
  if (!root || !("absoluteBoundingBox" in root)) throw new Error(`Node ${id} cannot be checked.`);
  const top = root as SceneNode;
  const rootBox = box(top);
  if (!rootBox) throw new Error(`Node ${id} has no bounds.`);

  const scene = new Scene(top);
  active = scene;
  try {
    return await runChecks(top, rootBox, scene);
  } finally {
    if (active === scene) active = null;
  }
}

async function runChecks(top: SceneNode, rootBox: Box, scene: Scene): Promise<CheckResult> {
  const all: SceneNode[] = [top, ...("findAll" in top ? (top as FrameNode).findAll(() => true) : [])].slice(
    0,
    MAX_NODES,
  );
  const shown = all.filter((n) => scene.isShown(n));
  // dynamic-page forbids the sync mainComponent getter; resolve instance names up front (in parallel: read-only).
  const instances = shown.filter((n): n is InstanceNode => n.type === "INSTANCE");
  const mains = await Promise.all(instances.map((n) => n.getMainComponentAsync().catch(() => null)));
  const componentNames = new Map<SceneNode, string>();
  instances.forEach((n, i) => {
    const main = mains[i];
    componentNames.set(n, main?.parent?.type === "COMPONENT_SET" ? main.parent.name : (main?.name ?? ""));
  });

  const vars = await colorModes();
  const modes = await themeModes(top, vars);

  // Device screens: fixed layers (system bars, tab bar) stay put while the content scrolls under them.
  const screen = top.type === "FRAME" ? (top as FrameNode) : null;
  const c: Check = {
    top,
    rootBox,
    scene,
    shown,
    texts: shown.filter((n): n is TextNode => n.type === "TEXT" && n.characters.trim().length > 0),
    mobile: rootBox.width <= 480,
    fixedLayers: screen ? fixedChildren(screen) : [],
    scrollMax: screen ? scrollRange(screen) : 0,
    interactive: (n) => isInteractive(n, componentNames),
    color: resolver(vars, modes.current),
    f: new Findings(),
  };

  // The order of the checks is the order of equally severe findings in the result.
  for (const t of c.texts) checkText(c, t);
  checkTypeSystem(c);
  checkKickers(c);
  for (const n of shown) if (isFrameLike(n)) checkFrame(c, n);
  checkGlows(c);
  checkGradients(c);
  checkReadingOrder(c);
  checkNonTextContrast(c);
  checkControlNames(c);
  checkColorOnlyLinks(c);
  if (c.mobile) checkTouchTargets(c);
  if (c.fixedLayers.length) checkSafeAreas(c);
  await checkImages(c);

  // The theme's other mode. Every design 9design writes is bound to Light and Dark, and a reviewer
  // only ever sees one of them: a label bound to a surface token, or left a hard-coded color, reads
  // fine here and disappears there. The colors resolve in the other mode and the text checks run
  // again; only what goes wrong there alone is added, so nothing is reported twice.
  const other = modes.other;
  const night = other ? { ...c, color: resolver(vars, other.target), f: new Findings() } : null;
  if (night) for (const t of night.texts) checkText(night, t);
  const otherFindings = (night?.f.list() ?? []).filter((x) => !c.f.has(x)).map((x) => ({ ...x, mode: other!.name }));

  const sections = ("children" in top ? (top as FrameNode).children : [])
    .filter((n) => scene.isShown(n))
    .slice(0, 30)
    .map((n) => ({ id: n.id, name: n.name, y: Math.round(n.y), height: Math.round(n.height) }));
  // Most severe first across both modes (a stable sort keeps the check order within a severity), so
  // P3 findings only make the cut when there is room left; counts still cover every finding.
  const every = sortBySeverity([...c.f.list(), ...otherFindings]);
  const left = every.length - MAX_FINDINGS;
  return {
    root: { id: top.id, name: top.name, width: Math.round(rootBox.width), height: Math.round(rootBox.height) },
    sections,
    findings: every.slice(0, MAX_FINDINGS),
    counts: countOf(every),
    checkedNodes: shown.length,
    ...(other ? { otherMode: other.name } : {}),
    note: `Deterministic checks on the Figma layout. They cannot judge hierarchy, balance, taste or whether images fit the content: look at screenshots for that, and treat a finding as a false positive when the design clearly intends it.${left > 0 ? ` ${left} less severe finding${left === 1 ? " was" : "s were"} left out (counts has them all): fix these and check again.` : ""}${other ? ` A finding with mode "${other.name}" is wrong only in that variable mode: fix it by binding the layer to a token that suits its use, not by changing the color.` : ""}`,
  };
}

// ---------- text ----------

/** Overflow, legibility, contrast and screen-edge margin of one text layer. */
function checkText({ top, rootBox, scene, mobile, color, f }: Check, t: TextNode) {
  const b = box(t);
  if (!b) return;
  const segs = scene.segments(t);
  const size = Math.max(...segs.map((s) => s.fontSize));
  const minSize = Math.min(...segs.map((s) => s.fontSize));
  const lh = lineHeightPx(segs[0]);
  const lines = Math.max(1, Math.round(b.height / lh));

  // Overflow: cut off by a clipping ancestor, or spilling out of its parent.
  const clip = clippingAncestor(t, top);
  const clipBox = clip && box(clip);
  const clipped = clipBox ? outsideUnscrolled(b, clipBox, clip!) : 0;
  if (clipped > 1)
    f.add(
      "text-overflow",
      "P1",
      t,
      `Text is cut off by "${clip!.name}" (${Math.round(clipped)}px outside).`,
      "Let the container grow (hug), shorten the copy or reduce the size.",
    );
  else {
    const parent = t.parent && "absoluteBoundingBox" in t.parent ? box(t.parent as SceneNode) : null;
    if (parent && t.parent !== top && outside(b, parent) > 2)
      f.add(
        "text-overflow",
        "P2",
        t,
        `Text spills ${Math.round(outside(b, parent))}px out of "${t.parent!.name}".`,
        "Make the text fill its container width or let the container hug its content.",
      );
  }

  // Legibility.
  if (minSize < 12)
    f.add(
      "tiny-text",
      minSize < 10 ? "P1" : "P2",
      t,
      `${minSize}px text.`,
      "Use at least 12px (14–16px for body copy).",
    );
  if (lines >= 2 && size <= 20) {
    const ratio = lh / size;
    if (ratio < 1.3)
      f.add(
        "tight-leading",
        "P2",
        t,
        `Line height ${Math.round(lh)}px on ${size}px text (${ratio.toFixed(2)}×) across ${lines} lines.`,
        "Use 1.4–1.7× for multi-line body text.",
      );
    const perLine = t.characters.length / (lines - 0.4);
    if (perLine > 90)
      f.add(
        "line-length",
        "P2",
        t,
        `About ${Math.round(perLine)} characters per line.`,
        "Keep body copy around 45–75 characters per line: narrow the text column.",
      );
  }
  if (segs.some((s) => s.textCase === "UPPER") && t.characters.length > 80)
    f.add(
      "all-caps-body",
      "P2",
      t,
      `${t.characters.length} characters set in uppercase.`,
      "Reserve uppercase for short labels.",
    );

  // Contrast against what is painted behind the text.
  const bg = background(t, top, color);
  for (const s of segs) {
    const paint = s.fills.find((p) => p.visible !== false);
    if (!paint) continue;
    if (
      paint.type === "GRADIENT_LINEAR" ||
      paint.type === "GRADIENT_RADIAL" ||
      paint.type === "GRADIENT_ANGULAR" ||
      paint.type === "GRADIENT_DIAMOND"
    ) {
      f.add(
        "gradient-text",
        "P2",
        t,
        "Gradient-filled text.",
        "Use a solid text color from the design system; let size and weight carry the emphasis.",
        "slop",
      );
      continue;
    }
    if (paint.type !== "SOLID" || bg.kind !== "solid") continue;
    const alpha = (paint.opacity ?? 1) * opacityChain(t, top);
    const fg = mix(color(paint), bg.color, alpha);
    const ratio = contrast(fg, bg.color);
    const large = s.fontSize >= 24 || (s.fontSize >= 18.5 && s.fontWeight >= 700);
    const need = large ? 3 : 4.5;
    if (ratio < need) {
      f.add(
        "low-contrast",
        ratio < need - 1.5 ? "P1" : "P2",
        t,
        `Contrast ${ratio.toFixed(2)}:1 (needs ${need}:1) for ${s.fontSize}px text on ${hex(bg.color)}.`,
        "Darken/lighten the text or the background (WCAG AA).",
        "a11y",
      );
      break;
    }
  }
  if (bg.kind === "image" && size < 24)
    f.add(
      "text-on-image",
      "P3",
      t,
      "Text sits directly on a photo; contrast depends on the image.",
      "Add a scrim (gradient or solid overlay) behind the text, or move it off the photo.",
    );

  // Phone frames: text must keep a margin from the screen edge.
  if (mobile && b.width > 40) {
    const edge = Math.min(b.x - rootBox.x, rootBox.x + rootBox.width - (b.x + b.width));
    if (edge < 12 && edge > -1)
      f.add(
        "body-text-viewport-edge",
        "P2",
        t,
        `Text ${Math.round(edge)}px from the screen edge.`,
        "Keep at least 16px side padding on phones.",
      );
  }
}

/** The type system as a whole: hierarchy, number of sizes and families. */
function checkTypeSystem({ top, scene, texts, f }: Check) {
  const sizes = new Map<number, number>(); // font size → characters
  const families = new Set<string>();
  for (const t of texts) {
    if (!box(t)) continue;
    for (const s of scene.segments(t)) {
      sizes.set(s.fontSize, (sizes.get(s.fontSize) ?? 0) + s.characters.length);
      families.add(s.fontName.family);
    }
  }
  if (texts.length < 4 || !sizes.size) return;

  const body = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const largest = Math.max(...sizes.keys());
  if (largest / body < 1.25)
    f.add(
      "flat-type-hierarchy",
      "P2",
      top,
      `Largest text ${largest}px vs body ${body}px (${(largest / body).toFixed(2)}×).`,
      "Give headings a clearly larger step (≥1.25× per level) or more weight.",
    );
  if (sizes.size > 8)
    f.add(
      "type-scale-sprawl",
      "P3",
      top,
      `${sizes.size} different font sizes (${[...sizes.keys()].sort((a, b) => a - b).join(", ")}).`,
      "Consolidate on the type scale (text styles).",
    );
  if (families.size > 3)
    f.add(
      "font-sprawl",
      "P3",
      top,
      `${families.size} font families (${[...families].join(", ")}).`,
      "Use one or two families.",
    );
}

/** Small tracked labels right above a heading (an AI-template tell). */
function checkKickers({ scene, texts, f }: Check) {
  for (const t of texts) {
    const parent = t.parent;
    if (!parent || !("children" in parent)) continue;
    const kids = scene.shownChildren(parent as FrameNode);
    const next = kids[kids.indexOf(t) + 1];
    if (!next || next.type !== "TEXT") continue;
    const a = scene.segments(t)[0];
    const b = scene.segments(next)[0];
    if (!a || !b) continue;
    const tracked =
      a.textCase === "UPPER" ||
      (a.letterSpacing.unit === "PERCENT" ? a.letterSpacing.value >= 5 : a.letterSpacing.value / a.fontSize >= 0.05);
    if (tracked && a.fontSize <= 14 && b.fontSize >= a.fontSize * 2 && t.characters.length <= 40)
      f.add(
        "kicker-above-heading",
        "P3",
        t,
        `Small tracked label "${t.characters.slice(0, 30)}" right above a ${b.fontSize}px heading.`,
        "Let the heading carry itself; drop the eyebrow or fold it into the copy.",
        "slop",
      );
  }
}

// ---------- layout ----------

/** Layout checks on one frame-like layer: rows, occlusion, spacing scale, nested cards, side tabs. */
function checkFrame(c: Check, n: SceneNode) {
  // Frames, components and instances share the frame API read here.
  const frame = n as FrameNode;
  const kids = c.scene.shownChildren(frame);
  const flow = kids.filter((k) => !("layoutPositioning" in k && k.layoutPositioning === "ABSOLUTE"));
  if (frame.layoutMode === "HORIZONTAL" && flow.length >= 2) checkRow(c, frame, flow);
  checkOcclusion(c, frame, kids);
  if (frame.layoutMode !== "NONE") checkSpacing(c, frame);
  if (n.type !== "INSTANCE" && cardLike(frame)) checkNestedCards(c, frame);
  checkSideTab(c, frame);
}

/** Cards side by side: equal heights, aligned actions, balanced columns. */
function checkRow({ scene, f }: Check, frame: FrameNode, kids: SceneNode[]) {
  const boxes = kids.map((k) => box(k)).filter(Boolean) as Box[];
  const frameBox = box(frame);
  const widths = boxes.map((b) => b.width);
  const heights = boxes.map((b) => b.height);
  const similar = Math.max(...widths) / Math.max(1, Math.min(...widths)) <= 1.15 && Math.min(...widths) >= 120;
  if (similar && kids.every(isFrameLike)) {
    const hi = Math.max(...heights);
    const lo = Math.min(...heights);
    if (hi - lo > 8 && (hi - lo) / hi > 0.05)
      f.add(
        "row-imbalance",
        "P2",
        frame,
        `Cards in this row have different heights (${unique(heights).join(" / ")}px).`,
        "Make them fill the row height (items-stretch / Fill) so their edges line up.",
      );
    else {
      // Same height: do the last elements (usually the actions) line up?
      const lasts = kids
        .map((k) => {
          const shown = scene.shownChildren(k as FrameNode);
          return shown[shown.length - 1];
        })
        .map((n) => (n ? box(n) : null));
      if (lasts.every(Boolean)) {
        const ys = lasts.map((b) => Math.round(b!.y));
        if (Math.max(...ys) - Math.min(...ys) > 4 && kids.every((k) => (k as FrameNode).children.length >= 3))
          f.add(
            "misaligned-actions",
            "P2",
            frame,
            `The cards' last elements start at different heights (${unique(ys.map((y) => y - Math.round(frameBox?.y ?? 0))).join(" / ")}px).`,
            "Push the actions to the bottom (mt-auto / a spacer) so they align across the row.",
          );
      }
    }
  }
  // Wide columns side by side: one much taller than the others leaves dead space.
  const rowW = frameBox?.width ?? 0;
  if (rowW > 0 && boxes.length <= 4 && boxes.every((b) => b.width >= rowW * 0.25)) {
    const hi = Math.max(...heights);
    const lo = Math.min(...heights);
    if (hi > lo * 1.6 && hi - lo > 160 && !similar)
      f.add(
        "column-imbalance",
        "P2",
        frame,
        `Columns are ${unique(heights).join(" / ")}px tall: the short one floats in empty space.`,
        "Rebalance the content, align the short column to the center, or stack them.",
      );
  }
}

/** Text covered by an opaque sibling drawn above it (free-positioned frames and absolute children). */
function checkOcclusion({ f }: Check, frame: FrameNode, kids: SceneNode[]) {
  const free =
    frame.layoutMode === "NONE"
      ? kids
      : kids.filter((k) => "layoutPositioning" in k && k.layoutPositioning === "ABSOLUTE");
  if (!free.length) return;

  const fixed = fixedChildren(frame);
  const scroll = fixed.length ? scrollRange(frame) : 0;
  for (const upper of free) {
    if (!opaque(upper)) continue;
    const ub = box(upper);
    if (!ub) continue;
    const covered = (b: Box) => intersection(b, ub) > 0.15 * b.width * b.height;
    // Content scrolls out from under a fixed layer: covered only if it is covered at rest and fully scrolled.
    const sm = fixed.includes(upper) ? scroll : 0;
    for (const lower of kids.slice(0, kids.indexOf(upper))) {
      for (const t of textsIn(lower)) {
        const tb = box(t);
        if (tb && covered(tb) && !(sm > 0 && !covered(shifted(tb, sm)))) {
          f.add(
            "text-occlusion",
            "P1",
            t,
            `Covered by "${upper.name}".`,
            "Move the overlapping layer or the text so the text stays readable.",
          );
          break;
        }
      }
    }
  }
}

type SpacingField =
  "itemSpacing" | "gridRowGap" | "gridColumnGap" | "paddingTop" | "paddingRight" | "paddingBottom" | "paddingLeft";

const PADDING_FIELDS: [label: string, field: SpacingField][] = [
  ["padding-top", "paddingTop"],
  ["padding-right", "paddingRight"],
  ["padding-bottom", "paddingBottom"],
  ["padding-left", "paddingLeft"],
];

/** A grid frame spaces its children with the two grid gaps, not with itemSpacing. */
const spacingFields = (frame: FrameNode): [label: string, field: SpacingField][] =>
  frame.layoutMode === "GRID"
    ? [["row gap", "gridRowGap"], ["column gap", "gridColumnGap"], ...PADDING_FIELDS]
    : [["gap", "itemSpacing"], ...PADDING_FIELDS];

/** Auto-layout spacing off the Tailwind scale (bound spacing variables are on the scale by definition). */
function checkSpacing({ rootBox, fixedLayers, f }: Check, frame: FrameNode) {
  const bound = (frame.boundVariables ?? {}) as Record<string, unknown>;
  const fb = box(frame);
  // Safe-area padding under a system bar is the device's measure, not a spacing step.
  const atTop = !!fb && fixedLayers.some((l) => l.name === "Status bar") && Math.abs(fb.y - rootBox.y) < 1;
  const atBottom =
    !!fb &&
    fixedLayers.some((l) => BOTTOM_BAR.test(l.name)) &&
    Math.abs(fb.y + fb.height - (rootBox.y + rootBox.height)) < 1;
  const safeArea = (k: string) => (k === "padding-top" && atTop) || (k === "padding-bottom" && atBottom);
  const off = spacingFields(frame)
    .map(([k, field]) => [k, field, frame[field]] as const)
    .filter(
      ([k, field, v]) =>
        v > 0 &&
        !bound[field] &&
        !SCALE.has(v) &&
        !safeArea(k) &&
        !(k === "gap" && frame.primaryAxisAlignItems === "SPACE_BETWEEN"),
    );
  if (off.length)
    f.add(
      "off-scale-spacing",
      "P3",
      frame,
      off.map(([k, , v]) => `${k} ${v}px`).join(", ") + " off the spacing scale.",
      "Use Tailwind steps (4, 8, 12, 16, 20, 24, 32…).",
    );
}

/** A card inside a card (at least half as wide). */
function checkNestedCards({ scene, f }: Check, frame: FrameNode) {
  const fb = box(frame);
  if (!fb) return;
  const inner = frame
    .findAll((n) => n.type !== "INSTANCE" && isFrameLike(n) && cardLike(n as FrameNode) && scene.isShown(n))
    .find((n) => (box(n)?.width ?? 0) >= fb.width * 0.5);
  if (inner)
    f.add(
      "nested-cards",
      "P3",
      inner,
      `Card inside the card "${frame.name}".`,
      "Flatten: separate with spacing, a divider or a tint instead of a second card.",
      "slop",
    );
}

/** A colored stripe down one side of a rounded box. */
function checkSideTab({ f }: Check, frame: FrameNode) {
  if (typeof frame.cornerRadius !== "number" || frame.cornerRadius < 4 || !("strokeLeftWeight" in frame)) return;
  const sides = [frame.strokeTopWeight, frame.strokeRightWeight, frame.strokeBottomWeight, frame.strokeLeftWeight];
  if (
    frame.strokes.some((s) => s.visible !== false) &&
    sides.filter((w) => w > 0).length === 1 &&
    Math.max(...sides) >= 2
  )
    f.add(
      "side-tab",
      "P3",
      frame,
      "Accent border on one side of a rounded card.",
      "Use a full border, a tint or a leading icon instead.",
      "slop",
    );
}

/** Glows: zero-offset colored shadows. */
function checkGlows({ shown, f }: Check) {
  for (const n of shown) {
    if (!("effects" in n)) continue;
    const glow = (n.effects as Effect[]).find(
      (e) =>
        e.visible !== false &&
        e.type === "DROP_SHADOW" &&
        e.offset.x === 0 &&
        e.offset.y === 0 &&
        e.radius >= 8 &&
        chroma(e.color) > 0.25,
    );
    if (glow)
      f.add(
        "dark-glow",
        "P3",
        n,
        "Colored glow shadow (zero offset).",
        "Use a soft offset shadow for depth, or none.",
        "slop",
      );
  }
}

/** A visible gradient with color in it; a neutral scrim (black to clear over a photo) does not count. */
function colorfulGradient(n: SceneNode): boolean {
  if (!("fills" in n) || !Array.isArray(n.fills)) return false;
  return (n.fills as Paint[]).some(
    (p) =>
      p.visible !== false &&
      p.type.startsWith("GRADIENT_") &&
      (p as GradientPaint).gradientStops.some((s) => s.color.a > 0.1 && chroma(s.color) > 0.15),
  );
}

/**
 * Gradients are the loudest tell of a generated design: on text, on buttons, and on section after
 * section. One soft gradient as light or atmosphere is fine; the rest should be the system's solid
 * colors.
 */
function checkGradients({ top, shown, interactive, f }: Check) {
  const layers = shown.filter(colorfulGradient);
  // Gradient text is reported with the other text checks.
  for (const n of layers) {
    if (n.type !== "TEXT" && interactive(n))
      f.add(
        "gradient-control",
        "P2",
        n,
        "Control filled with a gradient.",
        "Give buttons and controls a solid fill from the design system (primary token).",
        "slop",
      );
  }
  if (layers.length > 2)
    f.add(
      "gradient-overuse",
      layers.length > 5 ? "P1" : "P2",
      top,
      `${layers.length} layers use colorful gradients (${layers
        .slice(0, 4)
        .map((n) => `"${n.name.slice(0, 30)}"`)
        .join(", ")}${layers.length > 4 ? ", …" : ""}).`,
      "Keep at most one or two gradients as light or atmosphere (a glow behind the product, a sky behind a photo); make cards, sections, buttons and text solid colors from the design system.",
      "slop",
    );
}

// ---------- phones ----------

function checkTouchTargets({ shown, interactive, f }: Check) {
  for (const n of shown) {
    if (!interactive(n)) continue;
    const b = box(n);
    if (!b) continue;
    const min = Math.min(b.width, b.height);
    if (min < 44)
      f.add(
        "touch-target",
        min < 24 ? "P1" : "P2",
        n,
        `Tap target ${Math.round(b.width)}×${Math.round(b.height)}px.`,
        "Make tap targets at least 44×44px (pad the hit area).",
        "a11y",
      );
  }
}

/** Device screens: text and controls must not sit under the system bars (drawn as fixed layers). */
function checkSafeAreas({ top, shown, fixedLayers, scrollMax, interactive, f }: Check) {
  const bars = fixedLayers
    .filter((n) => SYSTEM_BAR.test(n.name))
    .map((n) => ({ node: n, b: box(n) }))
    .filter((x) => x.b);
  const inFixed = (n: SceneNode) => fixedLayers.some((l) => l === n || isInside(n, l));
  for (const n of shown) {
    if (n === top || inFixed(n) || !(n.type === "TEXT" || interactive(n))) continue;
    const b = box(n);
    const bar = b && bars.find((x) => overlaps(x.node.name === "Status bar" ? b : shifted(b, scrollMax), x.b!));
    if (bar)
      f.add(
        "safe-area",
        "P1",
        n,
        `Sits under the ${bar.node.name.toLowerCase()}.`,
        bar.node.name === "Status bar"
          ? "Start the content below the safe area: pt-(--safe-top) on the screen or the top bar."
          : "Keep the content above the safe area: pb-(--safe-bottom) on the bottom bar.",
      );
  }
}

// ---------- images ----------

type ImageEntry = { node: SceneNode; broken: true } | { node: SceneNode; broken: false; img: ImagePaint; b: Box };

/** Broken, upscaled and heavily cropped images. */
async function checkImages({ shown, f }: Check) {
  const entries: ImageEntry[] = [];
  let images = 0;
  for (const n of shown) {
    if (n.getPluginData(PLACEHOLDER_KEY)) {
      entries.push({ node: n, broken: true });
      continue;
    }
    if (!("fills" in n) || !Array.isArray(n.fills) || images >= MAX_IMAGES) continue;
    const img = (n.fills as Paint[]).find(
      (p): p is ImagePaint => p.type === "IMAGE" && p.visible !== false && !!p.imageHash,
    );
    const b = box(n);
    if (!img || !b || b.width < 24 || b.height < 24) continue;
    images++;
    entries.push({ node: n, broken: false, img, b });
  }
  // One round trip per image: read the sizes together, then report in layer order.
  const sizes = await Promise.all(
    entries.map(async (e) =>
      e.broken
        ? null
        : ((await figma
            .getImageByHash(e.img.imageHash!)
            ?.getSizeAsync()
            .catch(() => null)) ?? null),
    ),
  );

  entries.forEach((e, i) => {
    if (e.broken) {
      f.add("broken-image", "P1", e.node, "Image failed to load; a gray placeholder is shown.", "Use another image.");
      return;
    }
    const size = sizes[i];
    if (!size) return;
    const { node: n, img, b } = e;
    const need =
      img.scaleMode === "FIT"
        ? Math.min(b.width / size.width, b.height / size.height)
        : Math.max(b.width / size.width, b.height / size.height);
    if (need > 1.05 && img.scaleMode !== "TILE")
      f.add(
        "low-res-image",
        need > 1.6 ? "P1" : "P2",
        n,
        `${size.width}×${size.height}px image shown at ${Math.round(b.width)}×${Math.round(b.height)}px (${need.toFixed(1)}× upscale, blurry).`,
        "Use a larger image (2× the frame for sharp exports).",
      );
    const crop = size.width / size.height / (b.width / b.height);
    if (img.scaleMode === "FILL" && Math.max(crop, 1 / crop) > 2.2)
      f.add(
        "heavy-crop",
        "P3",
        n,
        `Only about ${Math.round(100 / Math.max(crop, 1 / crop))}% of the photo is visible.`,
        "Pick an image whose shape fits the frame.",
      );
  });
}

const SEGMENT_FIELDS = [
  "fontSize",
  "fontWeight",
  "fontName",
  "fills",
  "lineHeight",
  "letterSpacing",
  "textCase",
  "textDecoration",
] as const;
type Segment = Pick<StyledTextSegment, (typeof SEGMENT_FIELDS)[number] | "characters" | "start" | "end">;

/**
 * Per-call caches over the checked tree. The tree does not change while a check runs, but it does between
 * calls (the model hides a layer, fixes a text), so nothing is kept at module level.
 */
class Scene {
  private shownCache = new Map<BaseNode, boolean>();
  private segmentCache = new Map<TextNode, Segment[]>();
  private childrenCache = new Map<BaseNode, SceneNode[]>();
  private boxCache = new Map<BaseNode, Box | null>();
  private textsCache = new Map<BaseNode, TextNode[]>();
  private iconsCache = new Map<BaseNode, SceneNode[]>();

  constructor(private readonly root: SceneNode) {}

  /** Visible (and not fully transparent) itself and in every ancestor up to the page. */
  isShown(n: BaseNode): boolean {
    if (n === this.root) return !("visible" in n) || (n as SceneNode).visible;
    const cached = this.shownCache.get(n);
    if (cached !== undefined) return cached;
    const self =
      !("visible" in n) || ((n as SceneNode).visible && ("opacity" in n ? (n as BlendMixin).opacity > 0.01 : true));
    const result = self && (!n.parent || n.parent.type === "PAGE" || this.isShown(n.parent));
    this.shownCache.set(n, result);
    return result;
  }

  /** The shown children of a frame, in layer order (bottom first). */
  shownChildren(frame: BaseNode & ChildrenMixin): SceneNode[] {
    let kids = this.childrenCache.get(frame);
    if (!kids) {
      kids = frame.children.filter((n) => this.isShown(n));
      this.childrenCache.set(frame, kids);
    }
    return kids;
  }

  /** Styled runs of a text layer (several checks read them; Figma computes them on every call). */
  segments(t: TextNode): Segment[] {
    let segs = this.segmentCache.get(t);
    if (!segs) {
      segs = t.getStyledTextSegments([...SEGMENT_FIELDS]);
      this.segmentCache.set(t, segs);
    }
    return segs;
  }

  /** Absolute bounds (Figma computes them on every read; overlap and order checks read them many times). */
  box(n: BaseNode): Box | null {
    let b = this.boxCache.get(n);
    if (b === undefined) {
      b = boxOf(n);
      this.boxCache.set(n, b);
    }
    return b;
  }

  /** Text layers in a subtree (a findAll per call otherwise; several checks ask for the same control). */
  textsIn(n: SceneNode): TextNode[] {
    let texts = this.textsCache.get(n);
    if (!texts) {
      texts = textsOf(n);
      this.textsCache.set(n, texts);
    }
    return texts;
  }

  iconsIn(n: SceneNode): SceneNode[] {
    let icons = this.iconsCache.get(n);
    if (!icons) {
      icons = iconsOf(n);
      this.iconsCache.set(n, icons);
    }
    return icons;
  }
}

/**
 * The scene of the check running now. The geometry helpers below are called from everywhere in
 * the checks, so they read through its caches instead of taking it as a parameter. Checks only read
 * the document, so a cache never holds anything stale while it is active.
 */
let active: Scene | null = null;

class Findings {
  private items: CheckFinding[] = [];
  private seen = new Set<string>();
  add(
    rule: string,
    severity: CheckFinding["severity"],
    node: BaseNode,
    detail: string,
    fix: string,
    kind: CheckFinding["kind"] = "quality",
  ) {
    const key = `${rule}:${node.id}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({ rule, severity, kind, nodeId: node.id, layer: node.name.slice(0, 60), detail, fix });
  }
  /** Already reported, so the other mode's pass does not say it twice. */
  has(finding: CheckFinding) {
    return this.seen.has(`${finding.rule}:${finding.nodeId}`);
  }
  /** Every finding, most severe first (the result is capped once both modes are in). */
  list() {
    return sortBySeverity(this.items);
  }
}

const SEVERITY_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };
const sortBySeverity = (items: CheckFinding[]) =>
  [...items].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

function countOf(findings: CheckFinding[]) {
  const c = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const i of findings) c[i.severity]++;
  return c;
}

// ---------- accessibility ----------

/**
 * What a screen reader and a keyboard meet, which no screenshot shows: the order the layers are read
 * in, a boundary that is drawn but invisible, and a control with nothing to announce. Text contrast,
 * text size and tap targets are checked with the text and the controls above.
 */
function checkReadingOrder({ scene, shown, interactive, f }: Check) {
  for (const n of shown) {
    // Auto layout is the reading order; only hand-placed children can drift from it.
    if (!isFrameLike(n) || (n as FrameNode).layoutMode !== "NONE") continue;
    const kids = (n as FrameNode).children.filter(
      (k) =>
        scene.isShown(k) &&
        !("layoutPositioning" in k && k.layoutPositioning === "ABSOLUTE") &&
        box(k) &&
        (interactive(k) || textsIn(k).some((t) => t.characters.trim())),
    );
    if (kids.length < 3) continue;
    const expected = visualOrder(kids);
    // The layer furthest from where the eye meets it: the one that moved, not the first one it pushed down.
    let layer: SceneNode | undefined;
    let at = -1;
    let worst = 0;
    kids.forEach((k, i) => {
      const drift = Math.abs(expected.indexOf(k) - i);
      if (drift > worst) {
        worst = drift;
        layer = k;
        at = expected.indexOf(k);
      }
    });
    if (!layer) continue;
    // One layer in the wrong place shifts every layer after it, so a count of them would overstate it.
    f.add(
      "reading-order",
      "P2",
      n,
      `Layer order does not follow the reading order: "${layer.name}" is ${ordinal(kids.indexOf(layer) + 1)} in the layer list but ${ordinal(at + 1)} on screen.`,
      "A screen reader and the tab key follow the layer order: reorder the children top to bottom, left to right, or put them in auto layout.",
      "a11y",
    );
  }
}

/** Top to bottom, left to right: children that overlap vertically are one row the eye reads across. */
function visualOrder(kids: SceneNode[]): SceneNode[] {
  const byTop = kids.map((k) => ({ k, b: box(k)! })).sort((a, b) => a.b.y - b.b.y);
  const rows: { bottom: number; items: { k: SceneNode; b: Box }[] }[] = [];
  for (const item of byTop) {
    const row = rows.at(-1);
    if (row && item.b.y < row.bottom - 4) {
      row.items.push(item);
      row.bottom = Math.max(row.bottom, item.b.y + item.b.height);
    } else rows.push({ bottom: item.b.y + item.b.height, items: [item] });
  }
  return rows.flatMap((r) => r.items.sort((a, b) => a.b.x - b.b.x).map((i) => i.k));
}

/**
 * WCAG 1.4.11: the boundary that identifies a control, and an icon that carries its meaning, need
 * 3:1 against what is behind them. A border drawn at 1.2:1 is a border the user cannot see.
 */
function checkNonTextContrast({ shown, top, interactive, color, f }: Check) {
  for (const n of shown) {
    if (!interactive(n)) continue;
    const behind = background(n, top, color);
    const weight = "strokeWeight" in n && typeof n.strokeWeight === "number" ? n.strokeWeight : 1;
    const solid = ("strokes" in n ? (n.strokes as Paint[]) : [])
      .filter((p) => p.visible !== false && (p.opacity ?? 1) > 0.01)
      .find((p): p is SolidPaint => p.type === "SOLID");
    if (behind.kind === "solid" && solid && weight > 0) {
      const fg = mix(color(solid), behind.color, (solid.opacity ?? 1) * opacityChain(n, top));
      const ratio = contrast(fg, behind.color);
      if (ratio < 3)
        f.add(
          "non-text-contrast",
          ratio < 1.5 ? "P1" : "P2",
          n,
          `The control's border is ${ratio.toFixed(2)}:1 against ${hex(behind.color)}.`,
          "A control's boundary needs 3:1 (WCAG 1.4.11): use border-border on a surface that carries it, or drop the border and mark the control another way.",
          "a11y",
        );
    }
    for (const icon of iconsIn(n)) {
      const iconBg = background(icon, top, color);
      const paint = visiblePaints(icon).find((p): p is SolidPaint => p.type === "SOLID");
      if (iconBg.kind !== "solid" || !paint) continue;
      const fg = mix(color(paint), iconBg.color, (paint.opacity ?? 1) * opacityChain(icon, top));
      const ratio = contrast(fg, iconBg.color);
      if (ratio < 3)
        f.add(
          "non-text-contrast",
          ratio < 1.5 ? "P1" : "P2",
          icon,
          `The icon is ${ratio.toFixed(2)}:1 against ${hex(iconBg.color)}.`,
          "An icon that carries meaning needs 3:1 (WCAG 1.4.11): use a foreground token that suits the surface.",
          "a11y",
        );
    }
  }
}

/** Icon-only controls: a developer has nothing to put in the accessible name unless the design says it. */
function checkControlNames({ shown, top, interactive, f }: Check) {
  const unnamed = shown.filter(
    (n) => interactive(n) && iconsIn(n).length > 0 && !textsIn(n).some((t) => t.characters.trim()),
  );
  if (!unnamed.length) return;
  const names = unnamed
    .slice(0, 5)
    .map((n) => `"${n.name}"`)
    .join(", ");
  f.add(
    "control-name",
    "P3",
    top,
    `${unnamed.length} icon-only control${unnamed.length === 1 ? "" : "s"} with no visible text: ${names}${unnamed.length > 5 ? ", …" : ""}.`,
    'Say what each one announces, so the developer ships a label: annotate them with category "Accessibility" (e.g. "Button, accessible name: Close").',
    "a11y",
  );
}

/**
 * WCAG 1.4.1: a link inside a sentence that is only a different color is invisible to a reader who
 * cannot tell those colors apart. Bold or underlined is a cue that does not depend on color.
 */
function checkColorOnlyLinks({ texts, scene, color, f }: Check) {
  for (const t of texts) {
    const segs = scene.segments(t).filter((s) => s.characters.trim());
    if (segs.length < 2) continue;
    const body = segs.reduce((a, b) => (b.characters.length > a.characters.length ? b : a));
    const bodyFill = segs.length > 1 ? segmentFill(body) : undefined;
    if (!bodyFill || body.characters.trim().length < 12) continue;
    for (const s of segs) {
      if (s === body || s.characters.trim().length < 2) continue;
      const fill = segmentFill(s);
      if (!fill || s.textDecoration !== "NONE" || s.fontWeight !== body.fontWeight) continue;
      const a = color(fill);
      const b = color(bodyFill);
      if (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.15) continue;
      f.add(
        "color-only-link",
        "P2",
        t,
        `"${s.characters.trim().slice(0, 30)}" is set apart from the text around it by color alone.`,
        "Underline an inline link, or set it in a heavier weight (WCAG 1.4.1).",
        "a11y",
      );
      break;
    }
  }
}

const segmentFill = (s: Segment): SolidPaint | undefined =>
  s.fills.find((p): p is SolidPaint => p.visible !== false && p.type === "SOLID");

/** Vectors and icon instances inside a control (icons; capped, since one is enough to judge). */
function iconsIn(n: SceneNode): SceneNode[] {
  return active ? active.iconsIn(n) : iconsOf(n);
}

function iconsOf(n: SceneNode): SceneNode[] {
  if (!("findAll" in n)) return [];
  return (n as FrameNode)
    .findAll((k) => (k.type === "VECTOR" || k.type === "BOOLEAN_OPERATION") && visiblePaints(k).length > 0)
    .slice(0, 2);
}

const ordinal = (n: number) =>
  `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? "th"}`;

// ---------- helpers ----------

function box(n: SceneNode | BaseNode): Box | null {
  return active ? active.box(n) : boxOf(n);
}

function boxOf(n: BaseNode): Box | null {
  return "absoluteBoundingBox" in n ? ((n as SceneNode).absoluteBoundingBox as Box | null) : null;
}

const unique = (xs: number[]) => [...new Set(xs.map((x) => Math.round(x)))];

/** How far `inner` reaches outside `outer`, in px. */
function outside(inner: Box, outer: Box): number {
  return Math.max(
    0,
    outer.x - inner.x,
    outer.y - inner.y,
    inner.x + inner.width - (outer.x + outer.width),
    inner.y + inner.height - (outer.y + outer.height),
  );
}

function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const isFrameLike = (n: BaseNode): boolean => n.type === "FRAME" || n.type === "COMPONENT" || n.type === "INSTANCE";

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
  if (frame.type !== "FRAME" || frame.overflowDirection === "NONE" || frame.overflowDirection === "HORIZONTAL")
    return 0;
  const fb = box(frame);
  const fixed = fixedChildren(frame);
  const bottoms = frame.children
    .filter((c) => c.visible && !fixed.includes(c))
    .map((c) => box(c))
    .filter((b): b is Box => !!b)
    .map((b) => b.y + b.height);
  return fb && bottoms.length ? Math.max(0, Math.max(...bottoms) - (fb.y + fb.height)) : 0;
}

const shifted = (b: Box, dy: number): Box => ({ ...b, y: b.y - dy });

/** Like outside(), but a frame that scrolls along an axis reveals what lies beyond it on that axis. */
function outsideUnscrolled(inner: Box, outer: Box, clip: FrameNode): number {
  const dir = clip.overflowDirection;
  const v =
    dir === "VERTICAL" || dir === "BOTH"
      ? 0
      : Math.max(0, outer.y - inner.y, inner.y + inner.height - (outer.y + outer.height));
  const h =
    dir === "HORIZONTAL" || dir === "BOTH"
      ? 0
      : Math.max(0, outer.x - inner.x, inner.x + inner.width - (outer.x + outer.width));
  return Math.max(v, h);
}

function clippingAncestor(n: SceneNode, root: SceneNode): FrameNode | null {
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) {
    if (isFrameLike(p) && (p as FrameNode).clipsContent) return p as FrameNode;
    if (p === root) break;
  }
  return null;
}

function textsIn(n: SceneNode): TextNode[] {
  return active ? active.textsIn(n) : textsOf(n);
}

function textsOf(n: SceneNode): TextNode[] {
  if (n.type === "TEXT") return [n];
  return "findAllWithCriteria" in n ? (n as FrameNode).findAllWithCriteria({ types: ["TEXT"] }) : [];
}

function visiblePaints(n: BaseNode): Paint[] {
  return "fills" in n && Array.isArray((n as GeometryMixin).fills)
    ? ((n as GeometryMixin).fills as Paint[]).filter((p) => p.visible !== false && (p.opacity ?? 1) > 0.01)
    : [];
}

function opaque(n: SceneNode): boolean {
  return (
    visiblePaints(n).some((p) => (p.type === "SOLID" && (p.opacity ?? 1) > 0.85) || p.type === "IMAGE") &&
    ("opacity" in n ? n.opacity > 0.85 : true)
  );
}

function cardLike(f: FrameNode): boolean {
  const radius = typeof f.cornerRadius === "number" ? f.cornerRadius : f.topLeftRadius;
  const edged =
    f.strokes.some((s) => s.visible !== false) ||
    f.effects.some((e) => e.visible !== false && e.type === "DROP_SHADOW");
  return radius >= 6 && edged && f.width >= 120 && f.height >= 80;
}

function isInteractive(n: SceneNode, componentNames: Map<SceneNode, string>): boolean {
  if (n.type === "TEXT") return false;
  if (n.getPluginData(LINK_KEY) || ("reactions" in n && n.reactions.length > 0)) return true;
  const name = n.type === "INSTANCE" ? (componentNames.get(n) ?? "") : n.name;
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
function background(
  n: SceneNode,
  root: SceneNode,
  color: Check["color"],
): { kind: "solid"; color: RGB3 } | { kind: "image" } | { kind: "unknown" } {
  const layers: { color: RGB3; alpha: number }[] = [];
  for (let p = n.parent; p && p.type !== "PAGE"; p = p.parent) {
    const paints = visiblePaints(p).reverse(); // topmost first
    for (const paint of paints) {
      if (paint.type === "IMAGE" || paint.type === "VIDEO")
        return layers.length && layers.some((l) => l.alpha > 0.85) ? solidOf(layers) : { kind: "image" };
      if (paint.type === "SOLID") {
        const alpha = (paint.opacity ?? 1) * ("opacity" in p ? (p as BlendMixin).opacity : 1);
        layers.push({ color: color(paint), alpha });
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

const mix = (fg: RGB3, bg: RGB3, a: number): RGB3 => ({
  r: fg.r * a + bg.r * (1 - a),
  g: fg.g * a + bg.g * (1 - a),
  b: fg.b * a + bg.b * (1 - a),
});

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
  const ch = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}`;
}

function isInside(node: BaseNode, ancestor: BaseNode): boolean {
  for (let p = node.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width - 1 && a.x + a.width > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1;
}
