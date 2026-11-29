/** Where each interactive element of the given frames leads (for simulated usability tests). */
export async function prototypeMap({ frameIds }: { frameIds: string[] }) {
  const frames = [];
  for (const id of frameIds) {
    const frame = await figma.getNodeByIdAsync(id);
    if (!frame || !("findAll" in frame)) continue;
    const f = frame as FrameNode;
    const reactive = [
      f as SceneNode,
      ...f.findAll((n) => "reactions" in n && (n as SceneNode & ReactionMixin).reactions.length > 0),
    ];
    const links = [];
    for (const n of reactive) {
      if (!("reactions" in n)) continue;
      let text: string | undefined;
      let textRead = false;
      for (const r of (n as SceneNode & ReactionMixin).reactions) {
        for (const a of r.actions ?? []) {
          if (a.type !== "NODE" && a.type !== "BACK" && a.type !== "URL") continue;
          const dest = a.type === "NODE" && a.destinationId ? await figma.getNodeByIdAsync(a.destinationId) : null;
          // The element's label: read once per element (a subtree search), not once per action.
          if (!textRead) {
            text = labelOf(n);
            textRead = true;
          }
          links.push({
            nodeId: n.id,
            layer: n.name.slice(0, 50),
            ...(text ? { text: text.slice(0, 60) } : {}),
            trigger: r.trigger?.type ?? "NONE",
            action: a.type === "NODE" ? a.navigation : a.type,
            ...(dest ? { to: { id: dest.id, name: dest.name } } : {}),
          });
        }
      }
    }
    frames.push({ id: f.id, name: f.name, links });
  }
  return { frames, note: "Elements without links do nothing when tapped in the prototype." };
}

/** The text of a text layer, or of the first text layer inside a frame. */
function labelOf(n: SceneNode): string | undefined {
  if (n.type === "TEXT") return n.characters;
  return "findOne" in n
    ? ((n as FrameNode).findOne((c) => c.type === "TEXT") as TextNode | null)?.characters
    : undefined;
}
