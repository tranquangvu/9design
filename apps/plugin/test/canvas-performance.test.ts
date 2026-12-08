import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckDesignInput, RenderInput } from "@9design/shared";
import { iconAssetKey, type AssetMap } from "@9design/shared/constants";
import { installFakeFigma, type Fake } from "./fake-figma";

/**
 * The canvas code on large inputs: work that is repeated per node (parsing the same icon, resolving
 * every instance in the file, importing the same style) is done once, and tool results stay small.
 */

const fake = installFakeFigma();
const { render } = await import("../src/main/render");
const { checkDesign } = await import("../src/main/check");
const { swapComponents } = await import("../src/main/design");
const { importLibraryStyle, libraryComponentsInUse, forgetLibraryComponentsInUse } =
  await import("../src/main/libraries");

type FigmaApi = Record<string, (...args: never[]) => unknown>;
const api = () => (globalThis as unknown as { figma: FigmaApi }).figma;
const node = (id: string) => fake.nodes.get(id) as unknown as Fake;

beforeEach(() => fake.reset());
afterEach(() => vi.restoreAllMocks());

describe("render: repeated icons", () => {
  const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const assets: AssetMap = {
    [iconAssetKey("lucide:check")]: { kind: "svg", svg: svg("M5 12l5 5L20 7") },
    [iconAssetKey("lucide:x")]: { kind: "svg", svg: svg("M6 6l12 12") },
  };

  it("parses each distinct icon once and places a node for every use", async () => {
    const parse = vi.spyOn(api(), "createNodeFromSvg");
    const icons = ["lucide:check", "lucide:check", "lucide:x", "lucide:check"];
    const result = await render(
      {
        nodes: [
          { id: "list", parent: null, name: "List", type: "frame", layout: "vertical", width: 320 },
          ...icons.map((icon, i) => ({ id: `i${i}`, parent: "list", type: "icon", icon, size: 16 + i })),
        ],
      } as RenderInput,
      assets,
    );

    expect(result.warnings).toEqual([]);
    expect(parse).toHaveBeenCalledTimes(2);
    const placed = icons.map((_, i) => node(result.created[`i${i}`]!));
    expect(new Set(placed.map((n) => n.id)).size).toBe(4);
    // Every use sits in the list at its own size; no parsed original is left over on the page.
    expect(node(result.rootId).children).toEqual(placed);
    expect(placed.map((n) => n.width)).toEqual([16, 17, 18, 19]);
    expect(fake.page.children.map((n) => n.id)).toEqual([result.rootId]);
  });

  it("leaves no parsed icon behind when the render fails", async () => {
    await expect(
      render(
        {
          nodes: [
            { id: "list", parent: null, name: "List", type: "frame", layout: "vertical", width: 320 },
            { id: "a", parent: "list", type: "icon", icon: "lucide:check" },
            { id: "b", parent: "list", type: "instance", componentId: "missing" },
            { id: "c", parent: "list", type: "icon", icon: "lucide:check" },
          ],
        } as RenderInput,
        assets,
      ),
    ).rejects.toThrow(/not a component/);
    expect(fake.page.children).toEqual([]);
  });
});

describe("render: warnings", () => {
  it("caps the warnings it sends back", async () => {
    const result = await render({
      nodes: [
        { id: "s", parent: null, name: "Screen", type: "frame", layout: "vertical", width: 320 },
        ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, parent: "s", type: "svg", svg: "not svg" })),
      ],
    } as RenderInput);
    expect(result.warnings).toHaveLength(31);
    expect(result.warnings.at(-1)).toBe("(+10 more)");
  });
});

describe("check_design: result size", () => {
  it("sends the 20 most severe findings and says how many were left out", async () => {
    const texts = [
      // P2 (10–11px) first in layer order, P1 (under 10px) after: the result still leads with P1.
      ...Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, size: 11 })),
      ...Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, size: 8 })),
    ];
    const root = (
      await render({
        nodes: [
          { id: "s", parent: null, name: "Screen", type: "frame", layout: "vertical", width: 1200, height: 900 },
          ...texts.map((t) => ({ id: t.id, parent: "s", type: "text", text: "Small print", fontSize: t.size })),
        ],
      } as RenderInput)
    ).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);
    const order = { P0: 0, P1: 1, P2: 2, P3: 3 };
    const ranks = result.findings.map((f) => order[f.severity]);

    expect(result.findings).toHaveLength(20);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(result.findings.filter((f) => f.rule === "tiny-text" && f.severity === "P1")).toHaveLength(12);
    // Counts cover every finding, not only the ones sent.
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(20);
    expect(result.note).toContain(`${total - 20} less severe findings were left out`);
  });
});

describe("swap_components", () => {
  it("swaps the old components' own instances without resolving every instance in the file", async () => {
    const component = (name: string) => {
      const c = (api().createComponent as () => Fake & { createInstance(): Fake })();
      c.name = name;
      return c;
    };
    const oldButton = component("Button");
    const newButton = component("Button");
    const badge = component("Badge");
    const screen = fake.frame("Screen");
    const a = oldButton.createInstance();
    const b = oldButton.createInstance();
    const other = badge.createInstance();
    for (const inst of [a, b, other]) screen.appendChild(inst);
    const resolve = vi.spyOn(other as unknown as { getMainComponentAsync(): unknown }, "getMainComponentAsync");

    const result = await swapComponents({ from: [oldButton.id], to: [newButton.id], removeIds: [] });

    expect(result).toEqual({ swapped: 2, removed: 1 });
    expect(resolve).not.toHaveBeenCalled();
    for (const inst of [a, b])
      expect(await (inst as unknown as { getMainComponentAsync(): Promise<unknown> }).getMainComponentAsync()).toBe(
        newButton,
      );
    expect(oldButton.removed).toBe(true);
  });
});

describe("team libraries", () => {
  it("imports a library style once per key, and tries a failed one again", async () => {
    const style = { id: "S:lib", name: "Heading/H1", type: "TEXT" };
    const load = vi
      .spyOn(api(), "importStyleByKeyAsync")
      .mockImplementation(((key: string) =>
        key === "good" ? Promise.resolve(style) : Promise.reject(new Error("no such style"))) as never);

    const [first, second] = await Promise.all([importLibraryStyle("lib:good"), importLibraryStyle("lib:good")]);
    expect(first).toBe(style);
    expect(second).toBe(style);
    expect(await importLibraryStyle("lib:good")).toBe(style);
    expect(load).toHaveBeenCalledTimes(1);

    expect(await importLibraryStyle("lib:bad")).toBeNull();
    expect(await importLibraryStyle("lib:bad")).toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("lists each library component in use once, and keeps the list until something is drawn", async () => {
    const remote = (api().createComponent as () => Fake & { createInstance(): Fake })();
    Object.assign(remote, { name: "Avatar", remote: true, key: "avatar-key" });
    const screen = fake.frame("Screen");
    for (let i = 0; i < 3; i++) screen.appendChild(remote.createInstance());

    forgetLibraryComponentsInUse();
    expect(await libraryComponentsInUse()).toEqual([{ id: "lib:avatar-key", name: "Avatar", properties: {} }]);

    // Cached: a new instance shows up only once the list is dropped (render and update drop it).
    const late = (api().createComponent as () => Fake & { createInstance(): Fake })();
    Object.assign(late, { name: "Chip", remote: true, key: "chip-key" });
    screen.appendChild(late.createInstance());
    expect(await libraryComponentsInUse()).toHaveLength(1);
    forgetLibraryComponentsInUse();
    expect((await libraryComponentsInUse()).map((c) => c.name)).toEqual(["Avatar", "Chip"]);
  });
});
