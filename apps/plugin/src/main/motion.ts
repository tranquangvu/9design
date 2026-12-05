import type { MotionInput, PrototypeInput } from "@9design/shared";
import { parseHex } from "./color";
import { PrototypeVariables } from "./proto-vars";

/**
 * Motion on the canvas, two ways:
 * - prototype: interactions between frames and variants (Smart Animate,
 *   overlays, hover/press states, after-delay sequences), played in Present.
 * - motion: Figma Motion timelines (Beta API): keyframe tracks and Figma
 *   animation styles on layers of a top-level frame.
 */

type Ease = NonNullable<NonNullable<PrototypeInput["interactions"][number]["animation"]>["easing"]>;

const EASING: Record<string, Easing["type"]> = {
  "ease-out": "EASE_OUT",
  "ease-in": "EASE_IN",
  "ease-in-out": "EASE_IN_AND_OUT",
  linear: "LINEAR",
  "ease-out-back": "EASE_OUT_BACK",
  "ease-in-back": "EASE_IN_BACK",
  "ease-in-out-back": "EASE_IN_AND_OUT_BACK",
  gentle: "GENTLE",
  quick: "QUICK",
  bouncy: "BOUNCY",
  slow: "SLOW",
};

function easing(e: Ease | undefined): Easing {
  if (Array.isArray(e))
    return { type: "CUSTOM_CUBIC_BEZIER", easingFunctionCubicBezier: { x1: e[0]!, y1: e[1]!, x2: e[2]!, y2: e[3]! } };
  return { type: EASING[e ?? "ease-out"] ?? "EASE_OUT" };
}

const DIRECTION = { left: "LEFT", right: "RIGHT", up: "TOP", down: "BOTTOM" } as const;
const NAVIGATION = {
  navigate: "NAVIGATE",
  overlay: "OVERLAY",
  swap: "SWAP",
  "scroll-to": "SCROLL_TO",
  "change-to": "CHANGE_TO",
} as const;
const KEY_CODES: Record<string, number> = {
  enter: 13,
  escape: 27,
  esc: 27,
  space: 32,
  tab: 9,
  backspace: 8,
  arrowleft: 37,
  arrowup: 38,
  arrowright: 39,
  arrowdown: 40,
};

function transition(a: PrototypeInput["interactions"][number]["animation"]): Transition | null {
  const t = a ?? { type: "smart-animate" as const, durationMs: 300, easing: "ease-out" as const };
  // Prototype transition durations are in seconds (trigger delays are in milliseconds).
  const duration = (t.durationMs ?? 300) / 1000;
  switch (t.type) {
    case "instant":
      return null;
    case "smart-animate":
      return { type: "SMART_ANIMATE", easing: easing(t.easing), duration };
    case "dissolve":
      return { type: "DISSOLVE", easing: easing(t.easing), duration };
    case "scroll-animate":
      return { type: "SCROLL_ANIMATE", easing: easing(t.easing), duration };
    default: {
      const type = (
        {
          "move-in": "MOVE_IN",
          "move-out": "MOVE_OUT",
          push: "PUSH",
          "slide-in": "SLIDE_IN",
          "slide-out": "SLIDE_OUT",
        } as const
      )[t.type];
      return {
        type,
        direction: DIRECTION[t.direction ?? "left"],
        matchLayers: false,
        easing: easing(t.easing),
        duration,
      };
    }
  }
}

function trigger(i: PrototypeInput["interactions"][number]): Trigger {
  const delay = i.delayMs ?? 0;
  switch (i.trigger) {
    case "click":
      return { type: "ON_CLICK" };
    case "hover":
      return { type: "ON_HOVER" };
    case "press":
      return { type: "ON_PRESS" };
    case "drag":
      return { type: "ON_DRAG" };
    case "after-delay":
      return { type: "AFTER_TIMEOUT", timeout: i.delayMs ?? 800 };
    case "mouse-enter":
      return { type: "MOUSE_ENTER", delay, deprecatedVersion: false };
    case "mouse-leave":
      return { type: "MOUSE_LEAVE", delay, deprecatedVersion: false };
    case "mouse-down":
      return { type: "MOUSE_DOWN", delay };
    case "mouse-up":
      return { type: "MOUSE_UP", delay };
    case "key": {
      const k = (i.key ?? "").trim();
      const code = KEY_CODES[k.toLowerCase()] ?? (k.length === 1 ? k.toUpperCase().charCodeAt(0) : undefined);
      if (code === undefined) throw new Error(`Unknown key "${i.key}"`);
      return { type: "ON_KEY_DOWN", device: "KEYBOARD", keyCodes: [code] };
    }
  }
}

/** The outermost frame below the page or a section: where prototype navigation lands. */
function topFrame(node: BaseNode): SceneNode | null {
  let n: BaseNode = node;
  while (n.parent && n.parent.type !== "PAGE" && n.parent.type !== "SECTION") n = n.parent;
  return n.type === "PAGE" || n.type === "DOCUMENT" ? null : (n as SceneNode);
}

function layerNames(frame: SceneNode): Set<string> {
  const names = new Set<string>();
  if ("findAll" in frame) for (const n of (frame as FrameNode).findAll(() => true)) names.add(n.name);
  return names;
}

export async function prototype(input: PrototypeInput) {
  const warnings: string[] = [];
  let applied = 0;

  for (const s of input.scroll ?? []) {
    const frame = await figma.getNodeByIdAsync(s.frameId);
    if (!frame || !("overflowDirection" in frame)) {
      warnings.push(`scroll: ${s.frameId} is not a frame.`);
      continue;
    }
    const f = frame as FrameNode;
    f.overflowDirection = ({ none: "NONE", vertical: "VERTICAL", horizontal: "HORIZONTAL", both: "BOTH" } as const)[
      s.overflow
    ];
    if (s.fixedChildren !== undefined) f.numberOfFixedChildren = Math.min(s.fixedChildren, f.children.length);
    // Content must overflow the frame to scroll: clip it.
    if (s.overflow !== "none") f.clipsContent = true;
  }

  // Variables first: interactions and bindings refer to them by name.
  const vars = new PrototypeVariables(warnings);
  try {
    await vars.declare(input.variables ?? []);
  } catch (err) {
    warnings.push(`variables: ${err instanceof Error ? err.message : err}`);
  }
  for (const b of input.bind ?? []) {
    try {
      await vars.bind(b);
    } catch (err) {
      warnings.push(`bind ${b.property} on ${b.nodeId}: ${err instanceof Error ? err.message : err}`);
    }
  }

  // Group by node: one setReactionsAsync per node.
  const byNode = new Map<string, { node: SceneNode & ReactionMixin; reactions: Reaction[] }>();
  for (const i of input.interactions) {
    try {
      const node = await figma.getNodeByIdAsync(i.nodeId);
      if (!node || !("setReactionsAsync" in node)) throw new Error(`${i.nodeId} cannot have interactions`);
      const main = [...(await vars.sets(i.set)), ...(await actionFor(i, node, warnings, vars))];
      let actions: Action[] = main;
      if (i.if) {
        const otherwise = i.else
          ? [
              ...(await vars.sets(i.else.set)),
              ...(await actionFor({ ...i.else, animation: i.animation }, node, warnings, vars)),
            ]
          : [];
        actions = [
          {
            type: "CONDITIONAL",
            conditionalBlocks: [
              { condition: await vars.condition(i.if), actions: main },
              ...(otherwise.length ? [{ actions: otherwise }] : []),
            ],
          },
        ];
      }
      if (!actions.length) throw new Error('nothing to do (action "none" without set)');
      const reaction: Reaction = { trigger: trigger(i), actions };
      const entry = byNode.get(node.id);
      if (entry) entry.reactions.push(reaction);
      else byNode.set(node.id, { node: node as SceneNode & ReactionMixin, reactions: [reaction] });
    } catch (err) {
      warnings.push(`${i.trigger} → ${i.action} on ${i.nodeId}: ${err instanceof Error ? err.message : err}`);
    }
  }

  for (const { node, reactions } of byNode.values()) {
    const kept = input.replace ? [] : node.reactions;
    try {
      await node.setReactionsAsync([...kept, ...reactions]);
      applied += reactions.length;
      continue;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Figma's Starter plan refuses conditional actions ("You cannot use Conditional actions in
      // Reactions with your current plan") and refuses the whole call with them, so one if/else
      // would otherwise cost the node every plain interaction of the same step.
      const plain = reactions.filter((r) => !r.actions?.some((a) => a.type === "CONDITIONAL"));
      if (!plain.length || plain.length === reactions.length) {
        warnings.push(`${node.name}: ${message}`);
        continue;
      }
      try {
        await node.setReactionsAsync([...kept, ...plain]);
        applied += plain.length;
        const dropped = reactions.length - plain.length;
        warnings.push(`${node.name}: kept ${plain.length} interaction(s), dropped ${dropped} conditional: ${message}`);
      } catch {
        warnings.push(`${node.name}: ${message}`);
      }
    }
  }

  for (const start of input.startFrames ?? []) {
    const frame = await figma.getNodeByIdAsync(start.frameId);
    let page: BaseNode | null = frame;
    while (page && page.type !== "PAGE") page = page.parent;
    if (!frame || !page) {
      warnings.push(`start frame ${start.frameId} not found.`);
      continue;
    }
    const p = page as PageNode;
    p.flowStartingPoints = [
      ...p.flowStartingPoints.filter((f) => f.name !== start.name && f.nodeId !== frame.id),
      { nodeId: frame.id, name: start.name },
    ];
  }

  return { applied, warnings, hint: applied ? "Press Present (or the play button) in Figma to try it." : undefined };
}

type ActionSpec = Pick<PrototypeInput["interactions"][number], "action" | "targetId" | "url" | "mode" | "animation">;

/** The navigation (or mode switch) part of an interaction; none for "none". */
async function actionFor(
  i: ActionSpec,
  node: BaseNode,
  warnings: string[],
  vars: PrototypeVariables,
): Promise<Action[]> {
  if (i.action === "none") return [];
  if (i.action === "set-mode") {
    if (!i.mode) throw new Error("set-mode needs mode");
    return [await vars.mode(i.mode)];
  }
  if (i.action === "back" || i.action === "close") return [{ type: i.action === "back" ? "BACK" : "CLOSE" }];
  if (i.action === "url") {
    if (!i.url || !/^https?:\/\//.test(i.url)) throw new Error("url needs an http(s) url");
    return [{ type: "URL", url: i.url }];
  }
  if (!i.targetId) throw new Error(`${i.action} needs targetId`);
  let target = await figma.getNodeByIdAsync(i.targetId);
  if (!target || target.type === "PAGE" || target.type === "DOCUMENT")
    throw new Error(`target ${i.targetId} not found`);
  // Navigate, overlay and swap land on top-level frames.
  if ((i.action === "navigate" || i.action === "overlay" || i.action === "swap") && topFrame(target) !== target) {
    const top = topFrame(target);
    if (!top) throw new Error(`target ${i.targetId} is not on a page`);
    warnings.push(`${i.action} target "${target.name}" is not a top-level frame; used "${top.name}".`);
    target = top;
  }
  if (i.action === "navigate" && (i.animation?.type ?? "smart-animate") === "smart-animate") {
    const from = topFrame(node);
    // The target's names once, not once per layer of the source frame (each is a full tree walk).
    const there = layerNames(target as SceneNode);
    const shared = from ? [...layerNames(from)].filter((n) => there.has(n)).length : 0;
    if (shared < 2)
      warnings.push(
        `Smart Animate "${node.name}" → "${target.name}": the frames share almost no layer names, so it will mostly cross-fade. Give animating layers the same names (data-name) in both frames.`,
      );
  }
  return [
    {
      type: "NODE",
      destinationId: target.id,
      navigation: NAVIGATION[i.action],
      transition: transition(i.animation),
      ...(i.action === "navigate" ? { resetScrollPosition: true } : {}),
    },
  ];
}

// ---------- Figma Motion (Beta) ----------

type MotionTrack = MotionInput["tracks"][number];
const FLOAT_FIELDS: Record<string, KeyframePropertyFieldName[]> = {
  opacity: ["OPACITY"],
  x: ["TRANSLATION_X"],
  y: ["TRANSLATION_Y"],
  scale: ["SCALE_X", "SCALE_Y"],
  "scale-x": ["SCALE_X"],
  "scale-y": ["SCALE_Y"],
  rotation: ["ROTATION"],
  width: ["WIDTH"],
  height: ["HEIGHT"],
  radius: ["CORNER_RADIUS"],
  gap: ["STACK_SPACING"],
};

function motionEasing(e: Ease | undefined): MotionEasing | undefined {
  return e === undefined ? undefined : (easing(e) as MotionEasing);
}

function keyframeValue(track: MotionTrack, value: number | string): KeyframeValue {
  if (track.property === "fill") {
    const c = typeof value === "string" ? parseHex(value) : null;
    if (!c) throw new Error(`fill keyframes need hex colors, got ${value}`);
    return { type: "COLOR", value: { r: c.r, g: c.g, b: c.b, a: c.a } };
  }
  if (typeof value !== "number") throw new Error(`${track.property} keyframes need numbers, got ${value}`);
  return { type: "FLOAT", value: track.property === "opacity" ? Math.max(0, Math.min(1, value)) : value };
}

function motionApi(): MotionAPI {
  const api = (figma as PluginAPI & { motion?: MotionAPI }).motion;
  if (!api)
    throw new Error(
      "Figma Motion is not available in this Figma version. Use the prototype tool (Smart Animate) instead.",
    );
  return api;
}

/** Make sure the node's timeline is long enough for its last keyframe. */
function stretchTimeline(node: SceneNode, end: number) {
  const n = node as SceneNode & { setTimelineDuration?: (id: string, duration: number) => void };
  for (const t of node.timelines ?? [])
    if (t.duration < end && typeof n.setTimelineDuration === "function") n.setTimelineDuration(t.id, end);
}

export async function motion(input: MotionInput) {
  const api = motionApi();
  const warnings: string[] = [];
  let tracks = 0;
  let styles = 0;

  for (const id of input.clear ?? []) {
    const node = (await figma.getNodeByIdAsync(id)) as SceneNode | null;
    if (!node || !("applyManualKeyframeTrack" in node)) continue;
    for (const s of node.animationStyles) node.removeAnimationStyle(s.id);
    for (const names of Object.values(FLOAT_FIELDS))
      for (const name of names)
        try {
          node.removeManualKeyframeTrack({ type: "PROPERTY", name });
        } catch {
          // no track for this field
        }
  }

  for (const t of input.tracks) {
    try {
      const node = (await figma.getNodeByIdAsync(t.nodeId)) as SceneNode | null;
      if (!node || !("applyManualKeyframeTrack" in node)) throw new Error("not an animatable layer");
      const keyframes = [...t.keyframes].sort((a, b) => a.at - b.at);
      const fields: KeyframeField[] =
        t.property === "fill"
          ? [{ type: "INDEXED_ITEM", collection: "fills", index: 0 }]
          : FLOAT_FIELDS[t.property]!.map((name) => ({ type: "PROPERTY" as const, name }));
      for (const field of fields) {
        node.applyManualKeyframeTrack(field, {
          baseValue: keyframeValue(t, keyframes[0]!.value),
          keyframes: keyframes.map((k) => {
            const ease = motionEasing(k.easing);
            return { timelinePosition: k.at, value: keyframeValue(t, k.value), ...(ease ? { easing: ease } : {}) };
          }),
        });
      }
      stretchTimeline(node, keyframes[keyframes.length - 1]!.at);
      tracks++;
    } catch (err) {
      warnings.push(`${t.property} on ${t.nodeId}: ${err instanceof Error ? err.message : err}`);
    }
  }

  if (input.styles.length) {
    const available = api.figmaAnimationStyles();
    for (const s of input.styles) {
      try {
        const style = available.find((a) => a.name.toLowerCase() === s.style.toLowerCase());
        if (!style)
          throw new Error(
            `no animation style "${s.style}" (available: ${available
              .map((a) => a.name)
              .slice(0, 30)
              .join(", ")})`,
          );
        const node = (await figma.getNodeByIdAsync(s.nodeId)) as SceneNode | null;
        if (!node || !("applyAnimationStyle" in node)) throw new Error("not an animatable layer");
        node.applyAnimationStyle(style.styleId, {
          ...(s.durationSec !== undefined ? { duration: s.durationSec } : {}),
          ...(s.offsetSec !== undefined ? { timelineOffset: s.offsetSec } : {}),
          ...(s.props ? { props: s.props } : {}),
        });
        stretchTimeline(node, (s.offsetSec ?? 0) + (s.durationSec ?? 0));
        styles++;
      } catch (err) {
        warnings.push(`style "${s.style}" on ${s.nodeId}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }

  return {
    tracks,
    styles,
    warnings,
    hint: tracks || styles ? "Play the frame's Motion timeline in Figma to preview." : undefined,
  };
}

/**
 * Figma animation styles for get_design_context (empty when Motion is unavailable). Their names
 * only unless asked: the seven built-in presets document every prop they take, which is ~3.4k
 * tokens of a reply that only a motion turn can use.
 */
export function animationStyles(
  withProps: boolean,
): { name: string; description?: string; props?: Record<string, string> }[] {
  try {
    return motionApi()
      .figmaAnimationStyles()
      .slice(0, 60)
      .map((s) =>
        withProps
          ? {
              name: s.name,
              ...(s.description ? { description: s.description } : {}),
              ...(s.props ? { props: { ...s.props } } : {}),
            }
          : { name: s.name },
      );
  } catch {
    return [];
  }
}

/** Interactive components: in each set, State=Default → Hover on hover, Default/Hover → Pressed on press (Smart Animate). */
export async function wireStates({ setIds }: { setIds: string[] }) {
  let wired = 0;
  const quick = (duration: number): Transition => ({ type: "SMART_ANIMATE", easing: { type: "EASE_OUT" }, duration });
  for (const id of setIds) {
    const set = await figma.getNodeByIdAsync(id);
    if (!set || set.type !== "COMPONENT_SET") continue;
    const variants = set.children.filter((c): c is ComponentNode => c.type === "COMPONENT");
    const key = (v: ComponentNode) =>
      Object.entries(v.variantProperties ?? {})
        .filter(([k]) => k !== "State")
        .map(([k, val]) => `${k}=${val}`)
        .sort()
        .join(",");
    const sibling = (v: ComponentNode, state: string) =>
      variants.find((o) => o.variantProperties?.State === state && key(o) === key(v));
    for (const v of variants) {
      const state = v.variantProperties?.State;
      const hover = sibling(v, "Hover");
      const pressed = sibling(v, "Pressed");
      const reactions: Reaction[] = [];
      if (state === "Default" && hover)
        reactions.push({
          trigger: { type: "ON_HOVER" },
          actions: [{ type: "NODE", destinationId: hover.id, navigation: "CHANGE_TO", transition: quick(0.15) }],
        });
      if ((state === "Default" || state === "Hover") && pressed)
        reactions.push({
          trigger: { type: "ON_PRESS" },
          actions: [{ type: "NODE", destinationId: pressed.id, navigation: "CHANGE_TO", transition: quick(0.1) }],
        });
      if (!reactions.length) continue;
      try {
        await v.setReactionsAsync(reactions);
        wired++;
      } catch {
        // a variant Figma refuses (e.g. in a library file) stays static
      }
    }
  }
  return { wired };
}
