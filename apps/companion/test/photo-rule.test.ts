import { describe, expect, it } from "vitest";
import { isStockUrl, projectStockPhotos, saveProjectStockPhotos, stockPhotoUses } from "../src/photo-rule";
import { photoMarker } from "../src/photos";

describe("no stock photos", () => {
  it("finds described photos and stock images, never drawn or generated illustrations", () => {
    const nodes = [
      { id: "a", type: "image", url: photoMarker("barista") },
      { id: "b", type: "image", url: "https://images.pexels.com/photos/1/a.jpeg" },
      { id: "c", type: "frame", fill: [{ type: "image", url: "https://picsum.photos/seed/x/800/600" }] },
      { id: "d", type: "image", url: "https://cdn.example.com/logo.png" },
    ];
    const photos = [
      { query: "barista", kind: "photo" as const },
      { query: "a spark", kind: "illustration" as const },
    ];
    expect(stockPhotoUses(nodes, photos)).toEqual([
      'data-photo "barista"',
      "image https://images.pexels.com/photos/1/a.jpeg",
      "image https://picsum.photos/seed/x/800/600",
    ]);
    expect(stockPhotoUses([nodes[3]!], [])).toEqual([]);
    expect(isStockUrl("https://plus.unsplash.com/premium.jpg")).toBe(true);
    expect(isStockUrl("https://notunsplash.com/a.jpg")).toBe(false);
    expect(isStockUrl("not a url")).toBe(false);
  });

  it("keeps the project's rule until the user allows photos again", async () => {
    expect(await projectStockPhotos("photo-rule-test")).toBe(true);
    await saveProjectStockPhotos("photo-rule-test", false);
    expect(await projectStockPhotos("photo-rule-test")).toBe(false);
    await saveProjectStockPhotos("photo-rule-test", true);
    expect(await projectStockPhotos("photo-rule-test")).toBe(true);
  });
});
