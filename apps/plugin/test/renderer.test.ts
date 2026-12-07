import { beforeEach, describe, expect, it } from "vitest";
import type { RenderInput } from "@9design/shared";
import { installFakeFigma, type Fake } from "./fake-figma";

/**
 * The canvas code (`src/main`) running against a fake Figma: the tree it builds, what comes back
 * through `get_selection`, and the prototype it has to keep when a screen is redrawn. The fake must
 * be installed before the modules are imported, so they are imported here, not at the top.
 */

const fake = installFakeFigma();
const { render } = await import("../src/main/render");
const { serializeSelection } = await import("../src/main/serialize");
const { LINK_KEY } = await import("../src/main/flow");
const { matchMainOpacities } = await import("../src/main/design");

const card = (withCta = true): RenderInput["nodes"] =>
  [
    {
      id: "a",
      parent: null,
      name: "Card",
      type: "frame",
      layout: "vertical",
      gap: 16,
      padding: 24,
      width: 320,
      height: "hug",
      fill: "#FFFFFF",
      radius: 12,
    },
    { id: "b", parent: "a", name: "Title", type: "text", text: "Upgrade to Pro", fontSize: 20, color: "#111111" },
    ...(withCta
      ? [
          {
            id: "c",
            parent: "a",
            name: "Cta",
            type: "frame",
            layout: "horizontal",
            width: "fill",
            height: 40,
            link: "checkout",
          },
        ]
      : []),
  ] as RenderInput["nodes"];

const node = (id: string) => fake.nodes.get(id) as unknown as Fake;
const child = (parentId: string, name: string) => node(parentId).children.find((c) => c.name === name) as Fake;

beforeEach(() => fake.reset());

describe("render", () => {
  it("builds the tree with the layout, spacing and text the DSL asked for", async () => {
    const result = await render({ nodes: card() } as RenderInput);
    const root = node(result.rootId);

    expect(result.warnings).toEqual([]);
    expect(root.name).toBe("Card");
    expect(root.layoutMode).toBe("VERTICAL");
    expect(root.itemSpacing).toBe(16);
    expect([root.paddingTop, root.paddingRight, root.paddingBottom, root.paddingLeft]).toEqual([24, 24, 24, 24]);
    expect(root.cornerRadius).toBe(12);
    expect(root.children.map((c) => c.name)).toEqual(["Title", "Cta"]);
    expect(child(result.rootId, "Title").characters).toBe("Upgrade to Pro");
    expect(child(result.rootId, "Title").fontSize).toBe(20);
  });

  it("keeps the frame it was asked for when same-named variants become a set", async () => {
    // A horizontal frame holding two states of one component: the set must not be promoted out of it.
    const chip = (id: string, variant: string, fill: string): RenderInput["nodes"][number] => ({
      id,
      parent: "s",
      name: "Chip",
      type: "frame",
      component: "Chip",
      variant,
      layout: "horizontal",
      padding: 8,
      fill,
    });
    const result = await render({
      nodes: [
        { id: "s", parent: null, name: "Chips", type: "frame", layout: "horizontal", gap: 16, fill: "#FFFFFF" },
        chip("d", "State=Default", "#F4F4F5"),
        chip("h", "State=Hover", "#E4E4E7"),
      ],
    } as RenderInput);

    const root = node(result.rootId);
    // The root is what the caller gets back and what render reads after this: it has to survive.
    expect(root.removed).toBe(false);
    expect(root.name).toBe("Chips");
    expect(root.children.map((c) => c.name)).toEqual(["Chip"]);
    expect(root.children[0]!.type).toBe("COMPONENT_SET");
    expect(result.components?.map((c) => c.name)).toEqual(["Chip"]);
  });

  it("keeps a token's opacity on frames that become components", async () => {
    fake.variable("destructive", "COLOR");
    const button = (id: string, variant: string): RenderInput["nodes"][number] => ({
      id,
      parent: "s",
      name: "Button",
      type: "frame",
      component: "Button",
      variant,
      layout: "horizontal",
      padding: 8,
      fill: "$destructive/10",
    });
    const result = await render({
      nodes: [
        { id: "s", parent: null, name: "Buttons", type: "frame", layout: "horizontal", gap: 16 },
        button("d", "Variant=Destructive"),
        button("h", "Variant=Destructive Hover"),
      ],
    } as RenderInput);

    const set = node(result.rootId).children[0]!;
    expect(set.type).toBe("COMPONENT_SET");
    for (const variant of set.children) {
      expect(variant.fills).toEqual([expect.objectContaining({ opacity: 0.1, boundVariables: expect.anything() })]);
    }
  });

  it("gives a new instance's layers the token opacities of its main component", () => {
    const bound = (opacity: number) => ({
      type: "SOLID",
      color: { r: 1, g: 0, b: 0 },
      opacity,
      boundVariables: { color: { type: "VARIABLE_ALIAS", id: "v" } },
    });
    const tree = (opacity: number) => {
      const root = figma.createFrame();
      const label = figma.createFrame();
      root.appendChild(label);
      root.fills = [bound(opacity)] as Paint[];
      label.fills = [bound(opacity)] as Paint[];
      return root;
    };
    const main = tree(0.1);
    const inst = tree(1);

    matchMainOpacities(inst, main);

    expect(inst.fills).toEqual([expect.objectContaining({ opacity: 0.1 })]);
    expect((inst.children[0] as FrameNode).fills).toEqual([expect.objectContaining({ opacity: 0.1 })]);
  });

  it("marks a layer's flow link so link_flow can wire it later", async () => {
    const result = await render({ nodes: card() } as RenderInput);
    expect(child(result.rootId, "Cta").getPluginData(LINK_KEY)).toBe("checkout");
  });

  it("rotates an absolute layer the other way round, and reads the angle back", async () => {
    const result = await render({
      nodes: [
        { id: "a", parent: null, name: "Card", type: "frame", layout: "vertical", width: 400, height: 300 },
        {
          id: "b",
          parent: "a",
          name: "Ribbon",
          type: "frame",
          layout: "none",
          position: "absolute",
          x: 30,
          y: 13,
          width: 200,
          height: 100,
          rotation: 10,
        },
      ],
    } as RenderInput);

    // The DSL counts clockwise like CSS; Figma counts counterclockwise.
    expect(result.warnings).toEqual([]);
    expect(child(result.rootId, "Ribbon").rotation).toBe(-10);
    const { nodes } = await serializeSelection([result.rootId]);
    expect((nodes as Record<string, unknown>[])[1]).toMatchObject({ x: 30, y: 13, rotation: 10 });
  });

  it("warns instead of rotating a layer that sits in an auto-layout flow", async () => {
    const result = await render({
      nodes: [
        { id: "a", parent: null, name: "Row", type: "frame", layout: "horizontal", width: 400, height: 100 },
        { id: "b", parent: "a", name: "Tile", type: "frame", layout: "none", width: 80, height: 80, rotation: 6 },
      ],
    } as RenderInput);

    expect(child(result.rootId, "Tile").rotation).toBe(0);
    expect(result.warnings).toEqual([expect.stringContaining("sits in an auto-layout flow")]);
  });

  it("places grid children by cell, auto-placing the ones that name none", async () => {
    const tile = (id: string, name: string, over: Record<string, unknown> = {}) => ({
      id,
      parent: "g",
      name,
      type: "frame",
      layout: "none",
      width: "fill",
      height: 80,
      ...over,
    });
    const result = await render({
      nodes: [
        {
          id: "g",
          parent: null,
          name: "Grid",
          type: "frame",
          layout: "grid",
          columns: 2,
          columnSizes: ["fill", 200],
          gap: 16,
          columnGap: 24,
          width: 400,
          height: "hug",
        },
        tile("a", "Wide", { columnSpan: 2 }),
        tile("b", "B"),
        tile("c", "C"),
        // An explicit cell, two rows past the auto-placed ones.
        tile("d", "D", { row: 3, column: 1 }),
      ],
    } as unknown as RenderInput);

    const grid = node(result.rootId);
    expect(result.warnings).toEqual([]);
    expect(grid.layoutMode).toBe("GRID");
    expect([grid.gridColumnCount, grid.gridRowCount]).toEqual([2, 4]);
    expect([grid.gridRowGap, grid.gridColumnGap]).toEqual([16, 24]);
    // Tracks follow the frame's own sizing: a fixed-width grid can hold a flexible column.
    expect(grid.gridColumnSizes.map((t) => `${t.type}${t.value ?? ""}`)).toEqual(["FLEX", "FIXED200"]);
    expect(grid.gridRowSizes.map((t) => t.type)).toEqual(["HUG", "HUG", "HUG", "HUG"]);

    const cell = (name: string) => {
      const c = child(result.rootId, name);
      return `${c.gridRowAnchorIndex},${c.gridColumnAnchorIndex} ${c.gridRowSpan}x${c.gridColumnSpan}`;
    };
    // The wide tile takes both columns, so the next two start on the row below it.
    expect([cell("Wide"), cell("B"), cell("C"), cell("D")]).toEqual(["0,0 1x2", "1,0 1x1", "1,1 1x1", "3,1 1x1"]);

    const { nodes } = await serializeSelection([result.rootId]);
    const read = nodes as Record<string, unknown>[];
    expect(read[0]).toMatchObject({ layout: "grid", columns: 2, gap: 16, columnGap: 24, columnSizes: ["fill", 200] });
    expect(read[1]).toMatchObject({ row: 0, column: 0, columnSpan: 2 });
    expect(read[4]).toMatchObject({ row: 3, column: 1 });
  });

  it("refuses a tree that is not one rooted list", async () => {
    await expect(render({ nodes: [] } as unknown as RenderInput)).rejects.toThrow(/exactly one root/);
    await expect(
      render({
        nodes: [
          { id: "a", parent: null, name: "A", type: "frame" },
          { id: "a", parent: null, name: "B", type: "frame" },
        ],
      } as unknown as RenderInput),
    ).rejects.toThrow(/Duplicate id/);
  });
});

describe("get_selection", () => {
  it("reads the rendered tree back as DSL, link included", async () => {
    const result = await render({ nodes: card() } as RenderInput);
    const { nodes } = await serializeSelection([result.rootId]);

    const [root, title, cta] = nodes as Record<string, unknown>[];
    expect(root).toMatchObject({ type: "frame", layout: "vertical", gap: 16, padding: 24 });
    expect(title).toMatchObject({ type: "text", text: "Upgrade to Pro", fontSize: 20 });
    expect(cta).toMatchObject({ name: "Cta", link: "checkout" });
  });

  it("says so when the layers are gone instead of returning an empty tree", async () => {
    expect(await serializeSelection(["9:999"])).toMatchObject({ note: "None of these layers were found." });
  });

  it("reports what the layers already do in the prototype", async () => {
    const screen = await render({ nodes: card() } as RenderInput);
    const next = await render({ nodes: card(false) } as RenderInput);
    const cta = child(screen.rootId, "Cta");
    await cta.setReactionsAsync([
      {
        trigger: { type: "ON_CLICK" },
        actions: [{ type: "NODE", destinationId: next.rootId, navigation: "OVERLAY" }],
      },
      { trigger: { type: "AFTER_TIMEOUT", timeout: 1.5 }, actions: [{ type: "BACK" }] },
    ]);

    const { interactions } = await serializeSelection([screen.rootId]);

    expect(interactions).toEqual([
      {
        nodeId: cta.id,
        layer: "Cta",
        trigger: "click",
        action: "overlay",
        targetId: next.rootId,
        target: "Card",
      },
      { nodeId: cta.id, layer: "Cta", trigger: "after-delay", action: "back", delayMs: 1500 },
    ]);
  });

  it("leaves interactions out when the layers do nothing", async () => {
    const screen = await render({ nodes: card() } as RenderInput);
    expect(await serializeSelection([screen.rootId])).not.toHaveProperty("interactions");
  });
});

describe("replacing a screen keeps its prototype", () => {
  /** A screen, a second screen it leads to, and a nav button on the page that leads into it. */
  const scene = async () => {
    const screen = await render({ nodes: card() } as RenderInput);
    const next = await render({ nodes: card(false) } as RenderInput);
    const cta = child(screen.rootId, "Cta");
    await cta.setReactionsAsync([
      {
        trigger: { type: "ON_CLICK" },
        actions: [{ type: "NODE", destinationId: next.rootId, navigation: "NAVIGATE" }],
      },
    ]);
    const nav = fake.frame("Nav");
    await nav.setReactionsAsync([
      {
        trigger: { type: "ON_CLICK" },
        actions: [{ type: "NODE", destinationId: screen.rootId, navigation: "NAVIGATE" }],
      },
    ]);
    return { screen, next, nav };
  };

  it("moves the interactions of the replaced layers to the new ones", async () => {
    const { screen, next } = await scene();
    const redrawn = await render({ nodes: card(), replaceId: screen.rootId } as RenderInput);

    expect(redrawn.rootId).not.toBe(screen.rootId);
    const reactions = child(redrawn.rootId, "Cta").reactions as { actions: { destinationId: string }[] }[];
    // The destination is another screen, outside the subtree: it stays as it was.
    expect(reactions[0]!.actions[0]!.destinationId).toBe(next.rootId);
    expect(redrawn.warnings).toEqual([]);
  });

  it("re-points the interactions that led into the screen from elsewhere", async () => {
    const { screen, nav } = await scene();
    const redrawn = await render({ nodes: card(), replaceId: screen.rootId } as RenderInput);

    const reactions = nav.reactions as { actions: { destinationId: string }[] }[];
    expect(reactions[0]!.actions[0]!.destinationId).toBe(redrawn.rootId);
  });

  it("keeps a layer that follows a variable following it", async () => {
    const screen = await render({ nodes: card() } as RenderInput);
    const cart = fake.variable("cart", "STRING");
    child(screen.rootId, "Title").setBoundVariable("characters", cart);

    const redrawn = await render({ nodes: card(), replaceId: screen.rootId } as RenderInput);
    expect(child(redrawn.rootId, "Title").boundVariables.characters).toEqual({
      type: "VARIABLE_ALIAS",
      id: cart.id,
    });
  });

  it("warns instead of dropping the prototype of a layer the edit removed", async () => {
    const { screen } = await scene();
    const redrawn = await render({ nodes: card(false), replaceId: screen.rootId } as RenderInput);

    expect(redrawn.warnings.join(" ")).toMatch(/Could not keep the prototype of 1 layer/);
  });

  it("matches a layer the model moved by its path of names", async () => {
    const screen = await render({ nodes: card() } as RenderInput);
    const cta = child(screen.rootId, "Cta");
    await cta.setReactionsAsync([{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }]);

    // The edit puts the call to action first; its index changes, its name does not.
    const moved = card() as Record<string, unknown>[];
    const redrawn = await render({ nodes: [moved[0]!, moved[2]!, moved[1]!], replaceId: screen.rootId } as RenderInput);

    expect(child(redrawn.rootId, "Cta").reactions).toHaveLength(1);
    expect(redrawn.warnings).toEqual([]);
  });
});
