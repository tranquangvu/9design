import { afterEach, describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { writePrivate } from "../src/config";
import { photoTipDue } from "../src/local-tools";
import { findPhotos, isPhotoMarker, markerQuery, photoMarker, reportUse } from "../src/photos";
import { projectDir } from "../src/sessions";

const unsplash = (id: string, width: number, height: number) => ({
  id,
  width,
  height,
  urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=abc` },
  user: { name: `Author ${id}`, links: { html: `https://unsplash.com/@a${id}` } },
  links: { download_location: `https://api.unsplash.com/photos/${id}/download?ixid=abc` },
});

afterEach(() => vi.unstubAllGlobals());

describe("photos: content-aware search", () => {
  it("round-trips the marker URL used between layout and render", () => {
    const url = photoMarker("barista pouring latte art, warm light");
    expect(isPhotoMarker(url)).toBe(true);
    expect(markerQuery(url)).toBe("barista pouring latte art, warm light");
    expect(() => new URL(url)).not.toThrow();
  });

  it("searches Unsplash by orientation, picks the closest shape, does not repeat a photo and asks for a 2× crop", async () => {
    const requests: { url: string; auth: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
      requests.push({ url, auth: init.headers.Authorization! });
      return new Response(
        JSON.stringify({
          results: [unsplash("tall", 800, 1200), unsplash("wide", 1600, 900), unsplash("pano", 2000, 800)],
        }),
        { status: 200 },
      );
    });
    const { photos, warnings } = await findPhotos(
      [
        { query: "cafe interior", width: 1440, height: 810 },
        { query: "cafe interior", width: 1440, height: 810 },
      ],
      { unsplash: "KEY" },
    );
    expect(warnings).toEqual([]);
    const search = new URL(requests[0]!.url);
    expect(search.host).toBe("api.unsplash.com");
    expect(search.searchParams.get("orientation")).toBe("landscape");
    expect(requests[0]!.auth).toBe("Client-ID KEY");
    expect(requests.length).toBe(1); // the second box reuses the cached search
    // 16:9 box → the 16:9 photo first, then the next best one (no repeats).
    expect(photos[0]!.url).toContain("photo-wide");
    expect(photos[1]!.url).not.toContain("photo-wide");
    const sized = new URL(photos[0]!.url);
    expect([sized.searchParams.get("w"), sized.searchParams.get("h"), sized.searchParams.get("fit")]).toEqual([
      "2400",
      "1350",
      "crop",
    ]);
    expect(photos[0]!.credit).toMatch(
      /^Photo by Author wide on Unsplash \(https:\/\/unsplash\.com\/@awide\?utm_source=9design/,
    );
  });

  it("falls back to Pexels when Unsplash finds nothing, and to placeholders without keys", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("unsplash")
        ? new Response(JSON.stringify({ results: [] }))
        : new Response(
            JSON.stringify({
              photos: [
                {
                  id: 7,
                  width: 1000,
                  height: 1000,
                  url: "https://www.pexels.com/photo/7",
                  photographer: "Pat",
                  src: { original: "https://images.pexels.com/photos/7/a.jpeg" },
                },
              ],
            }),
          ),
    );
    const both = await findPhotos([{ query: "plant", width: 300, height: 300 }], { unsplash: "U", pexels: "P" });
    expect(both.photos[0]).toMatchObject({
      source: "pexels",
      credit: "Photo by Pat on Pexels (https://www.pexels.com/photo/7)",
    });
    expect(new URL(both.photos[0]!.url).searchParams.get("w")).toBe("600");

    const none = await findPhotos([{ query: "Plant on a desk", width: 300, height: 200 }], {});
    expect(none.photos[0]).toMatchObject({
      source: "placeholder",
      url: "https://picsum.photos/seed/plant-on-a-desk/600/400",
    });
    expect(none.warnings[0]).toMatch(/add an Unsplash or Pexels key/);
  });

  it("reports Unsplash downloads only to Unsplash's API host", async () => {
    const hits: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      hits.push(url);
      return new Response("{}");
    });
    reportUse(
      [
        { url: "x", credit: "c", source: "unsplash", downloadLocation: "https://api.unsplash.com/photos/1/download" },
        { url: "x", credit: "c", source: "unsplash", downloadLocation: "https://evil.example/steal" },
      ],
      { unsplash: "KEY" },
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(hits).toEqual(["https://api.unsplash.com/photos/1/download"]);
  });
});

describe("photos: telling the user about keys", () => {
  it("says it once per project, and not again after a restart", async () => {
    const project = `photo-tip-${Date.now()}`;
    expect(await photoTipDue(project)).toBe(true);
    expect(await photoTipDue(project)).toBe(false);

    // A project told in an earlier run: its marker file is there, the in-memory set is not.
    const earlier = `photo-tip-earlier-${Date.now()}`;
    await writePrivate(join(projectDir(earlier), "photo-tip-shown"), "");
    expect(await photoTipDue(earlier)).toBe(false);
  });
});
