import { describe, expect, it } from "vitest";
import { fetchImage } from "../src/assets";
import {
  ASSET_PREFIX,
  brandAssetsPrompt,
  cleanSvg,
  inlineBrandAssets,
  listBrandAssets,
  saveBrandAsset,
} from "../src/brand-assets";
import { parseCsv, parseData } from "../src/data-files";

describe("data files", () => {
  it("parses CSV with quotes, line breaks and typed columns", () => {
    const csv =
      'Name,Price,In stock,Added,Site\n"Desk, oak",249.5,true,2026-01-04,https://a.co\n"Lamp ""Arc""",89,false,2026-02-10,https://b.co\n';
    const t = parseData("products.csv", csv);
    expect(t.columns).toEqual(["Name", "Price", "In stock", "Added", "Site"]);
    expect(t.rows[0]).toEqual({
      Name: "Desk, oak",
      Price: 249.5,
      "In stock": true,
      Added: "2026-01-04",
      Site: "https://a.co",
    });
    expect(t.rows[1]!.Name).toBe('Lamp "Arc"');
    expect(t.kinds).toEqual({ Name: "text", Price: "number", "In stock": "boolean", Added: "date", Site: "url" });
    expect(parseCsv('a,"multi\nline"\n')).toEqual([["a", "multi\nline"]]);
  });

  it("reads semicolon CSV, TSV and keeps zip codes as text", () => {
    expect(parseData("x.csv", "City;Zip\nLyon;06000\n").rows).toEqual([{ City: "Lyon", Zip: "06000" }]);
    expect(parseData("x.tsv", "A\tB\n1\t2\n").rows).toEqual([{ A: 1, B: 2 }]);
  });

  it("finds the records inside JSON and flattens nested fields", () => {
    const json = JSON.stringify({
      data: { users: [{ name: "Ana", plan: { tier: "Pro" }, tags: ["a", "b"] }, { name: "Bo" }] },
    });
    const t = parseData("users.json", json);
    expect(t.columns).toEqual(["name", "plan.tier", "tags"]);
    expect(t.rows).toEqual([
      { name: "Ana", "plan.tier": "Pro", tags: "a, b" },
      { name: "Bo", "plan.tier": null, tags: null },
    ]);
    expect(() => parseData("x.json", '{"a":1}')).toThrow(/no list/);
  });
});

describe("brand assets", () => {
  const project = `brand-${Date.now()}`;
  const svg =
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32" onload="x()"><script>alert(1)</script><a href="https://evil.example"><rect width="120" height="32" fill="#2563EB"/></a></svg>';

  it("cleans uploaded SVGs", () => {
    const clean = cleanSvg(svg);
    expect(clean.startsWith("<svg")).toBe(true);
    expect(clean).not.toMatch(/script|onload|evil/);
    expect(() => cleanSvg("hello")).toThrow(/not an SVG/);
  });

  it("saves a logo once and places it in every render_html", async () => {
    await saveBrandAsset(project, "Logo", { kind: "svg", svg });
    const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
    await saveBrandAsset(project, "app icon", { kind: "image", base64: png, mime: "image/png" });
    await expect(saveBrandAsset(project, "x", { kind: "image", base64: png, mime: "image/webp" })).rejects.toThrow(
      /PNG, JPEG or GIF/,
    );
    expect((await listBrandAssets(project)).map((a) => [a.name, a.kind])).toEqual([
      ["app-icon", "image"],
      ["logo", "svg"],
    ]);
    expect(brandAssetsPrompt(await listBrandAssets(project))).toContain("- logo (SVG, vector)");

    const html = await inlineBrandAssets(
      project,
      '<header><img src="asset:logo" class="h-8 w-auto" alt="Acme"><img src="asset:app-icon" class="size-10"></header>',
    );
    // The SVG is inlined with the img's classes (its own fixed size dropped); the image gets its private URL.
    expect(html).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 32" class="h-8 w-auto" data-name="logo">',
    );
    expect(html).toContain(`src="${ASSET_PREFIX}${project}/app-icon"`);
    expect(await fetchImage(`${ASSET_PREFIX}${project}/app-icon`)).toEqual({
      kind: "image",
      base64: png,
      mime: "image/png",
    });

    await expect(inlineBrandAssets(project, '<img src="asset:wordmark">')).rejects.toThrow(/saved: app-icon, logo/);
    // Replacing a name keeps one file.
    await saveBrandAsset(project, "logo", { kind: "image", base64: png, mime: "image/png" });
    expect((await listBrandAssets(project)).filter((a) => a.name === "logo")).toEqual([
      { name: "logo", kind: "image", file: "logo.png" },
    ]);
  });

  it("never reads outside the project's assets", async () => {
    expect((await fetchImage(`${ASSET_PREFIX}../../etc/passwd`)).kind).toBe("error");
    expect((await fetchImage(`${ASSET_PREFIX}${project}/..%2F..`)).kind).toBe("error");
  });
});
