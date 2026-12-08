import { beforeEach, describe, expect, it } from "vitest";
import type {
  ApplyDesignSystemInput,
  AuditInput,
  CheckDesignInput,
  FindLayersInput,
  PrototypeInput,
  RenderInput,
  UpdateInput,
} from "@9design/shared";
import { installFakeFigma, type Fake } from "./fake-figma";

/**
 * The canvas tools around the renderer: `find_layers` (change once, apply everywhere), `update`
 * (property edits in place) and the prototype variables that carry a prototype's state.
 */

const fake = installFakeFigma();
const { render } = await import("../src/main/render");
const { findLayers } = await import("../src/main/find");
const { update } = await import("../src/main/update");
const { PrototypeVariables } = await import("../src/main/proto-vars");
const { auditDesignSystem } = await import("../src/main/audit");
const { checkDesign } = await import("../src/main/check");
const { runTool, screenshotScale } = await import("../src/main/tools");
const { applyDesignSystem } = await import("../src/main/design");
const { prototype } = await import("../src/main/motion");

const screen = async (name: string, price: string): Promise<string> => {
  const result = await render({
    nodes: [
      { id: "s", parent: null, name, type: "frame", layout: "vertical", width: 390, height: 844 },
      { id: "p", parent: "s", name: "Price", type: "text", text: price },
      { id: "t", parent: "s", name: "Tagline", type: "text", text: "Everything you need" },
      { id: "b", parent: "s", name: "Primary button", type: "frame", layout: "horizontal", fill: "#2563EB" },
    ],
  } as RenderInput);
  return result.rootId;
};

const names = (matches: { name: string }[]) => matches.map((m) => m.name).sort();

beforeEach(() => fake.reset());

describe("find_layers", () => {
  it("finds the same layer on every screen of the page", async () => {
    await screen("Pricing", "$12");
    await screen("Checkout", "$12");

    const found = await findLayers({ name: "Price" } as FindLayersInput);
    expect(found.total).toBe(2);
    expect(found.matches.map((m) => m.screen).sort()).toEqual(["Checkout", "Pricing"]);
    expect(found.matches[0]!.text).toBe("$12");
  });

  it("matches names with a wildcard and narrows by type", async () => {
    await screen("Pricing", "$12");

    // The screen itself is a layer too: "Pricing" matches the pattern.
    expect(names((await findLayers({ name: "P*" } as FindLayersInput)).matches)).toEqual([
      "Price",
      "Pricing",
      "Primary button",
    ]);
    expect(names((await findLayers({ name: "P*", type: "text" } as FindLayersInput)).matches)).toEqual(["Price"]);
  });

  it("finds text by what it says, and layers by their fill", async () => {
    await screen("Pricing", "$12");

    expect(names((await findLayers({ text: "everything" } as FindLayersInput)).matches)).toEqual(["Tagline"]);
    expect(names((await findLayers({ fill: "#2563EB" } as FindLayersInput)).matches)).toEqual(["Primary button"]);
  });

  it("searches only inside the frames it is given", async () => {
    const pricing = await screen("Pricing", "$12");
    await screen("Checkout", "$12");

    const found = await findLayers({ name: "Price", within: [pricing] } as FindLayersInput);
    expect(found.total).toBe(1);
    expect(found.matches[0]!.screenId).toBe(pricing);
  });

  it("reports how many matched when the limit cuts the list", async () => {
    await screen("Pricing", "$12");
    await screen("Checkout", "$12");

    const found = await findLayers({ name: "Price", limit: 1 } as FindLayersInput);
    expect(found).toMatchObject({ total: 2, truncated: true });
    expect(found.matches).toHaveLength(1);
  });

  it("refuses a `like` layer that is gone", async () => {
    await expect(findLayers({ like: "9:999" } as FindLayersInput)).rejects.toThrow(/No layer/);
  });
});

describe("update", () => {
  it("changes only the properties it is given", async () => {
    const root = await screen("Pricing", "$12");
    const price = (fake.nodes.get(root) as unknown as Fake).children.find((c) => c.name === "Price") as Fake;

    const result = await update({ changes: [{ id: price.id, set: { text: "$19", fontSize: 24 } }] } as UpdateInput);
    expect(result.updated).toEqual([price.id]);
    expect(price.characters).toBe("$19");
    expect(price.fontSize).toBe(24);
    expect(price.name).toBe("Price");
  });

  it("warns about text properties on a layer that holds no text, and about layers that are gone", async () => {
    const root = await screen("Pricing", "$12");
    const button = (fake.nodes.get(root) as unknown as Fake).children.find((c) => c.name === "Primary button") as Fake;

    const result = await update({
      changes: [
        { id: button.id, set: { text: "Buy" } },
        { id: "9:999", set: { text: "Buy" } },
      ],
    } as UpdateInput);
    expect(result.warnings.join(" ")).toMatch(/Text properties/);
    expect(result.warnings.join(" ")).toMatch(/9:999 not found/);
  });

  it("deletes the layers it is asked to", async () => {
    const root = await screen("Pricing", "$12");
    const tagline = (fake.nodes.get(root) as unknown as Fake).children.find((c) => c.name === "Tagline") as Fake;

    const result = await update({ changes: [], delete: [tagline.id] } as UpdateInput);
    expect(result.deleted).toEqual([tagline.id]);
    expect(tagline.removed).toBe(true);
  });
});

describe("prototype variables", () => {
  const declare = async (list: NonNullable<PrototypeInput["variables"]>) => {
    const warnings: string[] = [];
    const vars = new PrototypeVariables(warnings);
    await vars.declare(list);
    return { vars, warnings };
  };

  it("creates the state in a collection of its own, hidden from the property pickers", async () => {
    const { vars, warnings } = await declare([
      { name: "cart", type: "number", value: 0 },
      { name: "signed in", type: "boolean", value: false },
    ]);

    expect(warnings).toEqual([]);
    const cart = await vars.get("cart");
    expect(cart.resolvedType).toBe("FLOAT");
    expect(cart.scopes).toEqual([]);
    // Figma refuses an empty scope list on a BOOLEAN, and refusing it must not cost the variable.
    const signedIn = await vars.get("signed in");
    expect(signedIn.resolvedType).toBe("BOOLEAN");
    expect(signedIn.scopes).toEqual(["ALL_SCOPES"]);
    const collection = (await figma.variables.getLocalVariableCollectionsAsync())[0]!;
    expect(collection.name).toBe("Prototype");
    expect(collection.getPluginData("owner")).toBe("9design");
  });

  it("builds add, toggle and set actions against the right types", async () => {
    const { vars } = await declare([
      { name: "cart", type: "number", value: 0 },
      { name: "open", type: "boolean", value: false },
      { name: "plan", type: "string", value: "Free" },
    ]);

    const [add, toggle, to] = await vars.sets([
      { variable: "cart", add: 1 },
      { variable: "open", toggle: true },
      { variable: "plan", to: "Pro" },
    ]);
    expect(add).toMatchObject({ type: "SET_VARIABLE", variableValue: { value: { expressionFunction: "ADDITION" } } });
    expect(toggle).toMatchObject({ variableValue: { value: { expressionFunction: "NOT" } } });
    expect(to).toMatchObject({ variableValue: { resolvedType: "STRING", value: "Pro" } });

    await expect(vars.sets([{ variable: "plan", add: 1 }])).rejects.toThrow(/add needs a number/);
    await expect(vars.sets([{ variable: "cart", toggle: true }])).rejects.toThrow(/toggle needs a boolean/);
    await expect(vars.sets([{ variable: "nope", to: 1 }])).rejects.toThrow(/no variable "nope"/);
  });

  it("turns a condition into an expression on the variable", async () => {
    const { vars } = await declare([{ name: "cart", type: "number", value: 0 }]);
    const cart = await vars.get("cart");

    expect(await vars.condition({ variable: "cart", op: ">", value: 0 })).toMatchObject({
      type: "EXPRESSION",
      resolvedType: "BOOLEAN",
      value: {
        expressionFunction: "GREATER_THAN",
        expressionArguments: [{ value: { id: cart.id } }, { value: 0 }],
      },
    });
  });

  it("keeps a variable the file already has, and says why", async () => {
    fake.variable("cart", "STRING");
    const { vars, warnings } = await declare([{ name: "cart", type: "number", value: 0 }]);

    expect(warnings.join(" ")).toMatch(/exists as STRING/);
    expect((await vars.get("cart")).resolvedType).toBe("STRING");
  });

  it("switches to a mode the file has, and refuses one it does not", async () => {
    const theme = fake.collection("Theme");
    const dark = theme.addMode("Dark");
    const { vars } = await declare([]);

    expect(await vars.mode("dark")).toEqual({
      type: "SET_VARIABLE_MODE",
      variableCollectionId: theme.id,
      variableModeId: dark,
    });
    await expect(vars.mode("Sepia")).rejects.toThrow(/no variable mode/);
  });

  it("binds a text layer to a variable and refuses a layer that cannot follow one", async () => {
    const { vars } = await declare([
      { name: "cart", type: "string", value: "0" },
      { name: "open", type: "number", value: 1 },
    ]);
    const root = await screen("Pricing", "$12");
    const price = (fake.nodes.get(root) as unknown as Fake).children.find((c) => c.name === "Price") as Fake;

    await vars.bind({ nodeId: price.id, variable: "cart", property: "text" });
    expect(price.boundVariables.characters).toMatchObject({ id: (await vars.get("cart")).id });

    await expect(vars.bind({ nodeId: price.id, variable: "open", property: "visible" })).rejects.toThrow(
      /visible needs a boolean/,
    );
  });
});

describe("audit_design_system", () => {
  /** A shadcn-shaped theme: white is `background`, `card` and `primary-foreground` at once. */
  const theme = () => {
    const collection = fake.collection("Theme");
    const color = (name: string, rgb: { r: number; g: number; b: number }) => {
      const v = fake.variable(name, "COLOR");
      v.setValueForMode(collection.defaultModeId, { ...rgb, a: 1 });
      return v;
    };
    return {
      background: color("background", { r: 1, g: 1, b: 1 }),
      foreground: color("foreground", { r: 0.04, g: 0.04, b: 0.05 }),
      card: color("card", { r: 1, g: 1, b: 1 }),
      primary: color("primary", { r: 0x25 / 255, g: 0x63 / 255, b: 0xeb / 255 }),
      primaryForeground: color("primary-foreground", { r: 1, g: 1, b: 1 }),
      border: color("border", { r: 0xe6 / 255, g: 0xe8 / 255, b: 0xeb / 255 }),
    };
  };

  const boundTo = (node: Fake, field: "fills" | "strokes") =>
    ((node[field] as { boundVariables?: { color?: { id: string } } }[])[0]?.boundVariables?.color?.id ?? null) as
      string | null;

  it("binds a white label to primary-foreground, not to the first white token", async () => {
    const tokens = theme();
    await render({
      nodes: [
        { id: "s", parent: null, name: "Pricing", type: "frame", layout: "vertical", width: 390, fill: "#FFFFFF" },
        { id: "b", parent: "s", name: "Button", type: "frame", layout: "horizontal", fill: "#2563EB" },
        { id: "l", parent: "b", name: "Label", type: "text", text: "Buy", color: "#FFFFFF" },
      ],
    } as RenderInput);

    const result = await auditDesignSystem({ fix: true } as AuditInput);
    const label = [...fake.nodes.values()].find((n) => n.name === "Label") as unknown as Fake;
    const screenNode = [...fake.nodes.values()].find((n) => n.name === "Pricing") as unknown as Fake;
    const button = [...fake.nodes.values()].find((n) => n.name === "Button") as unknown as Fake;

    // The three whites share a hex; only the use tells them apart.
    expect(boundTo(label, "fills")).toBe(tokens.primaryForeground.id);
    expect(boundTo(screenNode, "fills")).toBe(tokens.background.id);
    expect(boundTo(button, "fills")).toBe(tokens.primary.id);
    expect(result.fixable.colors.fixed).toBe(3);
    expect(result.fixable.colors.examples.map((e) => e.value)).toContain("fills #FFFFFF → primary-foreground");
  });

  it("takes a border token for a stroke of a color that is also a fill token", async () => {
    const tokens = theme();
    // `border` and a muted surface can share a hex; a stroke is still the border.
    tokens.card.setValueForMode("mode-1", { r: 0xe6 / 255, g: 0xe8 / 255, b: 0xeb / 255, a: 1 });
    await render({
      nodes: [
        {
          id: "c",
          parent: null,
          name: "Card",
          type: "frame",
          layout: "vertical",
          width: 320,
          stroke: { color: "#E6E8EB", width: 1 },
        },
      ],
    } as RenderInput);

    await auditDesignSystem({ fix: true } as AuditInput);
    const card = [...fake.nodes.values()].find((n) => n.name === "Card") as unknown as Fake;
    expect(boundTo(card, "strokes")).toBe(tokens.border.id);
  });

  it("leaves white text alone when the theme has no white foreground token", async () => {
    // A real theme tints `primary-foreground` (#F7FBF9 here), so pure white is only ever a surface.
    // Binding the label to `background` would make it vanish in dark mode.
    const tokens = theme();
    tokens.primaryForeground.setValueForMode("mode-1", { r: 0xf7 / 255, g: 0xfb / 255, b: 0xf9 / 255, a: 1 });
    await render({
      nodes: [
        { id: "s", parent: null, name: "Pricing", type: "frame", layout: "vertical", width: 390, fill: "#FFFFFF" },
        { id: "l", parent: "s", name: "Label", type: "text", text: "Buy", color: "#FFFFFF" },
      ],
    } as RenderInput);

    const result = await auditDesignSystem({ fix: true } as AuditInput);
    const label = [...fake.nodes.values()].find((n) => n.name === "Label") as unknown as Fake;
    const screenNode = [...fake.nodes.values()].find((n) => n.name === "Pricing") as unknown as Fake;

    expect(boundTo(label, "fills")).toBeNull();
    // The surface behind it is still bound: the use is what differs, not the color.
    expect(boundTo(screenNode, "fills")).toBe(tokens.background.id);
    expect(result.offSystem.colors.examples.map((e) => e.value)).toContain(
      "fills #FFFFFF (background, card: no text token)",
    );
  });
});

describe("check_design in the theme's other mode", () => {
  /** shadcn's neutral palette, Light and Dark, as `gen-themes` writes it into a file. */
  const theme = () => {
    const collection = fake.collection("Theme");
    const dark = collection.addMode("Dark");
    const rgb = (hex: string) => ({
      r: parseInt(hex.slice(1, 3), 16) / 255,
      g: parseInt(hex.slice(3, 5), 16) / 255,
      b: parseInt(hex.slice(5, 7), 16) / 255,
      a: 1,
    });
    const color = (name: string, light: string, night: string) => {
      const v = fake.variable(name, "COLOR");
      v.setValueForMode(collection.defaultModeId, rgb(light));
      v.setValueForMode(dark, rgb(night));
      return v;
    };
    color("background", "#FFFFFF", "#0A0A0A");
    color("foreground", "#0A0A0A", "#FAFAFA");
    // The card is white in light and near-black in dark: a color that only suits one of them breaks.
    color("card", "#FFFFFF", "#171717");
    color("card-foreground", "#0A0A0A", "#FAFAFA");
    return collection;
  };

  const card = (textColor: string) => ({
    nodes: [
      { id: "s", parent: null, name: "Pricing", type: "frame", layout: "vertical", width: 390, fill: "$background" },
      { id: "c", parent: "s", name: "Card", type: "frame", layout: "vertical", padding: 16, fill: "$card" },
      { id: "t", parent: "c", name: "Plan", type: "text", text: "Pro", color: textColor, fontSize: 16 },
    ],
  });

  it("finds a hard-coded color that only fails in the other mode", async () => {
    theme();
    // #0A0A0A reads perfectly on the white card and is unreadable on the dark one. This is what a
    // model writes when it puts a literal color in the HTML instead of a token.
    const root = (await render(card("#0A0A0A") as RenderInput)).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);

    expect(result.otherMode).toBe("Dark");
    const night = result.findings.filter((f) => f.mode === "Dark");
    expect(night.map((f) => `${f.rule} ${f.layer}`)).toEqual(["low-contrast Plan"]);
    // Nothing is wrong in the mode the design is drawn in.
    expect(result.findings.filter((f) => f.rule === "low-contrast" && !f.mode)).toEqual([]);
  });

  it("says nothing about the other mode when both work", async () => {
    theme();
    const root = (await render(card("$card-foreground") as RenderInput)).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);

    expect(result.otherMode).toBe("Dark");
    expect(result.findings.filter((f) => f.mode)).toEqual([]);
  });

  it("leaves the result alone in a file with one mode", async () => {
    fake.collection("Theme");
    const v = fake.variable("background", "COLOR");
    v.setValueForMode("mode-1", { r: 1, g: 1, b: 1, a: 1 });
    const root = (await render(card("#0A0A0A") as RenderInput)).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);

    expect(result.otherMode).toBeUndefined();
    expect(result.findings.filter((f) => f.mode)).toEqual([]);
  });
});

describe("get_design_context", () => {
  /** A main component with a name, as the file would hold it. */
  const component = (name: string) => {
    const c = figma.createComponent();
    c.name = name;
    figma.currentPage.appendChild(c);
    return c;
  };

  it("counts the icon components instead of listing them, and sends animation props only when asked", async () => {
    component("Button");
    component("Card");
    for (const icon of ["lucide:plus", "lucide:x", "lucide:check"]) component(`Icon / ${icon}`);

    const context = (await runTool("get_design_context", {}, {})) as {
      components: { name: string }[];
      iconComponents?: string;
      animationStyles: { name: string; props?: unknown }[];
    };
    // 60 icon components are ~2k tokens of ids a design never places: it writes the Iconify id.
    expect(context.components.map((c) => c.name)).toEqual(["Button", "Card"]);
    expect(context.iconComponents).toContain("3 icon components");
    expect(context.iconComponents).toContain("iconify-icon");
    // The presets document every prop they take: their names are enough until a turn animates.
    expect(context.animationStyles).toEqual([
      { name: "motion.preset_name.opacity" },
      { name: "motion.preset_name.scale" },
    ]);

    const full = (await runTool("get_design_context", { animation: true }, {})) as {
      animationStyles: { name: string; description?: string; props?: Record<string, string> }[];
    };
    expect(full.animationStyles[0]).toMatchObject({
      name: "motion.preset_name.opacity",
      description: "Fades in or out.",
      props: { opacityVisible: "boolean" },
    });
  });

  it("lists 9design's own styles and variables by name, and the file's own in full", async () => {
    // 9design names what it writes after the Tailwind class it stands for, and the design system in
    // the system prompt already says what each name holds: 52 styles + 63 variables are ~2.8k tokens.
    const ours = fake.textStyle("text-sm/font-medium");
    ours.setPluginData("owner", "9design");
    fake.textStyle("Brand/Display");
    const spacing = fake.variable("spacing/4", "FLOAT");
    spacing.setPluginData("owner", "9design");
    fake.variable("brand/gutter", "FLOAT");

    const context = (await runTool("get_design_context", {}, {})) as {
      textStyles: { name: string; fontSize?: number }[];
      numberVariables: { name: string; scopes?: string }[];
      ourTokens?: string;
    };
    expect(context.textStyles).toEqual([
      { name: "text-sm/font-medium" },
      { name: "Brand/Display", fontFamily: "Inter", fontStyle: "Regular", fontSize: 14, lineHeight: 20 },
    ]);
    expect(context.numberVariables).toEqual([
      { name: "spacing/4" },
      { name: "brand/gutter", value: undefined, scopes: "ALL_SCOPES" },
    ]);
    expect(context.ourTokens).toContain("2 of the text styles and number variables");
  });

  it("says nothing about 9design's own tokens in a file that has none", async () => {
    fake.textStyle("Brand/Display");
    const context = (await runTool("get_design_context", {}, {})) as { ourTokens?: string };
    expect(context.ourTokens).toBeUndefined();
  });

  it("says nothing about icon components when the file has none", async () => {
    component("Button");
    const context = (await runTool("get_design_context", {}, {})) as { iconComponents?: string };
    expect(context.iconComponents).toBeUndefined();
  });
});

describe("screenshot size", () => {
  /** The exported size, and what it costs the model: about one token per 750 pixels. */
  const shot = (w: number, h: number) => {
    const scale = screenshotScale(w, h);
    return { width: w * scale, height: h * scale, tokens: Math.round((w * scale * h * scale) / 750) };
  };

  it("keeps every frame inside the pixel budget, whatever its shape", () => {
    // A long-edge cap alone lets a near-square desktop frame through at 1568 × 1288 = 2,700 tokens.
    for (const [w, h] of [
      [1440, 1182],
      [1200, 682],
      [1568, 1568],
      [900, 560],
      [390, 844],
      [390, 2140],
    ] as const) {
      const out = shot(w, h);
      expect(out.tokens).toBeLessThanOrEqual(1510);
      expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(1568);
    }
  });

  it("does not blow a small frame up to fill the budget", () => {
    // 1.25× is enough for a screen's own text; the long-edge cap used to reach 1.74× here, and 2× below.
    expect(screenshotScale(900, 560)).toBe(1.25);
    expect(screenshotScale(200, 60)).toBe(1.25);
  });

  it("reports the size it exported at", async () => {
    const root = await screen("Pricing", "$12");
    const shot = (await runTool("screenshot", { nodeId: root }, {})) as { width: number; height: number };
    // 390 × 844 is a phone screen: the pixel budget leaves room, so the upscale cap decides.
    expect([shot.width, shot.height]).toEqual([488, 1055]);
  });

  it("follows the last render when it becomes a shared component", async () => {
    // A design that is itself a data-shared block: componentize replaces its frame with a new node.
    const root = await screen("Newsletter card", "$0");
    const result = (await runTool("componentize", { ids: [root], name: "Newsletter card" }, {})) as {
      moved: Record<string, string>;
    };
    const live = result.moved[root]!;
    expect(live).toBeDefined();
    expect(live).not.toBe(root);
    expect((await figma.getNodeByIdAsync(live))?.type).toBe("COMPONENT");
    // screenshot without a nodeId looks at the latest design, which is now the component.
    await expect(runTool("screenshot", {}, {})).resolves.toMatchObject({ kind: "image" });
  });

  it("reuses a shared component only while the copies keep its layout", async () => {
    // A row drawn with the chevron next to the label, then redrawn with it pushed to the right edge.
    const row = (align: string) => {
      const frame = figma.createFrame();
      frame.name = "Row";
      frame.layoutMode = "HORIZONTAL";
      frame.primaryAxisAlignItems = align as FrameNode["primaryAxisAlignItems"];
      frame.appendChild(figma.createText());
      figma.currentPage.appendChild(frame);
      return frame.id;
    };
    const first = (await runTool("componentize", { ids: [row("MIN")], name: "Row", page: "Design System" }, {})) as {
      componentId: string;
    };

    const same = (await runTool(
      "componentize",
      { ids: [row("MIN")], name: "Row", componentId: first.componentId, page: "Design System" },
      {},
    )) as { componentId: string; remade?: boolean };
    expect(same.componentId).toBe(first.componentId);
    expect(same.remade).toBeUndefined();

    const moved = (await runTool(
      "componentize",
      { ids: [row("SPACE_BETWEEN")], name: "Row", componentId: first.componentId, page: "Design System" },
      {},
    )) as { componentId: string; remade?: boolean; warnings: string[] };
    expect(moved.componentId).not.toBe(first.componentId);
    expect(moved.remade).toBe(true);
    expect(moved.warnings.join()).toMatch(/another layout/);
    // Without a page to keep a new one on, the existing component is still used.
    const forced = (await runTool(
      "componentize",
      { ids: [row("SPACE_BETWEEN")], name: "Row", componentId: first.componentId },
      {},
    )) as { componentId: string };
    expect(forced.componentId).toBe(first.componentId);
  });

  it("keeps each copy's own icon when rows become one component", async () => {
    // Settings rows that differ by their icon: every instance showed the first row's until it was redrawn.
    const icon = (name: string) => {
      const c = figma.createComponent();
      c.name = name;
      return c;
    };
    const icons = [icon("user-round"), icon("map-pin"), icon("credit-card")];
    const list = figma.createFrame();
    figma.currentPage.appendChild(list);
    const rows = icons.map((ic) => {
      const row = figma.createFrame();
      row.name = "Row";
      const box = figma.createFrame();
      box.appendChild(ic.createInstance());
      row.appendChild(box);
      list.appendChild(row);
      return row.id;
    });

    const result = (await runTool("componentize", { ids: rows, name: "App/Settings row" }, {})) as {
      moved: Record<string, string>;
      warnings: string[];
    };
    const used = await Promise.all(
      rows.map(async (id) => {
        const node = (await figma.getNodeByIdAsync(result.moved[id]!)) as FrameNode;
        const inner = node.findAllWithCriteria({ types: ["INSTANCE"] })[0] as InstanceNode;
        return (await inner.getMainComponentAsync())?.name;
      }),
    );
    expect(used).toEqual(["user-round", "map-pin", "credit-card"]);
    expect(result.warnings).toEqual([]);
  });
});

/** Figma's own red for a new grid. */
const GRID = { r: 1, g: 0, b: 0, a: 0.1 };

describe("design system: layout grid styles", () => {
  // The grid part of what the companion sends (applyPayload); the rest of the system is empty here.
  const payload = (adopt = true): ApplyDesignSystemInput => ({
    collection: "Theme",
    adopt,
    modes: ["Light"],
    colors: [],
    numbers: [],
    strings: [],
    textStyles: [],
    effectStyles: [],
    gridStyles: [
      {
        name: "grid/desktop",
        description: "12 columns, 24px gutter, 80px margins — for 1440px screens",
        grids: [{ pattern: "columns", count: 12, gutter: 24, margin: 80 }],
      },
      { name: "grid/mobile", grids: [{ pattern: "columns", count: 4, gutter: 16, margin: 16 }] },
      { name: "grid/baseline", grids: [{ pattern: "grid", size: 8 }] },
    ],
    renames: { variables: [], textStyles: [] },
  });

  it("writes a column grid per viewport and the baseline grid", async () => {
    const result = await applyDesignSystem(payload());
    expect(result.gridStyles).toBe(3);
    const styles = await figma.getLocalGridStylesAsync();
    const desktop = styles.find((s) => s.name === "grid/desktop")!;
    // Columns stretch between the margins, so they follow the frame's own width.
    expect(desktop.layoutGrids).toEqual([
      { pattern: "COLUMNS", alignment: "STRETCH", count: 12, gutterSize: 24, offset: 80, visible: false, color: GRID },
    ]);
    expect(desktop.description).toContain("12 columns");
    expect(styles.find((s) => s.name === "grid/mobile")!.layoutGrids).toMatchObject([{ count: 4, offset: 16 }]);
    expect(styles.find((s) => s.name === "grid/baseline")!.layoutGrids).toEqual([
      { pattern: "GRID", sectionSize: 8, visible: false, color: GRID },
    ]);
    // Re-applying updates the same styles instead of adding a second set.
    await applyDesignSystem(payload());
    expect((await figma.getLocalGridStylesAsync()).length).toBe(3);
  });

  it("says so in plain words when the file's plan allows a single mode", async () => {
    fake.limitModes(1);
    const result = await applyDesignSystem({ ...payload(), modes: ["Dark", "Light"] });
    expect(result.warnings).toEqual([
      `This file's Figma plan allows one mode per variable collection, so "Theme" has Dark only and the Light values were not added (a paid plan keeps both).`,
    ]);
    const theme = (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === "Theme")!;
    expect(theme.modes.map((m) => m.name)).toEqual(["Dark"]);
  });

  it("never overwrites a grid style the designer made", async () => {
    const theirs = fake.gridStyle("grid/desktop");
    await expect(applyDesignSystem(payload(false))).rejects.toThrow(/grid style "grid\/desktop"/);
    // Nothing was written: the apply stops before it touches the file.
    expect(theirs.layoutGrids).toEqual([]);
    expect((await figma.getLocalGridStylesAsync()).length).toBe(1);
  });
});

describe("check_design: gradients", () => {
  const pink = {
    type: "linear",
    angle: 135,
    stops: [
      { color: "#F43F5E", position: 0 },
      { color: "#A855F7", position: 1 },
    ],
  };
  const scrim = {
    type: "linear",
    angle: 180,
    stops: [
      { color: "#00000000", position: 0 },
      { color: "#000000", position: 1 },
    ],
  };
  const page = (cards: number, extra: object[] = []) =>
    ({
      nodes: [
        { id: "s", parent: null, name: "Landing", type: "frame", layout: "vertical", width: 1440 },
        ...Array.from({ length: cards }, (_, i) => ({
          id: `c${i}`,
          parent: "s",
          name: `Card ${i + 1}`,
          type: "frame",
          width: 300,
          height: 200,
          fill: pink,
        })),
        ...extra,
      ],
    }) as RenderInput;
  const rules = async (input: RenderInput) =>
    (await checkDesign({ nodeId: (await render(input)).rootId } as CheckDesignInput)).findings
      .filter((f) => f.rule.startsWith("gradient-"))
      .map((f) => `${f.rule} ${f.severity}`);

  it("accepts one gradient as atmosphere and neutral scrims over photos", async () => {
    const shade = [1, 2, 3].map((i) => ({
      id: `sc${i}`,
      parent: "s",
      name: `Scrim ${i}`,
      type: "frame",
      width: 300,
      height: 200,
      fill: scrim,
    }));
    expect(await rules(page(1, shade))).toEqual([]);
  });

  it("reports gradient text, gradient buttons and gradients on section after section", async () => {
    const extra = [
      { id: "h", parent: "s", name: "Headline", type: "text", text: "Seven people", color: pink },
      { id: "b", parent: "s", name: "Button", type: "frame", width: 160, height: 48, fill: pink },
    ];
    expect(await rules(page(1, extra))).toEqual(["gradient-text P2", "gradient-control P2", "gradient-overuse P2"]);
    expect(await rules(page(6))).toEqual(["gradient-overuse P1"]);
  });
});

describe("check_design: accessibility", () => {
  const white = { r: 1, g: 1, b: 1 };
  const solid = (c: { r: number; g: number; b: number }) => [{ type: "SOLID", color: c }];

  it("reports layer order that does not follow the reading order", async () => {
    // Hand-placed children: the layer list says 3, 1, 2 while the eye reads 1, 2, 3.
    const root = (
      await render({
        nodes: [
          { id: "s", parent: null, name: "Screen", type: "frame", layout: "none", width: 390, height: 600 },
          { id: "c", parent: "s", name: "Footer note", type: "text", text: "Third on screen", x: 0, y: 400 },
          { id: "a", parent: "s", name: "Title", type: "text", text: "First on screen", x: 0, y: 0 },
          { id: "b", parent: "s", name: "Body", type: "text", text: "Second on screen", x: 0, y: 200 },
        ],
      } as RenderInput)
    ).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);
    const found = result.findings.find((f) => f.rule === "reading-order")!;
    expect(found).toMatchObject({ kind: "a11y", severity: "P2", layer: "Screen" });
    // The layer that moved, not the one it pushed down: "Footer note" is what the designer has to drag.
    expect(found.detail).toContain('"Footer note" is 1st in the layer list but 3rd on screen');
  });

  it("reads a tall layer beside a column as one row, and blames the layer that moved", async () => {
    // The shape every landing page has: a text column on the left, a screenshot spanning it on the right.
    const hero = (order: "in order" | "shot first" | "headline last") => {
      const column = [
        { id: "h", parent: "s", name: "Headline", type: "text", text: "Notes that write themselves", x: 48, y: 180 },
        { id: "p", parent: "s", name: "Subhead", type: "text", text: "Capture a thought", x: 48, y: 320 },
        { id: "b", parent: "s", name: "Button", type: "text", text: "Start free", x: 48, y: 408 },
      ];
      // A frame, so the fake keeps the height that makes it span the column.
      const shot = [
        {
          id: "shot",
          parent: "s",
          name: "Product screenshot",
          type: "frame",
          layout: "none",
          x: 760,
          y: 160,
          width: 632,
          height: 420,
        },
        { id: "cap", parent: "shot", name: "Caption", type: "text", text: "Your workspace", x: 24, y: 24 },
      ];
      const kids =
        order === "shot first"
          ? [...shot, ...column]
          : order === "headline last"
            ? [...column.slice(1), ...shot, column[0]!]
            : [...column, ...shot];
      return {
        nodes: [
          { id: "s", parent: null, name: "Landing", type: "frame", layout: "none", width: 1440, height: 1024 },
          ...kids,
        ],
      } as RenderInput;
    };
    const order = async (o: Parameters<typeof hero>[0]) =>
      (await checkDesign({ nodeId: (await render(hero(o))).rootId } as CheckDesignInput)).findings.filter(
        (f) => f.rule === "reading-order",
      );

    // The screenshot's band covers the whole column: one row, so nothing is out of order here.
    expect(await order("in order")).toEqual([]);
    expect((await order("shot first"))[0]?.detail).toContain(
      '"Product screenshot" is 1st in the layer list but 4th on screen',
    );
    // The one layer that was dragged away, not the first layer its move pushed up.
    expect((await order("headline last"))[0]?.detail).toContain(
      '"Headline" is 4th in the layer list but 1st on screen',
    );
  });

  it("says nothing about reading order when the layers are in it", async () => {
    const root = (
      await render({
        nodes: [
          { id: "s", parent: null, name: "Screen", type: "frame", layout: "none", width: 390, height: 600 },
          { id: "a", parent: "s", name: "Title", type: "text", text: "First", x: 0, y: 0 },
          { id: "b", parent: "s", name: "Left", type: "text", text: "Second", x: 0, y: 200 },
          { id: "c", parent: "s", name: "Right", type: "text", text: "Third", x: 200, y: 210 },
        ],
      } as RenderInput)
    ).rootId;

    const result = await checkDesign({ nodeId: root } as CheckDesignInput);
    // "Left" and "Right" overlap vertically: one row, read left to right.
    expect(result.findings.filter((f) => f.rule === "reading-order")).toEqual([]);
  });

  it("measures the boundary of a control and the icon inside it (WCAG 1.4.11)", async () => {
    const icon = fake.vector("Search", { r: 0.95, g: 0.95, b: 0.95 });
    const button = fake.frame("Icon button", [icon]);
    Object.assign(button, { fills: solid(white), strokes: solid({ r: 0.96, g: 0.96, b: 0.96 }), strokeWeight: 1 });
    const screen = fake.frame("Screen", [button]);
    Object.assign(screen, { fills: solid(white), width: 390, height: 600 });

    const result = await checkDesign({ nodeId: screen.id } as CheckDesignInput);
    const found = result.findings.filter((f) => f.rule === "non-text-contrast");
    expect(found.map((f) => f.layer)).toEqual(["Icon button", "Search"]);
    expect(found.every((f) => f.kind === "a11y" && f.severity === "P1")).toBe(true);
    expect(found[0]!.detail).toMatch(/border is 1\.\d+:1/);
    expect(found[1]!.detail).toMatch(/icon is 1\.\d+:1/);

    // A border that carries against the surface is not reported.
    Object.assign(button, { strokes: solid({ r: 0.4, g: 0.4, b: 0.4 }) });
    Object.assign(icon, { fills: solid({ r: 0.2, g: 0.2, b: 0.2 }) });
    const ok = await checkDesign({ nodeId: screen.id } as CheckDesignInput);
    expect(ok.findings.filter((f) => f.rule === "non-text-contrast")).toEqual([]);
  });

  it("lists icon-only controls once, so the developer gets an accessible name", async () => {
    const screen = fake.frame("Screen", [
      fake.frame("Icon button Close", [fake.vector("Close")]),
      fake.frame("Button Share", [fake.vector("Share")]),
      // A control with a label announces itself: it is not listed.
      fake.frame("Button Save", [fake.vector("Disk"), fake.text("Label", "Save")]),
    ]);
    Object.assign(screen, { fills: solid(white), width: 390, height: 600 });

    const result = await checkDesign({ nodeId: screen.id } as CheckDesignInput);
    const found = result.findings.filter((f) => f.rule === "control-name");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "a11y", severity: "P3", layer: "Screen" });
    expect(found[0]!.detail).toBe('2 icon-only controls with no visible text: "Icon button Close", "Button Share".');
  });

  it("finds an inline link set apart by color alone (WCAG 1.4.1)", async () => {
    const copy = "By continuing you accept the terms of service today.";
    const link = fake.text("Paragraph", copy);
    Object.assign(link, { fills: solid({ r: 0.1, g: 0.1, b: 0.1 }) });
    const at = copy.indexOf("terms of service");
    link.setRangeFills(at, at + "terms of service".length, solid({ r: 0.15, g: 0.39, b: 0.92 }) as never);
    const screen = fake.frame("Screen", [link]);
    Object.assign(screen, { fills: solid(white), width: 390, height: 600 });

    const result = await checkDesign({ nodeId: screen.id } as CheckDesignInput);
    const found = result.findings.find((f) => f.rule === "color-only-link")!;
    expect(found).toMatchObject({ kind: "a11y", severity: "P2", layer: "Paragraph" });
    expect(found.fix).toContain("Underline");

    // Underlined: colour is no longer the only cue.
    link.setRangeTextDecoration(at, at + "terms of service".length, "UNDERLINE" as never);
    const ok = await checkDesign({ nodeId: screen.id } as CheckDesignInput);
    expect(ok.findings.filter((f) => f.rule === "color-only-link")).toEqual([]);
  });
});

describe("prototype interactions", () => {
  /** Figma's Starter plan: conditional actions are refused, and the whole call with them. */
  const refuseConditionals = (node: Fake) => {
    const real = node.setReactionsAsync.bind(node);
    node.setReactionsAsync = (reactions: unknown[]) => {
      const conditional = (reactions as { actions: { type: string }[] }[]).some((r) =>
        r.actions.some((a) => a.type === "CONDITIONAL"),
      );
      if (conditional) return Promise.reject(new Error("You cannot use Conditional actions in Reactions"));
      return real(reactions);
    };
  };

  it("keeps the plain interactions when the plan refuses a conditional one", async () => {
    const rootId = await screen("Pricing", "$12");
    const root = fake.nodes.get(rootId) as unknown as Fake;
    const button = root.children.find((c) => c.name === "Primary button") as Fake;
    const other = fake.nodes.get(await screen("Checkout", "$12")) as unknown as Fake;
    refuseConditionals(button);

    const result = await prototype({
      variables: [{ name: "cart", type: "number", value: 0 }],
      interactions: [
        { nodeId: button.id, trigger: "click", action: "none", set: [{ variable: "cart", add: 1 }] },
        {
          nodeId: button.id,
          trigger: "press",
          action: "navigate",
          targetId: other.id,
          if: { variable: "cart", op: ">", value: 0 },
        },
      ],
    } as PrototypeInput);

    expect(result.applied).toBe(1);
    expect(result.warnings.join(" ")).toMatch(/kept 1 interaction\(s\), dropped 1 conditional/);
    expect(button.reactions).toHaveLength(1);
    expect((button.reactions as { trigger: { type: string } }[])[0]!.trigger.type).toBe("ON_CLICK");
  });

  it("says nothing was applied when every interaction on the layer is refused", async () => {
    const rootId = await screen("Pricing", "$12");
    const button = (fake.nodes.get(rootId) as unknown as Fake).children.find(
      (c) => c.name === "Primary button",
    ) as Fake;
    refuseConditionals(button);

    const result = await prototype({
      variables: [{ name: "cart", type: "number", value: 0 }],
      interactions: [
        {
          nodeId: button.id,
          trigger: "click",
          action: "none",
          set: [{ variable: "cart", add: 1 }],
          if: { variable: "cart", op: "<", value: 9 },
        },
      ],
    } as PrototypeInput);

    expect(result.applied).toBe(0);
    expect(result.warnings.join(" ")).toMatch(/Conditional actions/);
    expect(result.warnings.join(" ")).not.toMatch(/kept/);
    expect(button.reactions).toEqual([]);
  });
});
