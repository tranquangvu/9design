import { afterEach, describe, expect, it } from "vitest";
import { clearLibraryCatalog, libraryCatalog } from "../src/library-catalog";

/** Figma's REST API for one library file ("LIB1") holding a Button set, a Logo component and styles. */
function figmaApi(status = 200) {
  const calls: string[] = [];
  const json = (body: unknown) => new Response(JSON.stringify(body), { status });
  const fake = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("https://api.figma.com/v1", "");
    calls.push(path);
    expect((init?.headers as Record<string, string>)["X-Figma-Token"]).toBe("figd_test");
    if (path === "/component_sets/SETKEY") return json({ meta: { key: "SETKEY", file_key: "LIB1" } });
    if (path === "/files/LIB1/component_sets")
      return json({ meta: { component_sets: [{ key: "SETKEY", name: "Button", description: "Primary actions" }] } });
    if (path === "/files/LIB1/components")
      return json({
        meta: {
          components: [
            { key: "V1", name: "Variant=Primary", containing_frame: { containingComponentSet: { name: "Button" } } },
            { key: "LOGO", name: "Logo" },
          ],
        },
      });
    if (path === "/files/LIB1/styles")
      return json({
        meta: {
          styles: [
            { key: "T1", name: "Heading/H1", style_type: "TEXT" },
            { key: "F1", name: "Brand/Primary", style_type: "FILL" },
            { key: "E1", name: "Shadow/MD", style_type: "EFFECT" },
            { key: "G1", name: "Grid/12", style_type: "GRID" },
          ],
        },
      });
    if (path === "/files/LIB1?depth=1") return json({ name: "Acme DS" });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { fake, calls };
}

describe("library catalog", () => {
  afterEach(clearLibraryCatalog);

  it("lists every component and style of the libraries a file uses, as lib: ids", async () => {
    const { fake, calls } = figmaApi();
    const catalog = await libraryCatalog("figd_test", ["SETKEY"], fake);
    expect(catalog).toEqual({
      libraries: ["Acme DS"],
      components: [
        { id: "lib:SETKEY", name: "Button", description: "Primary actions" },
        { id: "lib:LOGO", name: "Logo" }, // variants of a set are not listed on their own
      ],
      textStyles: [{ id: "lib:T1", name: "Heading/H1" }],
      paintStyles: [{ id: "lib:F1", name: "Brand/Primary" }],
      effectStyles: [{ id: "lib:E1", name: "Shadow/MD" }],
    });

    // Cached: a second call asks Figma for nothing.
    const before = calls.length;
    await libraryCatalog("figd_test", ["SETKEY"], fake);
    expect(calls.length).toBe(before);
  });

  it("says why when the token cannot read the library", async () => {
    await expect(libraryCatalog("figd_test", ["SETKEY"], figmaApi(403).fake)).rejects.toThrow(/library_content:read/);
  });

  it("has nothing for keys no library file owns", async () => {
    expect(await libraryCatalog("figd_test", ["NOPE"], figmaApi().fake)).toBeNull();
  });
});
