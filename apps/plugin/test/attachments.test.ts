import { describe, expect, it } from "vitest";
import { classifyFile } from "../src/ui/attachments";
import { planPdfTiles, tileName } from "../src/ui/pdf";

describe("attaching files and folders", () => {
  it("sorts images, text and what must not travel", () => {
    expect(classifyFile("brand/logo.png", 2_000, "image/png")).toEqual({ kind: "image" });
    expect(classifyFile("brand/spec.md", 2_000, "")).toEqual({ kind: "text" });
    expect(classifyFile("app/src/Button.tsx", 2_000, "")).toEqual({ kind: "text" });
    expect(classifyFile("brand/icon.svg", 2_000, "image/svg+xml")).toEqual({ kind: "text" }); // SVG is markup
    expect(classifyFile("app/.env.local", 100, "")).toMatchObject({ kind: "skip", reason: "may hold secrets" });
    expect(classifyFile("app/certs/server.key", 100, "")).toMatchObject({ kind: "skip", reason: "may hold secrets" });
    expect(classifyFile("app/node_modules/react/index.js", 100, "")).toMatchObject({ kind: "skip", quiet: true });
    expect(classifyFile("docs/brand guide.pdf", 100, "application/pdf")).toEqual({ kind: "pdf" });
    expect(classifyFile("docs/scan.PDF", 90 * 1024 * 1024, "")).toMatchObject({
      kind: "skip",
      reason: expect.stringMatching(/larger than/),
    });
    expect(classifyFile("video.mp4", 100, "video/mp4")).toMatchObject({
      kind: "skip",
      reason: "not an image, PDF, Word or text file",
    });
    expect(classifyFile("brief/Requirements.docx", 40_000, "")).toEqual({ kind: "docx" });
    expect(classifyFile("brief/~$quirements.docx", 162, "")).toMatchObject({ kind: "skip", quiet: true });
    expect(classifyFile("brief/old.doc", 40_000, "application/msword")).toMatchObject({
      kind: "skip",
      reason: expect.stringMatching(/\.docx or PDF/),
    });
    expect(classifyFile("data/huge.json", 900_000, "")).toMatchObject({
      kind: "skip",
      reason: expect.stringMatching(/larger than/),
    });
  });
});

describe("reading a PDF as page images", () => {
  it("renders a tall style guide at a legible width and cuts it into equal tiles", () => {
    // A one-page brand guide, 1440 × 4983 pt, with its type outlined (no text layer).
    const tiles = planPdfTiles([{ width: 1440, height: 4983 }], 8);
    expect(tiles).toHaveLength(4);
    expect(tiles.every((t) => t.width === 1440 && t.height <= 1400 && t.scale === 1)).toBe(true);
    expect(tiles.map((t) => t.y)).toEqual([0, 1246, 2492, 3738]);
    expect(tiles.at(-1)).toMatchObject({ height: 4983 - 3738, part: 4, parts: 4 });
    expect(tileName("Brand Styleguide.pdf", tiles[1]!, 1)).toBe("Brand Styleguide.pdf (part 2 of 4)");
  });

  it("takes whole pages until the image budget runs out", () => {
    // A4 portrait (two tiles each at 1440 px wide) and a landscape slide (one tile).
    const a4 = { width: 595, height: 842 };
    const slide = { width: 960, height: 540 };
    const tiles = planPdfTiles([a4, slide, a4, a4, a4], 6);
    expect(tiles.map((t) => t.page)).toEqual([1, 1, 2, 3, 3]); // page 4 would not fit whole
    expect(tiles[2]).toMatchObject({ page: 2, width: 1440, height: 810, parts: 1 });
    expect(tileName("Deck.pdf", tiles[2]!, 5)).toBe("Deck.pdf, page 2");
    expect(tileName("Deck.pdf", tiles[0]!, 5)).toBe("Deck.pdf, page 1 (part 1 of 2)");
    expect(planPdfTiles([a4], 1)).toEqual([]);
  });
});
