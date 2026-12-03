/** Read-backs and cleanup for /selftest, which exercises every tool in the real Figma runtime. */

export async function inspectNode(id: string) {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || node.type === "DOCUMENT" || node.type === "PAGE") throw new Error(`Node ${id} not found.`);
  const n = node as SceneNode;
  const out: Record<string, unknown> = { id: n.id, type: n.type, name: n.name };
  if ("reactions" in n) out.reactions = n.reactions;
  if ("annotations" in n) out.annotations = (n as SceneNode & AnnotationsMixin).annotations.length;
  if ("boundVariables" in n) out.boundVariables = Object.keys(n.boundVariables ?? {});
  if ("fills" in n && Array.isArray(n.fills)) out.fills = (n.fills as Paint[]).map((p) => p.type);
  if ("layoutMode" in n) out.layoutMode = (n as FrameNode).layoutMode;
  if ("width" in n) out.size = [Math.round(n.width), Math.round(n.height)];
  if (n.parent) out.parent = { id: n.parent.id, type: n.parent.type, name: n.parent.name };
  if ("manualKeyframeTracks" in n) {
    try {
      out.motionTracks = Object.keys((n as SceneNode).manualKeyframeTracks ?? {});
    } catch {
      out.motionTracks = "unavailable";
    }
  }
  return out;
}

export async function selftestCleanup({
  pageName,
  returnToPage,
  nodeIds,
}: {
  pageName: string;
  returnToPage?: string;
  nodeIds?: string[];
}) {
  if (!pageName.startsWith("9design · Self-test")) throw new Error("Only self-test pages can be removed.");
  // Without a scratch page (plan page limit) the self-test drew on the current page: remove only its own frames.
  let nodes = 0;
  for (const id of nodeIds ?? []) {
    const node = await figma.getNodeByIdAsync(id);
    if (node && node.type !== "PAGE" && node.type !== "DOCUMENT" && node.name.startsWith("Selftest") && !node.removed) {
      node.remove();
      nodes++;
    }
  }
  // The prototype-logic check's variables, and the Prototype collection if it holds nothing else.
  for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
    if (c.name !== "Prototype" || c.getPluginData("owner") !== "9design") continue;
    const vars = await Promise.all(c.variableIds.map((id) => figma.variables.getVariableByIdAsync(id)));
    for (const v of vars) if (v?.name.startsWith("selftest")) v.remove();
    if (vars.every((v) => !v || v.name.startsWith("selftest"))) c.remove();
  }
  const back = returnToPage ? figma.root.children.find((p) => p.name === returnToPage) : null;
  if (back) await figma.setCurrentPageAsync(back);
  const page = figma.root.children.find((p) => p.name === pageName);
  if (page && page !== figma.currentPage) page.remove();
  return { removed: !!page, nodes };
}
