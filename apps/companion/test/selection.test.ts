import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_DESIGN_SYSTEM } from "@9design/shared";
import { htmlDesign, radiusScale } from "../src/design/system";
import { htmlToDsl } from "../src/html";
import { browserPool, findBrowser } from "../src/html/browser";
import { dslToHtml } from "../src/html/from-dsl";

/** Selections as get_selection returns them (Figma ids). */
const selection = [
  {
    id: "1:1",
    parent: null,
    name: "Card",
    type: "frame",
    layout: "vertical",
    gap: 16,
    padding: [24, 24, 24, 24],
    width: 360,
    height: "hug",
    fill: "$card",
    radius: 14,
    stroke: { color: "$border", width: 1 },
    strokeInLayout: true,
    effectStyle: "shadow/sm",
  },
  {
    id: "1:2",
    parent: "1:1",
    name: "Title",
    type: "text",
    text: "Upgrade to Pro",
    textStyle: "text-xl/font-semibold",
    fontSize: 20,
    fontWeight: 600,
    color: "$foreground",
    width: "hug",
  },
  {
    id: "1:3",
    parent: "1:1",
    name: "Body",
    type: "text",
    text: "Unlimited projects and priority support.",
    fontSize: 14,
    lineHeight: 20,
    color: "#6B7280",
    width: "fill",
    spans: [{ start: 0, end: 9, fontWeight: 700 }],
  },
  {
    id: "1:4",
    parent: "1:1",
    name: "Row",
    type: "frame",
    layout: "horizontal",
    gap: 8,
    crossAlign: "center",
    width: "fill",
    height: "hug",
  },
  {
    id: "1:5",
    parent: "1:4",
    name: "Button",
    type: "instance",
    componentId: "9:1",
    properties: { Variant: "Outline", Size: "Sm", "Label#9:2": "Compare" },
    width: "hug",
  },
  { id: "1:6", parent: "1:4", name: "Logo", type: "unsupported", figmaType: "VECTOR", width: 24, height: 24 },
  {
    id: "1:7",
    parent: "1:1",
    name: "Brand",
    type: "frame",
    layout: "vertical",
    width: "fill",
    height: 40,
    fill: "$color/brand/500",
    link: "home",
  },
];

describe("selection → HTML (for editing in the format models write best)", () => {
  const [snippet] = dslToHtml(selection, {
    radius: radiusScale(DEFAULT_DESIGN_SYSTEM),
    components: [{ id: "9:1", name: "Button" }],
  });
  const html = snippet!.html;

  it("maps layout, spacing, tokens, text styles and effects to Tailwind", () => {
    expect(snippet!.id).toBe("1:1");
    expect(html).toMatch(
      /<div class="flex flex-col items-start gap-4 p-6 w-\[360px\] bg-card rounded-xl border border-border shadow-sm" data-figma-id="1:1" data-name="Card">/,
    );
    expect(html).toContain(
      '<p class="text-xl font-semibold text-foreground whitespace-nowrap" data-figma-id="1:2">Upgrade to Pro</p>',
    );
    expect(html).toContain('class="self-stretch text-sm text-[#6B7280]"');
    expect(html).toContain('<span class="font-bold">Unlimited</span> projects and priority support.');
    expect(html).toContain('data-fill="$color/brand/500"');
  });

  it("keeps the prototype link of an edited layer, so the flow survives the round trip", () => {
    expect(html).toContain('data-link="home"');
  });

  it("writes theme tokens with an opacity modifier back as the Tailwind class", () => {
    const [tinted] = dslToHtml([
      {
        id: "2:1",
        parent: null,
        name: "Badge",
        type: "frame",
        layout: "horizontal",
        width: "hug",
        height: "hug",
        fill: "$primary/10",
        stroke: { color: "$foreground/10", width: 1 },
        strokeInLayout: true,
      },
    ]);
    expect(tinted!.html).toContain("bg-primary/10");
    expect(tinted!.html).toContain("border-foreground/10");
  });

  it("turns kit component instances back into kit markup and marks what cannot be re-created", () => {
    expect(html).toContain(
      '<button class="ds-btn ds-btn-outline ds-btn-sm w-fit" data-figma-id="1:5" data-name="Button">Compare</button>',
    );
    expect(html).toContain('data-unsupported="VECTOR"');
  });
});

const browser = await findBrowser();

describe.skipIf(!browser)("selection round trip (HTML → canvas → HTML → canvas)", () => {
  afterAll(() => browserPool.close());

  it("comes back unchanged when the model edits nothing", async () => {
    const ds = DEFAULT_DESIGN_SYSTEM;
    const card = `<div class="flex w-[420px] flex-col gap-6 rounded-xl bg-card p-6 shadow-sm ring-1 ring-foreground/10" data-name="Pricing card" data-grid-style="Grid/4 columns">
      <div class="flex items-center justify-between"><h3 class="text-xl font-semibold">Pro</h3><span class="ds-badge ds-badge-secondary">Popular</span></div>
      <p class="text-sm text-muted-foreground">Everything in Free, plus <strong class="text-foreground">unlimited</strong> projects.</p>
      <div class="flex items-baseline gap-1"><span class="text-4xl font-bold tracking-tight">$12</span><span class="text-sm text-muted-foreground">/ month</span></div>
      <div class="flex gap-3"><button class="ds-btn flex-1">Upgrade</button><button class="ds-btn ds-btn-outline">Compare</button></div>
    </div>`;
    const first = await htmlToDsl({ html: card, width: 420, design: htmlDesign(ds) });
    const [back] = dslToHtml(first.nodes as any, { radius: radiusScale(ds), fonts: [ds.font] });
    const second = await htmlToDsl({ html: back!.html, width: 420, design: htmlDesign(ds) });
    const sig = (nodes: any[]) =>
      nodes.map((n) =>
        [
          n.type,
          n.layout,
          n.width,
          n.height,
          JSON.stringify(n.padding),
          n.gap,
          n.fill,
          n.textStyle,
          n.text,
          n.effectStyle,
          n.gridStyle,
          n.stroke?.align,
          JSON.stringify(n.spans),
        ].join("|"),
      );
    expect(sig(second.nodes)).toEqual(sig(first.nodes));
    expect(first.nodes[0]).toMatchObject({ gridStyle: "Grid/4 columns" });
  });

  it("brings selects, breadcrumb items and accordion rows back as kit markup", async () => {
    const ds = DEFAULT_DESIGN_SYSTEM;
    const prop = (options: string[]) => ({ type: "VARIANT", options });
    const components = [
      {
        id: "c:Select",
        name: "Select",
        properties: { State: prop(["Placeholder", "Filled"]), "Label#1": { type: "TEXT" } },
      },
      {
        id: "c:Breadcrumb item",
        name: "Breadcrumb item",
        properties: { State: prop(["Link", "Current"]), "Label#1": { type: "TEXT" } },
      },
      {
        id: "c:Accordion row",
        name: "Accordion row",
        properties: {
          State: prop(["Collapsed", "Expanded"]),
          "Label#1": { type: "TEXT" },
          "Answer#2": { type: "TEXT" },
        },
      },
    ] as any;
    const page = `<div class="flex w-[480px] flex-col gap-4 bg-background p-6">
      <nav class="ds-breadcrumb"><a class="ds-breadcrumb-item">Projects</a><span class="ds-breadcrumb-current">Quill</span></nav>
      <div class="ds-input ds-select w-64">Monthly</div>
      <div class="ds-accordion"><div class="ds-accordion-item"><div class="ds-accordion-trigger">Can I cancel?</div><span class="ds-accordion-content">Any time.</span></div><div class="ds-accordion-item"><div class="ds-accordion-trigger">Is there a free plan?</div></div></div>
    </div>`;
    const first = await htmlToDsl({ html: page, width: 480, design: htmlDesign(ds, components) });
    const [back] = dslToHtml(first.nodes as any, { radius: radiusScale(ds), fonts: [ds.font], components });
    expect(back!.html).toContain('class="ds-input ds-select');
    expect(back!.html).toContain(`class="ds-breadcrumb-current`);
    expect(back!.html).toContain('class="ds-accordion-content">Any time.</span>');
    // Editing nothing leaves the same instances with the same properties.
    const second = await htmlToDsl({ html: back!.html, width: 480, design: htmlDesign(ds, components) });
    const sig = (nodes: any[]) =>
      nodes.filter((n) => n.componentId).map((n) => `${n.componentId}|${JSON.stringify(n.properties)}`);
    expect(sig(first.nodes)).toHaveLength(5);
    expect(sig(second.nodes)).toEqual(sig(first.nodes));
  });

  it("keeps a rotated layer where the browser drew it, both ways", async () => {
    const promo = `<div data-name="Promo" class="relative h-[300px] w-[400px] bg-white">
      <div data-name="Ribbon" class="absolute top-[30px] left-[20px] h-[100px] w-[200px] rotate-[10deg] bg-indigo-500"></div>
      <div data-name="Stamp" class="absolute top-[180px] left-[260px] h-[80px] w-[80px] bg-amber-500" style="transform: rotate(-8deg)"></div>
    </div>`;
    const first = await htmlToDsl({ html: promo, width: 400, height: 300 });
    const ribbon = (nodes: any[]) => nodes.find((n) => n.name === "Ribbon");
    // The only child is absolute, so the frame holds no flow and places it by x/y.
    expect(ribbon(first.nodes)).toMatchObject({ rotation: 10, width: 200, height: 100 });
    // CSS turns the box around its center, so Figma's corner is not the CSS left/top.
    const sig = (n: any) => [Math.round(n.x), Math.round(n.y), n.rotation].join("|");
    expect(sig(ribbon(first.nodes))).toBe("30|13|10");

    // A transform that only rotates is read the same way as the rotate property.
    const stamp = (nodes: any[]) => nodes.find((n) => n.name === "Stamp");
    expect(stamp(first.nodes)).toMatchObject({ rotation: -8 });

    const [back] = dslToHtml(first.nodes as any, { radius: radiusScale(DEFAULT_DESIGN_SYSTEM), fonts: ["Inter"] });
    expect(back!.html).toContain("rotate-[10deg]");
    const second = await htmlToDsl({ html: back!.html, width: 400, height: 300 });
    expect(sig(ribbon(second.nodes))).toBe(sig(ribbon(first.nodes)));
    expect(sig(stamp(second.nodes))).toBe(sig(stamp(first.nodes)));
  });

  it("keeps a CSS grid as grid auto layout through the round trip", async () => {
    const dashboard = `<div data-name="Dashboard" class="grid w-[960px] grid-cols-3 gap-6 bg-white p-6">
      <div data-name="Banner" class="col-span-3 h-24 rounded-xl bg-slate-200"></div>
      ${'<div class="h-40 rounded-xl bg-slate-100"></div>'.repeat(3)}
    </div>`;
    const first = await htmlToDsl({ html: dashboard, width: 960 });
    expect(first.nodes[0]).toMatchObject({ layout: "grid", columns: 3, gap: 24, padding: 24 });
    const cells = (nodes: any[]) =>
      nodes.filter((n) => n.parent === nodes[0].id).map((n) => [n.row, n.column, n.columnSpan ?? 1].join(","));
    expect(cells(first.nodes as any)).toEqual(["0,0,3", "1,0,1", "1,1,1", "1,2,1"]);

    const [back] = dslToHtml(first.nodes as any, { radius: radiusScale(DEFAULT_DESIGN_SYSTEM), fonts: ["Inter"] });
    expect(back!.html).toContain("grid-cols-3");
    expect(back!.html).toContain("col-span-3");
    const second = await htmlToDsl({ html: back!.html, width: 960 });
    expect(second.nodes[0]).toMatchObject({ layout: "grid", columns: 3, gap: 24 });
    expect(cells(second.nodes as any)).toEqual(cells(first.nodes as any));
  });

  it("keeps scrolling regions and fixed layers", async () => {
    const screen = `<div data-name="Feed" class="flex flex-col bg-white">
      <div data-name="Cards" class="flex gap-3 overflow-x-auto p-4">${'<div class="h-24 w-48 shrink-0 rounded-xl bg-slate-200"></div>'.repeat(4)}</div>
      ${'<div class="h-40 m-4 rounded-xl bg-slate-100"></div>'.repeat(6)}
      <div data-name="Tab bar" class="fixed inset-x-0 bottom-0 h-20 bg-white border-t"></div>
    </div>`;
    const first = await htmlToDsl({ html: screen, width: 393, height: 852 });
    const [back] = dslToHtml(first.nodes as any, { radius: radiusScale(DEFAULT_DESIGN_SYSTEM), fonts: ["Inter"] });
    const second = await htmlToDsl({ html: back!.html, width: 393, height: 852 });
    const sig = (nodes: any[]) => nodes.map((n) => [n.name, n.scroll, n.fixed, n.x, n.y].join("|"));
    expect(sig(first.nodes).filter((s) => /horizontal|vertical|true/.test(s))).toEqual([
      "Feed|vertical|||",
      "Cards|horizontal|||",
      "Tab bar||true|0|772",
    ]);
    expect(sig(second.nodes)).toEqual(sig(first.nodes));
  });
});
