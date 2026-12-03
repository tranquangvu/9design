import { LINK_KEY } from "./flow";
import { loadNodeFonts } from "./fonts";

/**
 * Prototype kept across a replace. An edited screen comes back as new layers, so everything Figma
 * stores on the old ones would go with them: interactions, flow marks (`link`), variables bound to
 * text or visibility, and the interactions of *other* screens that led into this one. They are
 * captured before the old subtree is removed and put back on the layers that match it, so
 * restyling a screen does not unwire the flow.
 *
 * Layers match by their place in the tree (index + name); a layer the model moved or renamed
 * matches by its path of names instead. What matches nothing is reported as a warning.
 */

const MAX_NODES = 4000;

/** What one layer carried. */
interface Snap {
  key: string;
  namePath: string;
  reactions: Reaction[];
  link: string;
  /** Variable ids bound to the properties prototype logic uses. */
  characters?: string;
  visible?: string;
}

export interface ProtoSnapshot {
  snaps: Snap[];
  /** Old node id → key, to re-point interactions that led into the subtree. */
  keyById: Map<string, string>;
  /** Interactions of layers outside the subtree that led into it (those layers stay). */
  incoming: { node: SceneNode & ReactionMixin; reactions: Reaction[] }[];
}

/** Everything worth keeping from the subtree about to be replaced, or null when it carries nothing. */
export function captureProto(old: SceneNode): ProtoSnapshot | null {
  const snaps: Snap[] = [];
  const keyById = new Map<string, string>();
  walk(old, (node, key, namePath) => {
    keyById.set(node.id, key);
    const snap: Snap = {
      key,
      namePath,
      reactions: "reactions" in node ? clone(node.reactions) : [],
      link: node.getPluginData(LINK_KEY),
      characters: boundTo(node, "characters"),
      visible: boundTo(node, "visible"),
    };
    if (snap.reactions.length || snap.link || snap.characters || snap.visible) snaps.push(snap);
  });
  const incoming = incomingReactions(keyById);
  return snaps.length || incoming.length ? { snaps, keyById, incoming } : null;
}

/** Puts the captured prototype on the new layers, re-pointing interactions at their new ids. */
export async function restoreProto(root: SceneNode, snap: ProtoSnapshot, warnings: string[]): Promise<void> {
  const byKey = new Map<string, SceneNode>();
  const byName = new Map<string, SceneNode[]>();
  walk(root, (node, key, namePath) => {
    byKey.set(key, node);
    const list = byName.get(namePath);
    if (list) list.push(node);
    else byName.set(namePath, [node]);
  });

  // 1. Match every captured layer first: an interaction may point at any of them.
  const taken = new Set<string>();
  const matched: { snap: Snap; node: SceneNode }[] = [];
  let lost = 0;
  for (const s of snap.snaps) {
    // The key holds the index and the name, so an exact hit is the same layer in the same place.
    const sameSpot = byKey.get(s.key);
    const node =
      sameSpot && !taken.has(sameSpot.id) ? sameSpot : (byName.get(s.namePath) ?? []).find((n) => !taken.has(n.id));
    if (!node) {
      lost++;
      continue;
    }
    taken.add(node.id);
    matched.push({ snap: s, node });
  }

  // 2. Old ids of the replaced subtree → the ids they became.
  const newId = new Map<string, string>();
  for (const [oldId, key] of snap.keyById) {
    const node = byKey.get(key);
    if (node) newId.set(oldId, node.id);
  }

  for (const { snap: s, node } of matched) {
    if (s.link) node.setPluginData(LINK_KEY, s.link);
    if (s.characters) await bind(node, "characters", s.characters, warnings);
    if (s.visible) await bind(node, "visible", s.visible, warnings);
    if (s.reactions.length) await setReactions(node, s.reactions, newId, warnings);
  }

  // 3. Other screens that linked into this one keep their links.
  for (const { node, reactions } of snap.incoming) {
    if (node.removed) continue;
    await setReactions(node, reactions, newId, warnings);
  }

  if (lost)
    warnings.push(
      `Could not keep the prototype of ${lost} layer${lost > 1 ? "s" : ""} (renamed or gone); wire ${lost > 1 ? "them" : "it"} again.`,
    );
}

async function setReactions(
  node: SceneNode,
  reactions: Reaction[],
  newId: Map<string, string>,
  warnings: string[],
): Promise<void> {
  if (!("setReactionsAsync" in node)) return;
  try {
    await (node as SceneNode & ReactionMixin).setReactionsAsync(reactions.map((r) => repoint(r, newId)));
  } catch (err) {
    warnings.push(`Could not keep the interactions of "${node.name}": ${err instanceof Error ? err.message : err}`);
  }
}

async function bind(
  node: SceneNode,
  field: "characters" | "visible",
  variableId: string,
  warnings: string[],
): Promise<void> {
  try {
    const variable = await figma.variables.getVariableByIdAsync(variableId);
    if (!variable || !("setBoundVariable" in node)) return;
    if (field === "characters") {
      if (node.type !== "TEXT") return;
      await loadNodeFonts(node);
    }
    node.setBoundVariable(field, variable);
  } catch (err) {
    warnings.push(`Could not keep "${node.name}" following ${field}: ${err instanceof Error ? err.message : err}`);
  }
}

/** A reaction with every destination inside the replaced subtree pointed at the new layer. */
function repoint(reaction: Reaction, newId: Map<string, string>): Reaction {
  const fix = (action: Action): Action => {
    if (action.type === "NODE" && action.destinationId) {
      const to = newId.get(action.destinationId);
      if (to) return { ...action, destinationId: to };
    }
    if (action.type === "CONDITIONAL")
      return {
        ...action,
        conditionalBlocks: action.conditionalBlocks.map((b) => ({ ...b, actions: b.actions.map(fix) })),
      };
    return action;
  };
  const actions = reaction.actions ?? (reaction.action ? [reaction.action] : []);
  return { trigger: reaction.trigger, actions: actions.map(fix) };
}

/** Layers outside the subtree whose interactions led into it (a button on another screen). */
function incomingReactions(keyById: Map<string, string>): ProtoSnapshot["incoming"] {
  const out: ProtoSnapshot["incoming"] = [];
  try {
    const wired = figma.currentPage.findAll(
      (n) => "reactions" in n && (n as SceneNode & ReactionMixin).reactions.length > 0,
    );
    for (const node of wired) {
      if (keyById.has(node.id)) continue;
      const reactions = (node as SceneNode & ReactionMixin).reactions;
      if (!reactions.some((r) => destinations(r).some((id) => keyById.has(id)))) continue;
      out.push({ node: node as SceneNode & ReactionMixin, reactions: clone(reactions) });
    }
  } catch {
    // A page that is not loaded cannot be searched; the subtree's own interactions still come back.
  }
  return out;
}

function destinations(reaction: Reaction): string[] {
  const out: string[] = [];
  const visit = (action: Action) => {
    if (action.type === "NODE" && action.destinationId) out.push(action.destinationId);
    if (action.type === "CONDITIONAL")
      for (const block of action.conditionalBlocks) for (const a of block.actions) visit(a);
  };
  for (const action of reaction.actions ?? (reaction.action ? [reaction.action] : [])) visit(action);
  return out;
}

function boundTo(node: SceneNode, field: "characters" | "visible"): string | undefined {
  const bound = ("boundVariables" in node ? node.boundVariables : undefined) as
    Record<string, { id: string } | undefined> | undefined;
  return bound?.[field]?.id;
}

/** Depth-first with two keys per layer: index + name (its place) and the path of names (moved layers). */
function walk(root: SceneNode, visit: (node: SceneNode, key: string, namePath: string) => void): void {
  let seen = 0;
  const step = (node: SceneNode, key: string, namePath: string) => {
    if (seen++ >= MAX_NODES) return;
    visit(node, key, namePath);
    // Instance internals are not re-created layer by layer, so nothing in them can be matched back.
    if ("children" in node && node.type !== "INSTANCE")
      node.children.forEach((child, i) => step(child, `${key}/${i}:${child.name}`, `${namePath}/${child.name}`));
  };
  step(root, "", "");
}

/** Figma hands out live, read-only objects: the capture must survive the node it came from. */
const clone = <T>(value: readonly T[]): T[] => JSON.parse(JSON.stringify(value)) as T[];
