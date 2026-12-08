import { createHash } from "node:crypto";
import { GoogleGenAI, Modality } from "@google/genai";
import OpenAI from "openai";
import type { ProviderId } from "@9design/shared";
import { cacheImage } from "./assets";

/**
 * Illustrations for designs follow the model the user picked for the prompt:
 *  - An OpenAI or Gemini API model: `<img data-illustration="…">` is generated
 *    with that provider's image model and the same key, at the aspect ratio of
 *    its laid-out box. The bytes are cached under a synthetic URL so the normal
 *    render path (fetchImage → plugin asset) picks them up.
 *  - Any other model (Claude, Claude Code, Codex, OpenAI-compatible): the model
 *    draws the illustration itself as inline `<svg data-illustration="…">`,
 *    which becomes an editable vector layer. An `<img data-illustration>` then
 *    keeps a labeled placeholder and the model is told to draw it.
 */

export const ILLUSTRATION_PREFIX = "https://illustration.9design.invalid/";
export const illustrationMarker = (query: string) => ILLUSTRATION_PREFIX + encodeURIComponent(query.slice(0, 300));
export const isIllustrationMarker = (url: string) => url.startsWith(ILLUSTRATION_PREFIX);
const MAX_PER_RENDER = 4;
const OPENAI_MODEL = process.env.NINEDESIGN_OPENAI_IMAGE_MODEL || "gpt-image-2";

export interface ImageKeys {
  openai?: string;
  gemini?: string;
}

/** How the prompt's model makes illustrations: its provider's image model, or drawn by itself as SVG. */
export type IllustrationMode = "openai" | "gemini" | "draw";

/**
 * Only the prompt's own provider is used: an image model is never called with another provider's
 * key behind the user's choice. Outside a turn (an MCP client's own model), the model draws.
 */
export const illustrationMode = (provider: ProviderId | undefined): IllustrationMode =>
  provider === "openai" || provider === "gemini" ? provider : "draw";

/** The line in a turn's <context> that tells the model how to make illustrations. */
export function illustrationContext(mode: IllustrationMode): string {
  return mode === "draw"
    ? 'Illustrations: draw them yourself as inline <svg data-illustration="…" viewBox="…"> (load the illustration skill); this model has no image model.'
    : `Illustrations: <img data-illustration="…"> is generated with this prompt's ${mode === "openai" ? "OpenAI" : "Gemini"} image model.`;
}

const STYLE_HINT =
  "Clean digital illustration for a product interface, no text, no letters, no watermark, plain or transparent background unless the description says otherwise.";

/** The OpenAI image size for a box: the closest of its three. */
const openaiSize = (w: number, h: number) => (w / h > 1.2 ? "1536x1024" : w / h < 0.83 ? "1024x1536" : "1024x1024");

async function openaiImage(key: string, prompt: string, w: number, h: number): Promise<Buffer> {
  const size = openaiSize(w, h);
  const client = new OpenAI({ apiKey: key });
  const res = await client.images.generate({
    model: OPENAI_MODEL,
    prompt: `${prompt}\n${STYLE_HINT}`,
    size,
    quality: "medium",
    output_format: "png",
    n: 1,
  });
  const b64 = res.data?.[0]?.b64_json;
  if (!b64) throw new Error("the image model returned no image");
  return Buffer.from(b64, "base64");
}

let geminiModel: string | null | undefined;
async function geminiImageModel(ai: GoogleGenAI): Promise<string | null> {
  if (geminiModel !== undefined) return geminiModel;
  const ids: string[] = [];
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    const id = (m.name ?? "").replace(/^models\//, "");
    if (/image/.test(id) && id.startsWith("gemini") && (m.supportedActions ?? []).includes("generateContent"))
      ids.push(id);
  }
  geminiModel = ids.sort().reverse()[0] ?? null;
  return geminiModel;
}

/** The Gemini aspect ratio closest to a box's. */
function geminiRatio(w: number, h: number): string {
  const ratios: [string, number][] = [
    ["1:1", 1],
    ["3:2", 1.5],
    ["2:3", 2 / 3],
    ["4:3", 4 / 3],
    ["3:4", 0.75],
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
    ["21:9", 21 / 9],
  ];
  return ratios.sort((a, b) => Math.abs(Math.log(a[1] / (w / h))) - Math.abs(Math.log(b[1] / (w / h))))[0]![0];
}

async function geminiImage(key: string, prompt: string, w: number, h: number): Promise<Buffer> {
  const ai = new GoogleGenAI({ apiKey: key });
  const model = await geminiImageModel(ai);
  if (!model) throw new Error("no Gemini image model is available for this key");
  const aspectRatio = geminiRatio(w, h);
  const res = await ai.models.generateContent({
    model,
    contents: `${prompt}\n${STYLE_HINT}`,
    config: { responseModalities: [Modality.IMAGE], imageConfig: { aspectRatio } },
  });
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error("the image model returned no image");
  return Buffer.from(part.inlineData.data, "base64");
}

/** Generated images by provider, shape and description, most recently used last (in flight too). */
const generated = new Map<string, Promise<Buffer>>();
const GENERATED_MAX = 16;

/** The image for this key, made at most once while it stays among the recent ones; a failure is not kept. */
function generatedOnce(key: string, make: () => Promise<Buffer>): Promise<Buffer> {
  let image = generated.get(key);
  if (image) generated.delete(key);
  else {
    image = make();
    image.catch(() => generated.get(key) === image && generated.delete(key));
  }
  generated.set(key, image);
  while (generated.size > GENERATED_MAX) generated.delete(generated.keys().next().value!);
  return image;
}

/** One image per request, in order (null where none could be made). */
export async function generateIllustrations(
  requests: { query: string; width: number; height: number }[],
  keys: ImageKeys,
): Promise<{ urls: (string | null)[]; warnings: string[]; provider?: string }> {
  const warnings: string[] = [];
  if (!keys.openai && !keys.gemini) {
    if (requests.length)
      warnings.push(
        'Illustrations are placeholders: this model has no image model. Draw each one yourself: replace the <img data-illustration> with an inline <svg data-illustration="…" viewBox="…"> of the same size (the illustration skill).',
      );
    return { urls: requests.map(() => null), warnings };
  }
  const provider = keys.openai ? "OpenAI" : "Gemini";
  if (requests.length > MAX_PER_RENDER)
    warnings.push(
      `Only the first ${MAX_PER_RENDER} illustrations of a design are generated; the rest are placeholders.`,
    );
  // Each image model call takes seconds: run them together, and reuse one made for the same
  // description and shape (every width of a responsive design, a redraw of the same screen).
  const urls = await Promise.all(
    requests.map(async (r, i) => {
      if (i >= MAX_PER_RENDER) return null;
      const shape = keys.openai ? openaiSize(r.width, r.height) : geminiRatio(r.width, r.height);
      const key = `${provider}|${shape}|${r.query}`;
      try {
        const bytes = await generatedOnce(key, () =>
          keys.openai
            ? openaiImage(keys.openai, r.query, r.width, r.height)
            : geminiImage(keys.gemini!, r.query, r.width, r.height),
        );
        const url = `${ILLUSTRATION_PREFIX}${createHash("sha256").update(key).digest("hex").slice(0, 32)}.png`;
        // Cached again on every use: the image cache may have let it go since it was made.
        cacheImage(url, { kind: "image", base64: bytes.toString("base64"), mime: "image/png" });
        return url;
      } catch (err) {
        warnings.push(`Illustration "${r.query.slice(0, 40)}…" failed: ${err instanceof Error ? err.message : err}`);
        return null;
      }
    }),
  );
  return { urls, warnings, provider };
}
