import type { ServerMessage } from "@9design/shared";
import { describe, expect, it } from "vitest";
import {
  DraftPreview,
  partialScalar,
  partialString,
  ToolInputStream,
  trimPartialHtml,
  withPhotoStandIns,
} from "../src/preview";

describe("partial tool input", () => {
  it("decodes a string field that is still arriving", () => {
    expect(partialString('{"width":393,"html":"<div class=\\"p-4\\">Hi\\nthere', "html")).toBe(
      '<div class="p-4">Hi\nthere',
    );
    expect(partialString('{"html":"done","name":"x"}', "html")).toBe("done");
    expect(partialString('{"html":"caf\\u00e9 \\u00', "html")).toBe("café ");
    expect(partialString('{"html":"ends with a backslash \\', "html")).toBe("ends with a backslash ");
    expect(partialString('{"name":"x"', "html")).toBeNull();
  });

  it("reads scalars only once they are complete", () => {
    expect(partialScalar('{"device":"iphone","width":39', "device")).toBe("iphone");
    expect(partialScalar('{"device":"iphone","width":39', "width")).toBeUndefined();
    expect(partialScalar('{"width":393,"html":"', "width")).toBe(393);
  });

  it("drops a half-written tag", () => {
    expect(trimPartialHtml("<div><p>Hello</p><span cla")).toBe("<div><p>Hello</p>");
    expect(trimPartialHtml("<div>text")).toBe("<div>text");
  });

  it("follows tool_use blocks in Anthropic stream events, MCP names included", () => {
    const seen: [string, string][] = [];
    const ended: string[] = [];
    const s = new ToolInputStream(
      (t, j) => seen.push([t, j]),
      (t) => ended.push(t),
    );
    s.event({
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", name: "mcp__9design__render_html" },
    });
    s.event({
      type: "content_block_delta",
      index: 1,
      delta: { type: "input_json_delta", partial_json: '{"html":"<di' },
    });
    s.event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: 'v>"}' } });
    s.event({ type: "content_block_delta", index: 0, delta: { type: "text_delta" } as any });
    s.event({ type: "content_block_stop", index: 1 });
    expect(seen).toEqual([
      ["render_html", '{"html":"<di'],
      ["render_html", '{"html":"<div>"}'],
    ]);
    expect(ended).toEqual(["render_html"]);
  });
});

describe("photo stand-ins", () => {
  it("gives described photos and illustrations a picture until the real one is found", () => {
    const html = `<img data-photo="couple laughing at a cafe" alt="Maya" class="h-80 w-full object-cover"><img data-illustration="a spark" alt="">`;
    const out = withPhotoStandIns(html);
    expect(out.match(/<img src="data:image\/svg\+xml,/g)).toHaveLength(2);
    expect(out).toContain('data-photo="couple laughing at a cafe"');
  });

  it("leaves images with their own src and plain images alone", () => {
    const html = `<img src="https://example.com/a.png" data-photo="x"><img alt="logo">`;
    expect(withPhotoStandIns(html)).toBe(html);
  });
});

describe("draft preview", () => {
  const body = (n: number) =>
    `<div class="flex flex-col gap-4 p-6">${'<section class="h-20 rounded-xl bg-slate-200"></section>'.repeat(n)}`;
  const json = (n: number) => JSON.stringify({ device: "iphone", html: body(n) }).replace(/"}$/, "");

  it("shows the HTML as it grows, then clears when the call is complete", async () => {
    const sent: ServerMessage[] = [];
    const shots: { width: number; document: string }[] = [];
    const preview = new DraftPreview({
      projectId: "preview-test",
      send: (m) => sent.push(m),
      everyMs: 10,
      render: async (document, width) => {
        shots.push({ width, document });
        return { base64: "jpeg", width: 393, height: 852 };
      },
    });
    preview.input("render_html", json(1)); // too short to show
    preview.input("render_html", json(12));
    await new Promise((r) => setTimeout(r, 60));
    expect(shots).toHaveLength(1);
    expect(shots[0]!.width).toBe(393); // the device's width
    expect(shots[0]!.document).toContain('data-name="Status bar"'); // drawn on the device
    expect(sent).toEqual([{ type: "draft_preview", image: "jpeg", width: 393, height: 852 }]);

    preview.input("render_html", json(12) + "x"); // barely grew: not worth another shot
    await new Promise((r) => setTimeout(r, 40));
    expect(shots).toHaveLength(1);

    preview.end("render_html");
    expect(sent.at(-1)).toEqual({ type: "draft_preview", image: null });
    preview.input("update", "{}"); // other tools are not previewed
    preview.stop();
    expect(sent.filter((m: any) => m.image === null)).toHaveLength(1);
  });
});
