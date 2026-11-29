import { randomUUID } from "node:crypto";
import { GoogleGenAI, Modality } from "@google/genai";
import OpenAI from "openai";
import { cacheImage } from "./assets";

/**
 * Illustrations for designs: `<img data-illustration="…">` is generated with
 * an image model through the user's own OpenAI or Gemini key, at the aspect
 * ratio of its laid-out box. The bytes are cached under a synthetic URL so the
 * normal render path (fetchImage → plugin asset) picks them up. Without a key,
 * the box keeps a labeled placeholder.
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

const STYLE_HINT =
  "Clean digital illustration for a product interface, no text, no letters, no watermark, plain or transparent background unless the description says otherwise.";

async function openaiImage(key: string, prompt: string, w: number, h: number): Promise<Buffer> {
  const ratio = w / h;
  const size = ratio > 1.2 ? "1536x1024" : ratio < 0.83 ? "1024x1536" : "1024x1024";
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

async function geminiImage(key: string, prompt: string, w: number, h: number): Promise<Buffer> {
  const ai = new GoogleGenAI({ apiKey: key });
  const model = await geminiImageModel(ai);
  if (!model) throw new Error("no Gemini image model is available for this key");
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
  const aspectRatio = ratios.sort(
    (a, b) => Math.abs(Math.log(a[1] / (w / h))) - Math.abs(Math.log(b[1] / (w / h))),
  )[0]![0];
  const res = await ai.models.generateContent({
    model,
    contents: `${prompt}\n${STYLE_HINT}`,
    config: { responseModalities: [Modality.IMAGE], imageConfig: { aspectRatio } },
  });
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error("the image model returned no image");
  return Buffer.from(part.inlineData.data, "base64");
}

/** One image per request, in order (null where none could be made). */
export async function generateIllustrations(
  requests: { query: string; width: number; height: number }[],
  keys: ImageKeys,
): Promise<{ urls: (string | null)[]; warnings: string[]; provider?: string }> {
  const warnings: string[] = [];
  if (!keys.openai && !keys.gemini) {
    if (requests.length)
      warnings.push("Illustrations are placeholders: add an OpenAI or Gemini API key (Models) to generate them.");
    return { urls: requests.map(() => null), warnings };
  }
  const provider = keys.openai ? "OpenAI" : "Gemini";
  const urls: (string | null)[] = [];
  for (const [i, r] of requests.entries()) {
    if (i >= MAX_PER_RENDER) {
      urls.push(null);
      if (i === MAX_PER_RENDER)
        warnings.push(
          `Only the first ${MAX_PER_RENDER} illustrations of a design are generated; the rest are placeholders.`,
        );
      continue;
    }
    try {
      const bytes = keys.openai
        ? await openaiImage(keys.openai, r.query, r.width, r.height)
        : await geminiImage(keys.gemini!, r.query, r.width, r.height);
      const url = `${ILLUSTRATION_PREFIX}${randomUUID()}.png`;
      cacheImage(url, { kind: "image", base64: bytes.toString("base64"), mime: "image/png" });
      urls.push(url);
    } catch (err) {
      urls.push(null);
      warnings.push(`Illustration "${r.query.slice(0, 40)}…" failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { urls, warnings, provider };
}
