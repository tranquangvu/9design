import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchImage } from "../src/assets";
import { generateIllustrations, illustrationMarker, isIllustrationMarker } from "../src/illustrations";

afterEach(() => vi.unstubAllGlobals());

describe("illustrations", () => {
  it("uses placeholders without an image key", async () => {
    const r = await generateIllustrations([{ query: "a person sorting notes", width: 300, height: 200 }], {});
    expect(r.urls).toEqual([null]);
    expect(r.warnings[0]).toMatch(/add an OpenAI or Gemini API key/);
    expect(isIllustrationMarker(illustrationMarker("x"))).toBe(true);
  });

  it("generates with OpenAI at the box's aspect and serves the bytes to the render path", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const bodies: any[] = [];
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      expect(u).toMatch(/^https:\/\/api\.openai\.com\/v1\/images\/generations/);
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ created: 1, data: [{ b64_json: png }] }), {
        headers: { "content-type": "application/json" },
      });
    });
    const r = await generateIllustrations([{ query: "flat illustration of a calm inbox", width: 600, height: 400 }], {
      openai: "sk-test",
    });
    expect(bodies[0]).toMatchObject({ size: "1536x1024", output_format: "png", n: 1 });
    expect(bodies[0].prompt).toContain("flat illustration of a calm inbox");
    expect(r.provider).toBe("OpenAI");
    const asset = await fetchImage(r.urls[0]!);
    expect(asset).toEqual({ kind: "image", base64: png, mime: "image/png" });
  });
});
