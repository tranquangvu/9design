import type { AssetMap, UpdateInput } from "@9design/shared";
import { applyGridTracks } from "./grid";
import { forgetLibraryComponentsInUse } from "./libraries";
import {
  applyCommon,
  applyFrame,
  applyInstanceProps,
  applyLayoutPlacement,
  applyShape,
  applyText,
  hasTextKeys,
  newCtx,
  type Props,
} from "./props";

export interface UpdateResult {
  updated: string[];
  deleted: string[];
  warnings: string[];
}

/** Change properties of existing nodes in place, without re-rendering a subtree. */
export async function update(input: UpdateInput, assets: AssetMap = {}): Promise<UpdateResult> {
  const ctx = newCtx(assets);
  // An instance swapped or deleted changes which library components the file uses.
  forgetLibraryComponentsInUse();
  const updated: string[] = [];
  const deleted: string[] = [];

  for (const { id, set } of input.changes) {
    const node = await figma.getNodeByIdAsync(id);
    if (!node || node.type === "DOCUMENT" || node.type === "PAGE") {
      ctx.warnings.push(`Node ${id} not found.`);
      continue;
    }
    const scene = node as SceneNode;
    const p: Props = { ...set, id: `${scene.name} (${id})` };

    switch (scene.type) {
      case "TEXT":
        await applyText(scene, p, ctx, false);
        break;
      case "FRAME":
      case "COMPONENT":
      case "INSTANCE":
        await applyFrame(scene, p, ctx, false);
        if (scene.type === "INSTANCE") await applyInstanceProps(scene, p, ctx);
        break;
      case "RECTANGLE":
      case "ELLIPSE":
        await applyShape(scene, p, ctx, false);
        break;
      default:
        ctx.warnings.push(`Node ${id} is a ${scene.type}; only common properties were applied.`);
    }
    if (scene.type !== "TEXT" && hasTextKeys(set)) {
      ctx.warnings.push(`Text properties on ${id} were ignored: it is a ${scene.type}, not a text node.`);
    }
    applyCommon(scene, p);
    applyLayoutPlacement(scene, { ...set, id: p.id }, ctx);
    // Grid tracks come after the sizing they depend on (a flexible track needs an axis that does not hug).
    if (scene.type === "FRAME" || scene.type === "COMPONENT") applyGridTracks(scene, p, ctx);
    updated.push(id);
  }

  for (const id of input.delete ?? []) {
    const node = await figma.getNodeByIdAsync(id);
    if (node && node.type !== "DOCUMENT" && node.type !== "PAGE") {
      node.remove();
      deleted.push(id);
    } else {
      ctx.warnings.push(`Node ${id} not found; nothing deleted.`);
    }
  }

  return { updated, deleted, warnings: ctx.warnings };
}
