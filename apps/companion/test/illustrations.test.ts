import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchImage } from "../src/assets";
import {
  generateIllustrations,
  illustrationContext,
  illustrationMarker,
  illustrationMode,
  isIllustrationMarker,
} from "../src/illustrations";
import { formatUserMessage } from "../src/prompt";

afterEach(() => vi.unstubAllGlobals());

describe("illustrations", () => {
  it("follows the prompt's model: its own image model, or drawn as SVG", () => {
    expect(illustrationMode("openai")).toBe("openai");
    expect(illustrationMode("gemini")).toBe("gemini");
    for (const p of ["anthropic", "claude-code", "codex", "compatible", undefined] as const)
      expect(illustrationMode(p)).toBe("draw");
    expect(illustrationContext("draw")).toMatch(/inline <svg data-illustration/);
    expect(illustrationContext("gemini")).toMatch(/Gemini image model/);
    // The line goes in the volatile <context>, so the cached system prompt stays the same across models.
    const message = formatUserMessage(
      "Design onboarding",
      { fileName: "F", pageName: "P", selection: [] },
      undefined,
      illustrationContext("draw"),
    );
    expect(message).toMatch(/^<context>\nFile: F\nPage: P\nIllustrations: draw them yourself/);
  });

  it("tells a model without an image model to draw, and keeps placeholders", async () => {
    const r = await generateIllustrations([{ query: "a person sorting notes", width: 300, height: 200 }], {});
    expect(r.urls).toEqual([null]);
    expect(r.warnings[0]).toMatch(/Draw each one yourself.*<svg data-illustration/);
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

  it("makes an image once per description and shape, all of a design's at the same time", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    let calls = 0;
    let open = 0;
    let most = 0;
    vi.stubGlobal("fetch", async () => {
      calls++;
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 20));
      open--;
      return new Response(JSON.stringify({ created: 1, data: [{ b64_json: png }] }), {
        headers: { "content-type": "application/json" },
      });
    });
    const keys = { openai: "sk-test" };
    const first = await generateIllustrations(
      [
        { query: "a fox reading a map", width: 600, height: 400 },
        { query: "a heron at dawn", width: 300, height: 300 },
      ],
      keys,
    );
    expect(calls).toBe(2);
    expect(most).toBe(2);
    // The same design at another width (same shapes), or drawn again: nothing is generated anew.
    const again = await generateIllustrations([{ query: "a fox reading a map", width: 900, height: 560 }], keys);
    expect(calls).toBe(2);
    expect(again.urls[0]).toBe(first.urls[0]);
    expect(await fetchImage(again.urls[0]!)).toEqual({ kind: "image", base64: png, mime: "image/png" });
    // Another shape is another image.
    await generateIllustrations([{ query: "a fox reading a map", width: 300, height: 600 }], keys);
    expect(calls).toBe(3);
  });
});
