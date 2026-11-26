import type { RenderInput, ScreenshotInput, ScreenshotResult, ToolName } from "@9design/shared";
import { toHex } from "./color";
import { getLastRenderedId, render } from "./render";
import { serializeSelection } from "./serialize";

/** Long edge of screenshots sent to the model (Claude vision works best ≤ 1568px). */
const SCREENSHOT_MAX = 1568;

/** Execute a tool on the canvas. Inputs were already validated with Zod in the UI. */
export async function runTool(name: ToolName, input: unknown): Promise<unknown> {
  switch (name) {
    case "render":
      return render(input as RenderInput);
    case "get_selection":
      return serializeSelection();
    case "screenshot":
      return screenshot(input as ScreenshotInput);
    case "get_design_context":
      return designContext();
  }
}

async function screenshot({ nodeId }: ScreenshotInput): Promise<ScreenshotResult> {
  const id = nodeId ?? getLastRenderedId() ?? figma.currentPage.selection[0]?.id;
  if (!id) throw new Error("Nothing to screenshot: pass nodeId or select a node.");
  const node = await figma.getNodeByIdAsync(id);
  if (!node || !("exportAsync" in node) || !("width" in node)) throw new Error(`Node ${id} cannot be exported.`);

  const scene = node as SceneNode;
  const scale = Math.min(2, SCREENSHOT_MAX / Math.max(scene.width, scene.height, 1));
  const bytes = await scene.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
  return {
    kind: "image",
    mediaType: "image/png",
    base64: figma.base64Encode(bytes),
    width: Math.round(scene.width * scale),
    height: Math.round(scene.height * scale),
  };
}

async function designContext() {
  const paintStyles = (await figma.getLocalPaintStylesAsync())
    .map((s) => {
      const p = s.paints[0];
      return p?.type === "SOLID" ? { name: s.name, color: toHex(p.color, p.opacity ?? 1) } : null;
    })
    .filter(Boolean)
    .slice(0, 200);

  const textStyles = (await figma.getLocalTextStylesAsync()).slice(0, 100).map((s) => ({
    name: s.name,
    fontFamily: s.fontName.family,
    fontStyle: s.fontName.style,
    fontSize: s.fontSize,
    lineHeight: s.lineHeight.unit === "PIXELS" ? s.lineHeight.value : undefined,
  }));

  const colorVariables: { name: string; color: string }[] = [];
  for (const v of (await figma.variables.getLocalVariablesAsync("COLOR")).slice(0, 200)) {
    const collection = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
    const value = collection && v.valuesByMode[collection.defaultModeId];
    if (value && typeof value === "object" && "r" in value) {
      colorVariables.push({ name: v.name, color: toHex(value, "a" in value ? value.a : 1) });
    }
  }

  return { paintStyles, textStyles, colorVariables };
}
