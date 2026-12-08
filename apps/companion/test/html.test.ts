import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RenderInput } from "@9design/shared";
import { browserPool, findBrowser, previewHtml } from "../src/html/browser";
import { colorHex, parseColor, toHex } from "../src/html/color";
import { convert, buildText } from "../src/html/convert";
import { Binder, cssVarNames } from "../src/html/convert-binder";
import { parseBackgroundImage, parseShadows, primaryFamily } from "../src/html/css";
import type { RawEl, RawNode, RawRun } from "../src/html/extract";
import { buildDocument, htmlToDsl, splitTailwindBlocks } from "../src/html";
import { DEVICES, withDeviceChrome } from "../src/devices";
import { candidates, tailwindCss } from "../src/html/tailwind";

// ---------- pure parsing ----------

describe("html: CSS colors", () => {
  it("converts every space Chrome reports to hex", () => {
    expect(toHex(parseColor("oklch(0.585 0.233 277.117)")!)).toBe("#615FFF"); // Tailwind indigo-500
    expect(toHex(parseColor("oklab(0 0 0 / 0.1)")!)).toBe("#0000001A");
    expect(toHex(parseColor("rgb(255, 0, 0)")!)).toBe("#FF0000");
    expect(toHex(parseColor("rgba(0, 0, 0, 0.5)")!)).toBe("#00000080");
    expect(toHex(parseColor("color(srgb 1 0 0 / 0.5)")!)).toBe("#FF000080");
    expect(toHex(parseColor("lab(50 0 0)")!)).toBe("#777777");
    expect(toHex(parseColor("#abc")!)).toBe("#AABBCC");
  });

  it("treats transparent as no color and rejects junk", () => {
    expect(colorHex("rgba(0, 0, 0, 0)")).toBeNull();
    expect(colorHex("transparent")).toBeNull();
    expect(parseColor("var(--x)")).toBeNull();
  });
});

describe("html: CSS variables → file tokens", () => {
  it("names every variable a token could be written as", () => {
    expect(cssVarNames("primary")).toEqual(["--primary", "--color-primary"]);
    // A nested token binds by its full path and by its last segment.
    expect(cssVarNames("color/brand/primary")).toEqual([
      "--brand-primary",
      "--color-brand-primary",
      "--primary",
      "--color-primary",
    ]);
  });

  it("binds a color to the token its variable is named after, and keeps an exact match first", () => {
    const binder = new Binder({ brand: "#1D4ED8", primary: "#111111" }, {}, { brand: "#FF0055", primary: "#222222" });
    // The variable's own color binds by name, even though the token's value has drifted away from it.
    expect(binder.bind("#FF0055", "fill")).toBe("$brand");
    expect(binder.bind("#FF005580", "fill")).toBe("$brand/50");
    // The token's own color still wins: nothing about this changed.
    expect(binder.bind("#1D4ED8", "fill")).toBe("$brand");
    expect(binder.bind("#111111", "text")).toBe("$primary");
    expect(binder.bind("#00FF00", "fill")).toBe("#00FF00");
  });
});

describe("html: shadows, gradients, fonts", () => {
  it("parses Tailwind shadows and drops its transparent placeholders", () => {
    const value =
      "rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0.1) 0px 10px 15px -3px, oklab(0 0 0 / 0.05) 0px 0px 0px 1px, rgb(255, 255, 255) 0px 1px 0px 0px inset";
    expect(parseShadows(value)).toEqual([
      { color: "#0000001A", x: 0, y: 10, blur: 15, spread: -3 },
      { color: "#0000000D", x: 0, y: 0, blur: 0, spread: 1 },
      { color: "#FFFFFF", x: 0, y: 1, blur: 0, inset: true },
    ]);
    expect(parseShadows("none")).toEqual([]);
  });

  it("parses gradients (keywords, angles, interpolation spaces, transparent stops) and image layers", () => {
    const box = { w: 200, h: 100 };
    expect(
      parseBackgroundImage(
        "linear-gradient(to right in oklab, oklch(0.585 0.233 277.117) 0%, rgba(0, 0, 0, 0) 100%)",
        box,
      ),
    ).toEqual([
      {
        type: "linear",
        angle: 90,
        stops: [
          { color: "#615FFF", position: 0 },
          { color: "#00000000", position: 1 },
        ],
      },
    ]);
    const [g] = parseBackgroundImage("linear-gradient(135deg, rgb(255, 0, 0), rgb(0, 255, 0), rgb(0, 0, 255))", box);
    expect(g).toMatchObject({
      type: "linear",
      angle: 135,
      stops: [{ position: 0 }, { position: 0.5 }, { position: 1 }],
    });
    expect(
      parseBackgroundImage(
        'url("https://example.com/a.jpg"), radial-gradient(circle, rgb(0, 0, 0) 0%, rgb(255, 255, 255) 100%)',
        box,
      ),
    ).toEqual([
      { type: "image", url: "https://example.com/a.jpg" },
      {
        type: "radial",
        stops: [
          { color: "#000000", position: 0 },
          { color: "#FFFFFF", position: 1 },
        ],
      },
    ]);
    expect(parseBackgroundImage("conic-gradient(red, blue)", box)).toEqual([
      { type: "unsupported", what: "conic-gradient" },
    ]);
  });

  it("picks the first family Figma can use", () => {
    expect(primaryFamily('"Playfair Display", Georgia, serif')).toBe("Playfair Display");
    expect(primaryFamily('-apple-system, "system-ui", sans-serif')).toBe("Inter");
    expect(primaryFamily("ui-monospace, monospace")).toBe("JetBrains Mono");
  });
});

describe("html: rich text", () => {
  const style = (over: Record<string, string> = {}) => ({
    color: "rgb(17, 17, 17)",
    "font-family": "Inter",
    "font-size": "16px",
    "font-weight": "400",
    "font-style": "normal",
    "letter-spacing": "normal",
    "text-decoration-line": "none",
    "white-space": "normal",
    ...over,
  });

  it("collapses whitespace like CSS and turns style changes into spans", () => {
    const runs: RawRun[] = [
      { text: "\n   Ship   ", s: style() },
      { text: " faster ", s: style({ "font-weight": "700", color: "rgb(255, 0, 0)" }) },
      { text: "today.\n", s: style() },
      { text: "\n", br: true, s: style() },
      { text: "  Really.", s: style({ "font-style": "italic" }) },
    ];
    const { text, style: base, spans } = buildText(runs);
    expect(text).toBe("Ship faster today.\nReally.");
    expect(base).toMatchObject({ fontFamily: "Inter", fontWeight: 400, fontSize: 16, color: "#111111" });
    expect(spans).toEqual([
      { start: 5, end: 12, fontWeight: 700, color: "#FF0000" },
      { start: 19, end: 26, italic: true },
    ]);
  });

  it("gives gradient text (background-clip: text) a gradient color", () => {
    const { style: s } = buildText([
      {
        text: "Glow",
        s: style({
          color: "rgba(0, 0, 0, 0)",
          "background-clip": "text",
          "background-image": "linear-gradient(to right, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 100%)",
        }),
      },
    ]);
    expect(s.color).toEqual({
      type: "linear",
      angle: 90,
      stops: [
        { color: "#FF0000", position: 0 },
        { color: "#0000FF", position: 1 },
      ],
    });
  });
});

// ---------- layout conversion from hand-made box trees ----------

const S = (over: Record<string, string> = {}): Record<string, string> => ({
  display: "block",
  position: "static",
  "background-color": "rgba(0, 0, 0, 0)",
  "background-image": "none",
  "box-shadow": "none",
  opacity: "1",
  "overflow-x": "visible",
  "overflow-y": "visible",
  "font-family": "Inter",
  "font-size": "16px",
  "font-weight": "400",
  "line-height": "24px",
  color: "rgb(0, 0, 0)",
  "text-align": "start",
  "white-space": "normal",
  ...over,
});
const el = (
  x: number,
  y: number,
  w: number,
  h: number,
  s: Record<string, string>,
  kids: RawNode[] = [],
  extra: Partial<RawEl> = {},
): RawEl => ({
  t: "el",
  tag: "div",
  x,
  y,
  w,
  h,
  s,
  a: {},
  kids,
  autoW: true,
  autoH: true,
  ...extra,
});
const text = (x: number, y: number, w: number, h: number, value: string, lines = 1): RawNode => ({
  t: "text",
  x,
  y,
  w,
  h,
  lines,
  runs: [{ text: value, s: S() }],
});
const byName = (nodes: any[], name: string) => nodes.find((n) => n.name === name);

describe("html: box tree → DSL", () => {
  it("maps a flex row: alignment, gaps, hugging children, collapsed text holders", () => {
    const nav = el(
      0,
      0,
      800,
      64,
      S({
        display: "flex",
        "justify-content": "space-between",
        "align-items": "center",
        "padding-left": "32px",
        "padding-right": "32px",
      }),
      [
        el(32, 20, 60, 24, S(), [text(32, 22, 60, 20, "Logo")], { a: { "data-name": "Logo" } }),
        el(
          700,
          12,
          68,
          40,
          S({
            "background-color": "rgb(0, 0, 0)",
            "padding-left": "12px",
            "padding-right": "12px",
            "padding-top": "8px",
            "padding-bottom": "8px",
            "border-top-left-radius": "8px",
            "border-top-right-radius": "8px",
            "border-bottom-right-radius": "8px",
            "border-bottom-left-radius": "8px",
          }),
          [text(712, 22, 44, 20, "Sign up")],
          { tag: "button" },
        ),
      ],
      { tag: "nav", autoW: false, autoH: false },
    );
    const body = el(0, 0, 800, 64, S(), [nav]);
    const { nodes } = convert(body, { width: 800 });
    expect(RenderInput.safeParse({ nodes }).success).toBe(true);

    expect(nodes[0]).toMatchObject({
      type: "frame",
      layout: "horizontal",
      width: 800,
      height: 64,
      mainAlign: "space-between",
      crossAlign: "center",
      padding: [0, 32, 0, 32],
      fill: "#FFFFFF",
    });
    // The logo div held only text: it is that text node, named by data-name.
    expect(byName(nodes, "Logo")).toMatchObject({ type: "text", text: "Logo", width: "hug", lineHeight: 24 });
    expect(byName(nodes, "Button")).toMatchObject({
      type: "frame",
      fill: "#000000",
      radius: 8,
      padding: [8, 12, 8, 12],
      width: "hug",
      height: "hug",
    });
    expect(byName(nodes, "Sign up")).toMatchObject({ type: "text", parent: byName(nodes, "Button").id });
  });

  it("keeps the measured gap when a hugging frame uses justify-between (a stretched card)", () => {
    // The card stretches to its row's height; in Figma it hugs, so space-between would collapse it.
    const big = el(
      0,
      0,
      300,
      400,
      S({
        display: "flex",
        "flex-direction": "column",
        "justify-content": "space-between",
        "background-color": "rgb(0, 0, 0)",
      }),
      [
        el(0, 0, 300, 24, S(), [text(0, 2, 60, 20, "Uptime")]),
        el(0, 376, 300, 24, S(), [text(0, 378, 60, 20, "99.98%")]),
      ],
      { a: { "data-name": "Big" } },
    );
    const side = el(316, 0, 300, 400, S({ "background-color": "rgb(240, 240, 240)" }), [], {
      autoW: false,
      autoH: false,
      a: { "data-name": "Side" },
    });
    const row = el(0, 0, 616, 400, S({ display: "flex" }), [big, side], { autoW: false });
    const { nodes } = convert(el(0, 0, 616, 400, S(), [row]), { width: 616 });
    expect(RenderInput.safeParse({ nodes }).success).toBe(true);
    const card = byName(nodes, "Big");
    expect(card).toMatchObject({ layout: "vertical", height: "hug", gap: 352 });
    expect(card.mainAlign).toBeUndefined();
  });

  it("does not stretch equal items that justify-between spreads across a row", () => {
    const logo = (x: number) =>
      el(x, 0, 100, 40, S({ "background-color": "rgb(0, 0, 0)" }), [], { autoW: false, autoH: false });
    const row = el(
      0,
      0,
      800,
      40,
      S({ display: "flex", "justify-content": "space-between" }),
      [logo(0), logo(350), logo(700)],
      { autoW: false, autoH: false },
    );
    const { nodes } = convert(el(0, 0, 800, 40, S(), [row]), { width: 800 });
    expect(nodes[0]).toMatchObject({ layout: "horizontal", mainAlign: "space-between", width: 800 });
    expect(nodes.filter((n: any) => n.parent === nodes[0].id).map((n: any) => n.width)).toEqual([100, 100, 100]);
  });

  it("warns about the transforms it cannot keep (translate, scale, 3D)", () => {
    // The extractor resolves a plain rotation into `rot` and leaves the style at "none"; what still
    // arrives as a transform is something the DSL has no place for.
    const box = (over: Record<string, string>) =>
      el(0, 0, 100, 100, S({ "background-color": "rgb(0, 0, 0)", ...over }), [], { autoW: false, autoH: false });
    const warned = (over: Record<string, string>) =>
      convert(el(0, 0, 100, 100, S(), [box(over)]), { width: 100 }).warnings.some((w) => w.includes("transforms"));
    expect(warned({ transform: "matrix(1, 0, 0, 1, 10, 0)" })).toBe(true);
    expect(warned({ scale: "1.5" })).toBe(true);
    expect(warned({ translate: "-50% 0px" })).toBe(true);
    expect(warned({ rotate: "none" })).toBe(false);
  });

  it("rotates an absolutely positioned layer, placing it where the browser drew it", () => {
    // A tilted ribbon: the measured rect is the box before the rotation, and CSS turns it around
    // its center, so the layer's x/y (the corner Figma turns it around) moves.
    const ribbon = el(20, 30, 200, 100, S({ position: "absolute", "background-color": "rgb(0, 0, 0)" }), [], {
      autoW: false,
      autoH: false,
      rot: 10,
    });
    const card = el(0, 0, 400, 300, S({ display: "flex", "flex-direction": "column" }), [
      el(0, 0, 400, 40, S({ "background-color": "rgb(240, 240, 240)" }), [], { autoW: false, autoH: false }),
      ribbon,
    ]);
    const { nodes, warnings } = convert(el(0, 0, 400, 300, S(), [card]), { width: 400 });
    const rotated = nodes.find((n: any) => n.rotation !== undefined) as any;
    expect(rotated).toMatchObject({ position: "absolute", rotation: 10, width: 200, height: 100 });
    expect(rotated.x).toBeCloseTo(30.2, 1);
    expect(rotated.y).toBeCloseTo(13.39, 1);
    expect(warnings).toEqual([]);
  });

  it("drops a rotation in the flow, where it would fight auto layout", () => {
    const tilted = el(0, 0, 100, 100, S({ "background-color": "rgb(0, 0, 0)" }), [], {
      autoW: false,
      autoH: false,
      rot: 6,
    });
    const { nodes, warnings } = convert(el(0, 0, 100, 100, S(), [tilted]), { width: 100 });
    expect(nodes.some((n: any) => n.rotation !== undefined)).toBe(false);
    expect(warnings).toEqual(["rotation is kept only on absolutely positioned layers (it fights auto layout)"]);
  });

  it("turns uneven vertical gaps into a gap plus spacers, and stretches full-width children", () => {
    const col = el(0, 0, 400, 144, S(), [
      el(0, 0, 400, 24, S(), [text(0, 2, 120, 20, "Title")]),
      el(0, 32, 400, 48, S(), [text(0, 34, 400, 44, "A paragraph that wraps onto a second line.", 2)]),
      el(0, 104, 400, 40, S({ "background-color": "rgb(240, 240, 240)" }), [], { autoW: false, autoH: false }),
    ]);
    const { nodes } = convert(el(0, 0, 400, 144, S(), [col]), { width: 400 });
    const root = nodes[0] as any;
    expect(root).toMatchObject({ layout: "vertical", gap: 8 });
    const kids = nodes.filter((n: any) => n.parent === root.id) as any[];
    expect(kids.map((k) => k.name)).toEqual(
      ["Title", "A paragraph that wraps onto a second l", "Spacer", "Frame"].map((n, i) =>
        i === 1 ? expect.stringContaining("A paragraph") : n,
      ),
    );
    expect(kids[1]).toMatchObject({ type: "text", width: "fill" });
    expect(kids[2]).toMatchObject({ name: "Spacer", height: 16 });
    expect(kids[3]).toMatchObject({ fill: "#F0F0F0", width: "fill", height: 40 });
  });

  it("maps grid columns to equal fill children and absolute children to absolute positioning", () => {
    const card = (x: number) =>
      el(x, 0, 120, 80, S({ "background-color": "rgb(255, 255, 255)" }), [text(x + 8, 8, 40, 20, "Card")], {
        autoW: true,
      });
    const grid = el(0, 0, 400, 80, S({ display: "grid", "column-gap": "20px", position: "relative" }), [
      card(0),
      card(140),
      card(280),
      el(380, -8, 24, 24, S({ position: "absolute", "background-color": "rgb(255, 0, 0)" }), [], {
        autoW: false,
        autoH: false,
        a: { "data-name": "Badge" },
      }),
    ]);
    const { nodes } = convert(el(0, 0, 400, 80, S(), [grid]), { width: 400 });
    const root = nodes[0] as any;
    expect(root).toMatchObject({ layout: "horizontal", gap: 20 });
    const cards = nodes.filter((n: any) => n.parent === root.id && n.fill === "#FFFFFF");
    expect(cards).toHaveLength(3);
    for (const c of cards) expect(c).toMatchObject({ width: "fill" });
    expect(byName(nodes, "Badge")).toMatchObject({ position: "absolute", x: 380, y: -8, width: 24, height: 24 });
  });

  it("keeps a real CSS grid as grid auto layout, with the cell each child landed in", () => {
    const tile = (x: number, y: number, w: number) =>
      el(x, y, w, 100, S({ "background-color": "rgb(255, 255, 255)" }), [], { autoW: false, autoH: false });
    const grid = el(
      0,
      0,
      400,
      220,
      S({
        display: "grid",
        "grid-template-columns": "190px 190px",
        "grid-template-rows": "100px 100px",
        "row-gap": "20px",
        "column-gap": "20px",
      }),
      // A banner across both columns, then two tiles on the row below it.
      [tile(0, 0, 400), tile(0, 120, 190), tile(210, 120, 190)],
    );
    const { nodes } = convert(el(0, 0, 400, 220, S(), [grid]), { width: 400 });
    const root = nodes[0] as any;
    // Equal columns that fill the row are fr tracks, so they need no explicit sizes.
    expect(root).toMatchObject({ layout: "grid", columns: 2, gap: 20 });
    expect(root.columnSizes).toBeUndefined();
    expect(root.columnGap).toBeUndefined();
    const cells = nodes.filter((n: any) => n.parent === root.id).map((n: any) => [n.row, n.column, n.columnSpan]);
    expect(cells).toEqual([
      [0, 0, 2],
      [1, 0, undefined],
      [1, 1, undefined],
    ]);
    // A child that covers its whole span fills the cell.
    expect((nodes[1] as any).width).toBe("fill");
  });

  it("reads a sidebar grid's fixed column and leaves the flexible one to fill", () => {
    const tile = (x: number, y: number, w: number) =>
      el(x, y, w, 100, S({ "background-color": "rgb(255, 255, 255)" }), [], { autoW: false, autoH: false });
    const grid = el(
      0,
      0,
      1000,
      220,
      S({
        display: "grid",
        "grid-template-columns": "240px 736px",
        "grid-template-rows": "100px 100px",
        "row-gap": "20px",
        "column-gap": "24px",
      }),
      [tile(0, 0, 240), tile(264, 0, 736), tile(0, 120, 240), tile(264, 120, 736)],
    );
    const { nodes } = convert(el(0, 0, 1000, 220, S(), [grid]), { width: 1000 });
    expect(nodes[0]).toMatchObject({ layout: "grid", columns: 2, gap: 20, columnGap: 24, columnSizes: [240, "fill"] });
  });

  it("maps HTML ids and design-system attributes", () => {
    const box = el(0, 0, 200, 100, S({ "background-color": "rgb(1, 2, 3)" }), [text(0, 0, 50, 20, "Hi")], {
      a: { id: "hero", "data-fill": "$color/brand" },
      autoW: false,
      autoH: false,
    });
    const { nodes, ids } = convert(el(0, 0, 200, 100, S(), [box, el(0, 100, 200, 0, S())]), { width: 200 });
    expect(ids).toEqual({ hero: "hero" });
    expect(nodes.find((n) => n.id === "hero")).toMatchObject({ fill: "$color/brand" });
  });
});

describe("html: line checks", () => {
  it("flags a paragraph straggler and an unbalanced heading with the layer's DSL id", () => {
    const para = {
      ...(text(0, 0, 400, 72, "A paragraph long enough to wrap over three lines with a lonely last word", 3) as any),
      last: 0.12,
    };
    const heading = {
      ...(text(0, 80, 400, 80, "Ship faster with one design system", 2) as any),
      last: 0.3,
      runs: [{ text: "Ship faster with one design system", s: S({ "font-size": "36px" }) }],
    };
    const even = { ...(text(0, 170, 400, 48, "Two even lines of body copy here", 2) as any), last: 0.9 };
    const body = el(0, 0, 400, 220, S(), [
      el(0, 0, 400, 72, S(), [para]),
      el(0, 80, 400, 80, S({ "font-size": "36px" }), [heading]),
      el(0, 170, 400, 48, S(), [even]),
    ]);
    const { checks, nodes } = convert(body, { width: 400 });
    expect(checks.map((c) => c.rule)).toEqual(["straggler", "unbalanced-heading"]);
    for (const c of checks) expect(nodes.find((n) => n.id === c.id)?.type).toBe("text");
  });
});

describe("html: described photos", () => {
  it("gives <img data-photo> a marker URL and asks for a photo of its laid-out size", () => {
    const img = el(0, 0, 400, 300, S({ "object-fit": "cover" }), [], {
      tag: "img",
      src: "",
      a: { "data-photo": "sunlit reading nook", alt: "Reading nook" },
    } as any);
    const { nodes, photos } = convert(el(0, 0, 400, 300, S(), [img]), { width: 400 });
    expect(photos).toEqual([{ id: expect.any(String), query: "sunlit reading nook", width: 400, height: 300 }]);
    const node = nodes.find((n) => n.id === photos[0]!.id) as any;
    expect(node.type).toBe("image");
    expect(node.url).toBe("https://photo.9design.invalid/sunlit%20reading%20nook");
  });

  it("keeps an illustration drawn as inline SVG as a vector named after its description", () => {
    const markup =
      '<svg data-illustration="two people sharing an umbrella" viewBox="0 0 320 240"><circle cx="160" cy="120" r="40" fill="#E11D48"/></svg>';
    const svg = el(0, 0, 320, 240, S(), [], {
      tag: "svg",
      svg: markup,
      a: { "data-illustration": "two people sharing an umbrella" },
    } as any);
    const { nodes, photos } = convert(el(0, 0, 320, 240, S(), [svg]), { width: 320 });
    // Drawn by the model: nothing to generate.
    expect(photos).toEqual([]);
    const node = nodes.find((n) => n.type === "svg") as any;
    expect(node).toMatchObject({ name: "Illustration · two people sharing an umbrella", width: 320, height: 240 });
    expect(node.svg).toContain('fill="#E11D48"');
  });
});

describe("html: document and Tailwind", () => {
  it("compiles only the classes used, with Figma-friendly font defaults", async () => {
    expect(candidates(`<div class="p-4  bg-indigo-500" class='x'><p class="text-sm">`)).toEqual([
      "p-4",
      "bg-indigo-500",
      "x",
      "text-sm",
    ]);
    const css = await tailwindCss(`<div class="p-4 bg-indigo-500"></div>`, []);
    expect(css).toContain(".p-4");
    expect(css).toContain(".bg-indigo-500");
    expect(css).not.toContain(".bg-red-500");
    expect(css).toContain('--font-sans: "Inter"');
    const themed = await tailwindCss(`<div class="bg-brand"></div>`, ["@theme { --color-brand: #123456; }"]);
    expect(themed).toContain("--color-brand: #123456");
  });

  it("pulls out tailwind style blocks and wraps fragments in a document", () => {
    const { html, blocks } = splitTailwindBlocks(
      `<style type="text/tailwindcss">@theme { --color-x: red; }</style><div>hi</div>`,
    );
    expect(blocks).toEqual(["@theme { --color-x: red; }"]);
    expect(html).toBe("<div>hi</div>");
    expect(buildDocument("<div>hi</div>", "a{}")).toMatch(
      /^<!doctype html><html><head><meta charset="utf-8"><style>\*\{scrollbar-width:none\}a\{\}<\/style><\/head><body><div>hi<\/div>/,
    );
    expect(buildDocument("<html><head><title>x</title></head><body></body></html>", "a{}")).toContain(
      '<head><meta charset="utf-8"><style>*{scrollbar-width:none}a{}</style><title>',
    );
  });
});

// ---------- real Chrome (skipped when none is installed) ----------

const browser = await findBrowser();

describe.skipIf(!browser)("html: end to end in headless Chrome", () => {
  let canary: Server;
  let canaryUrl: string;
  let hits = 0;
  beforeAll(async () => {
    canary = createServer((_, res) => {
      hits++;
      res.end("x");
    });
    await new Promise<void>((r) => canary.listen(0, "127.0.0.1", () => r()));
    canaryUrl = `http://127.0.0.1:${(canary.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    canary.close();
    await browserPool.close();
  });

  it("draws a device screen: system bars and the tab bar fixed, the overflow scrolling", async () => {
    const items = Array.from(
      { length: 14 },
      (_, i) => `<li class="h-16 px-4 flex items-center border-b">Row ${i + 1}</li>`,
    ).join("");
    const html = `<div data-name="Inbox" class="flex flex-col min-h-(--screen-height) bg-white pt-(--safe-top)">
      <h1 class="px-4 text-3xl font-bold">Inbox</h1>
      <div data-name="Stories" class="flex gap-3 overflow-x-auto px-4 py-3">${'<div class="w-40 h-24 shrink-0 rounded-xl bg-slate-200"></div>'.repeat(4)}</div>
      <ul class="pb-28">${items}</ul>
      <nav><div data-name="Tab bar" class="fixed inset-x-0 bottom-0 h-[83px] pb-(--safe-bottom) flex bg-white border-t"><span class="flex-1 text-center">Home</span></div></nav>
    </div>`;
    const d = DEVICES.iphone;
    const { nodes } = await htmlToDsl({ html: withDeviceChrome(html, d, "dark"), width: d.width, height: d.height });
    const root = nodes[0] as any;
    expect(root).toMatchObject({ name: "Inbox", width: 393, height: 852, clip: true, scroll: "vertical" });
    expect(root.padding?.[0] ?? root.padding).toBeGreaterThanOrEqual(56);
    for (const name of ["Status bar", "Home indicator", "Tab bar"])
      expect(byName(nodes, name)).toMatchObject({ parent: root.id, position: "absolute", fixed: true });
    expect(byName(nodes, "Tab bar").y).toBe(852 - 83);
    expect(byName(nodes, "Home indicator")).toMatchObject({ width: 134, height: 5, fill: "#000000" });
    // The screen scrolls, so the status bar takes the white behind it instead of letting rows run under the clock.
    expect(byName(nodes, "Status bar").fill).toBe("#FFFFFF");
    expect(byName(nodes, "Stories")).toMatchObject({ scroll: "horizontal" });
    // The system bars are drawn last (on top) and in order.
    const names = nodes.filter((n: any) => n.parent === root.id).map((n: any) => n.name);
    expect(names.slice(-3)).toEqual(["Tab bar", "Status bar", "Home indicator"]);
  });

  it("previews half-written HTML as a JPEG without reaching local addresses", async () => {
    const before = hits;
    const doc = `<!doctype html><html><body><div style="width:1440px;padding:24px"><h1>Draft</h1><img src="${canaryUrl}/photo.png"><section style="height:400px;background:#ddd"`;
    const shot = await previewHtml(doc, 1440, 900, 3600);
    expect(shot).toMatchObject({ width: 1440, height: 900 }); // the design's size, in CSS pixels
    const jpeg = Buffer.from(shot.base64, "base64");
    expect(jpeg.subarray(0, 2).toString("hex")).toBe("ffd8"); // JPEG
    expect(jpegWidth(jpeg)).toBe(1440); // a desktop design at 1x
    expect(hits).toBe(before); // images go through fetchImage, which refuses local hosts
  });

  it("lets a flex-1 truncated title fill its row without a spacer squeezing it", async () => {
    // The iOS list row: the collapsed title keeps its glyph width, which once read as a gap.
    const html = `<div class="flex w-[361px] items-center gap-3 px-4 py-2.5 text-[17px]"><span class="flex-1 truncate">Title</span><span>Value</span></div>`;
    const { nodes } = await htmlToDsl({ html, width: 361 });
    expect(nodes.some((n: any) => n.name === "Spacer")).toBe(false);
    expect(byName(nodes, "Title")).toMatchObject({ width: "fill", maxLines: 1 });
  });

  it("lets a flex-1 label fill its row, with the row's own gap", async () => {
    // Settings rows: measured from its glyphs, the label's room became a gap, different on every row,
    // so rows made one component all took the first row's gap and lost the right-edge value.
    const row = (label: string, value: string) =>
      `<div class="flex items-center gap-3 py-3 px-4"><p class="flex-1 min-w-0">${label}</p><p class="shrink-0 text-sm">${value}</p></div>`;
    const html = `<div class="flex flex-col w-[390px]">${row("Thông báo", "Bật")}${row("Ngôn ngữ của ứng dụng", "Tiếng Việt")}</div>`;
    const { nodes } = await htmlToDsl({ html, width: 390 });
    expect(byName(nodes, "Thông báo")).toMatchObject({ width: "fill" });
    expect(byName(nodes, "Ngôn ngữ của ứng dụng")).toMatchObject({ width: "fill" });
    const rows = nodes.filter((n: any) => n.layout === "horizontal");
    expect(rows.map((r: any) => r.gap)).toEqual([12, 12]);
    expect(nodes.some((n: any) => n.name === "Spacer")).toBe(false);
  });

  it("keeps cut text inside its box, even when an opacity wrapper holds it", async () => {
    // A user-flow diagram node: a fixed box, a long detail line cut with an ellipsis, at 70% opacity.
    const html = `<div class="relative" style="width:400px;height:120px"><div class="absolute flex flex-col gap-0.5 border px-4" style="left:20px;top:20px;width:200px;height:72px"><span class="truncate text-sm">Welcome</span><span class="truncate text-xs opacity-70">Brand and promise in one screen with a long description that overflows</span></div></div>`;
    const { nodes } = await htmlToDsl({ html, width: 400 });
    const detail = nodes.find((n: any) => n.type === "text" && n.text.startsWith("Brand"));
    expect(detail).toMatchObject({ maxLines: 1 });
    expect(detail.width === "fill" || detail.width <= 168).toBe(true);
  });

  it("keeps the status bar transparent over a gradient or photo header", async () => {
    const rows = Array.from({ length: 14 }, (_, i) => `<div class="h-16 px-4">Row ${i + 1}</div>`).join("");
    const html = `<div class="flex flex-col bg-white"><header class="h-64 bg-linear-to-b from-emerald-700 to-emerald-500 pt-(--safe-top)"></header>${rows}</div>`;
    const d = DEVICES.iphone;
    const { nodes } = await htmlToDsl({ html: withDeviceChrome(html, d, "light"), width: d.width, height: d.height });
    expect(byName(nodes, "Status bar").fill).toBeUndefined();
  });

  it("lays the same HTML out differently at each breakpoint", async () => {
    const html = `<div class="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6">${'<div class="h-40 rounded-xl bg-slate-200"></div>'.repeat(3)}</div>`;
    const phone = await htmlToDsl({ html, width: 390 });
    const desktop = await htmlToDsl({ html, width: 1440 });
    expect((phone.nodes[0] as any).layout).toBe("vertical");
    expect((desktop.nodes[0] as any).layout).toBe("horizontal");
  });

  it("converts a Tailwind page into auto-layout DSL", async () => {
    const html = `
      <div class="bg-slate-950 text-white" data-name="Landing">
        <nav class="flex items-center justify-between px-12 h-16 border-b border-white/10">
          <span class="text-lg font-semibold">Nova</span>
          <a id="cta" class="px-4 py-2 rounded-lg bg-indigo-500 text-sm shadow-lg">Get started</a>
        </nav>
        <section class="px-12 py-24 flex flex-col items-center text-center">
          <h1 class="text-6xl font-bold">Ship <span class="bg-gradient-to-r from-indigo-400 to-pink-400 bg-clip-text text-transparent">beautiful</span> products</h1>
          <div class="mt-16 grid grid-cols-3 gap-6 w-full">
            <div class="p-6 rounded-2xl bg-white/5 backdrop-blur"><iconify-icon icon="lucide:zap" class="size-6 text-indigo-400"></iconify-icon></div>
            <div class="p-6 rounded-2xl bg-white/5 backdrop-blur"></div>
            <div class="p-6 rounded-2xl bg-white/5 backdrop-blur"></div>
          </div>
        </section>
      </div>`;
    const { nodes, ids, warnings } = await htmlToDsl({ html, width: 1440 });
    expect(warnings).toEqual([]);
    const root = nodes[0] as any;
    expect(root).toMatchObject({
      type: "frame",
      name: "Landing",
      width: 1440,
      height: "hug",
      layout: "vertical",
      fill: "#020618",
    });
    const nav = byName(nodes, "Navigation");
    expect(nav).toMatchObject({
      layout: "horizontal",
      mainAlign: "space-between",
      crossAlign: "center",
      height: 64,
      stroke: { width: [0, 0, 1, 0] },
    });
    expect(ids).toEqual({ cta: "cta" });
    expect(nodes.find((n) => n.id === "cta")).toMatchObject({ fill: "#615FFF", radius: 8, shadow: expect.any(Array) });
    const h1 = nodes.find((n: any) => n.type === "text" && n.text === "Ship beautiful products") as any;
    expect(h1.spans).toEqual([{ start: 5, end: 14, color: expect.objectContaining({ type: "linear", angle: 90 }) }]);
    const cards = nodes.filter((n: any) => n.backdropBlur);
    expect(cards).toHaveLength(3);
    for (const c of cards) expect(c).toMatchObject({ width: "fill", radius: 16, fill: "#FFFFFF0D" });
    expect(nodes.find((n) => n.type === "icon")).toMatchObject({ icon: "lucide:zap", size: 24, color: "#7C86FF" });
  });

  it("draws ::before and ::after as real boxes, and still warns about content it cannot copy", async () => {
    const html = `<style>
      .bar::before { content: ""; position: absolute; left: 0; top: 4px; width: 4px; height: 20px; border-radius: 2px; background: #615FFF }
      .arrow::after { content: " \u2192" }
      .step::before { counter-reset: s 3; content: counter(s) ". " }
    </style>
    <div class="flex w-[400px] flex-col gap-2 bg-white p-6">
      <h2 class="bar relative pl-4 text-xl">Plan</h2>
      <p class="arrow text-sm">Read more</p>
      <p class="step text-sm">Counter</p>
    </div>`;
    const { nodes, warnings } = await htmlToDsl({ html, width: 400 });
    // A decorative ::before is a layer of its own, where the browser put it.
    expect(byName(nodes, "Decoration")).toMatchObject({
      type: "frame",
      position: "absolute",
      x: 0,
      y: 4,
      width: 4,
      height: 20,
      radius: 2,
      fill: "#615FFF",
    });
    // A text ::after flows with the text around it, so it reads as one string.
    expect((nodes.find((n: any) => n.type === "text" && n.text.startsWith("Read")) as any).text).toBe(
      "Read more \u2192",
    );
    expect(warnings).toContain("::before/::after with counter() or attr() content is not converted");
  });

  it("binds a color written as a CSS variable to the file token of that name", async () => {
    // The designer edited the brand color in Figma, so the file's token and the page's variable differ.
    const html = `<div class="h-20 w-40 bg-[var(--brand)]"></div>`;
    const { nodes } = await htmlToDsl({
      html,
      width: 400,
      design: { css: ":root { --brand: #FF0055 }", tokens: { brand: "#1D4ED8" } },
    });
    expect(nodes.find((n: any) => n.width === 160)).toMatchObject({ fill: "$brand" });
  });

  it("runs no scripts and makes no requests to local servers", async () => {
    const html = `
      <script>document.body.innerHTML = "<p>hacked</p>"</script>
      <p onclick="x()">safe</p>
      <img src="${canaryUrl}/a.png" class="w-10 h-10">
      <link rel="stylesheet" href="${canaryUrl}/a.css">
      <iframe src="${canaryUrl}/frame"></iframe>
      <div style="background-image: url('${canaryUrl}/bg.png')" class="h-4"></div>`;
    const { nodes } = await htmlToDsl({ html, width: 400 });
    const texts = nodes.filter((n: any) => n.type === "text").map((n: any) => n.text);
    expect(texts).toEqual(["safe"]);
    expect(hits).toBe(0);
  });
});

describe("html: scrolling and fixed layers", () => {
  it("lifts position: fixed to the screen and scrolls a fixed-height screen with more content", () => {
    const tab = el(0, 772, 393, 80, S({ position: "fixed", "background-color": "rgb(255, 255, 255)" }), [], {
      a: { "data-name": "Tab bar" },
      autoW: false,
      autoH: false,
    });
    const screen = el(0, 0, 393, 1400, S({ display: "flex", "flex-direction": "column" }), [
      el(0, 0, 393, 1400, S(), [
        el(0, 0, 393, 1400, S({ "background-color": "rgb(240, 240, 240)" }), [], { autoW: false, autoH: false }),
        tab,
      ]),
    ]);
    const { nodes } = convert(el(0, 0, 393, 1400, S(), [screen]), { width: 393, height: 852 });
    const root = nodes[0] as any;
    expect(root).toMatchObject({ height: 852, clip: true, scroll: "vertical" });
    expect(byName(nodes, "Tab bar")).toMatchObject({ parent: root.id, fixed: true, x: 0, y: 772 });
  });

  it("scrolls only the axis whose content overflows", () => {
    const row = el(
      0,
      0,
      400,
      100,
      S({ display: "flex", "overflow-x": "auto", "overflow-y": "auto" }),
      [
        el(0, 0, 300, 100, S({ "background-color": "rgb(255, 0, 0)" }), [], { autoW: false, autoH: false }),
        el(300, 0, 300, 100, S({ "background-color": "rgb(0, 0, 255)" }), [], { autoW: false, autoH: false }),
      ],
      { a: { "data-name": "Carousel" }, autoW: false, autoH: false },
    );
    const { nodes } = convert(el(0, 0, 400, 100, S(), [el(0, 0, 400, 100, S({ "padding-top": "0px" }), [row])]), {
      width: 400,
    });
    expect(byName(nodes, "Carousel")).toMatchObject({ clip: true, scroll: "horizontal" });
  });
});

/** The pixel width in a JPEG's start-of-frame marker. */
function jpegWidth(jpeg: Buffer): number {
  for (let i = 2; i < jpeg.length - 8;) {
    const marker = jpeg[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xc2) return jpeg.readUInt16BE(i + 7);
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  return 0;
}
