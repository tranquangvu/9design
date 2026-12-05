import type { CanvasToolName } from "@9design/shared";
import { LOCAL_TOOLS, type LocalToolContext } from "./local-tools";

/**
 * /selftest: run every canvas tool in the real Figma runtime on a scratch page
 * and check what came back, so plugin code that unit tests cannot reach is
 * verified on the user's Figma version. Each check passes, fails (with the
 * error) or is skipped (with the reason). The scratch page is removed at the
 * end unless something failed (left for inspection).
 */

export const SELFTEST_PAGE = "9design · Self-test";

export interface CheckResult {
  name: string;
  status: "pass" | "fail" | "skip";
  detail: string;
}

type Call = (name: CanvasToolName, input: unknown) => Promise<unknown>;
/** Tool results as the self-test reads them: loosely, every field it relies on is checked with `expect`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plugin results are checked field by field
type Any = Record<string, any>;

export async function runSelfTest(
  call: Call,
  ctx: LocalToolContext,
  returnToPage: string,
  hasDesignSystem: boolean,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = async (name: string, fn: () => Promise<string | { skip: string }>) => {
    try {
      const r = await fn();
      results.push(
        typeof r === "string" ? { name, status: "pass", detail: r } : { name, status: "skip", detail: r.skip },
      );
    } catch (err) {
      results.push({ name, status: "fail", detail: err instanceof Error ? err.message : String(err) });
    }
  };
  const expect = (ok: unknown, message: string) => {
    if (!ok) throw new Error(message);
  };
  // A scratch page when the file allows one; Figma's Starter plan caps a file at 3 pages, and then
  // the frames go on the current page and only they are removed afterwards.
  let page: string | undefined = SELFTEST_PAGE;
  const at = () => (page ? { page } : {});
  const created: string[] = [];
  const made = <T extends string>(id: T): T => (id && created.push(id), id);
  let a = "",
    b = "",
    broken = "",
    setId = "";

  await check("render (DSL): auto layout, text, icon, page", async () => {
    const nodes = [
      {
        id: "a",
        type: "frame",
        name: "Selftest A",
        width: 390,
        height: 300,
        layout: "vertical",
        padding: 24,
        gap: 12,
        fill: "#FFFFFF",
      },
      {
        id: "t",
        parent: "a",
        type: "text",
        name: "Title",
        text: "Self-test",
        fontSize: 24,
        fontWeight: 700,
        color: "#111111",
      },
      {
        id: "i",
        parent: "a",
        type: "icon",
        name: "Icon",
        icon: "lucide:check",
        width: 24,
        height: 24,
        color: "#16A34A",
      },
      {
        id: "btn",
        parent: "a",
        type: "frame",
        name: "Button",
        layout: "horizontal",
        padding: [10, 16, 10, 16],
        fill: "#111111",
        radius: 8,
      },
      { id: "bt", parent: "btn", type: "text", text: "Continue", fontSize: 14, color: "#FFFFFF" },
    ];
    let r: Any;
    try {
      r = (await call("render", { ...at(), nodes })) as Any;
    } catch (err) {
      if (!/only comes with \d+ pages|upgrade/i.test(err instanceof Error ? err.message : String(err))) throw err;
      page = undefined;
      r = (await call("render", { nodes })) as Any;
    }
    a = made(r.rootId);
    const info = (await call("inspect_node", { id: a })) as Any;
    expect(info.layoutMode === "VERTICAL", `layoutMode is ${info.layoutMode}`);
    expect(info.parent?.type === "PAGE", "not on a page");
    return `frame ${info.size.join("×")} on "${info.parent.name}"${page ? "" : " (no scratch page: the file is at its page limit)"}`;
  });

  await check("render_html: Tailwind layout and kit markup", async () => {
    const r = (await LOCAL_TOOLS.render_html.run(
      {
        html: `<div class="flex w-[390px] flex-col gap-4 bg-white p-6"><h1 class="text-2xl font-bold">Second screen</h1><p class="text-sm text-neutral-500">Built from HTML.</p><button class="ds-btn">Back</button></div>`,
        width: 390,
        name: "Selftest B",
        ...at(),
        ...(a ? { besideId: a } : {}),
      } as never,
      ctx,
    )) as Any;
    b = made(r.rootId);
    expect(r.layers >= 4, `only ${r.layers} layers`);
    return `${r.layers} layers${r.warnings?.length ? `, warnings: ${r.warnings.slice(0, 2).join("; ")}` : ""}`;
  });

  await check("update: text and fill", async () => {
    const sel = (await call("get_selection", { ids: [a] })) as Any;
    const title = sel.nodes.find((n: Any) => n.type === "text");
    expect(title, "no text read back");
    await call("update", {
      changes: [
        { id: title.id, set: { text: "Self-test ✓" } },
        { id: a, set: { fill: "#F8FAFC" } },
      ],
    });
    const again = (await call("get_selection", { ids: [a] })) as Any;
    expect(again.nodes.find((n: Any) => n.id === title.id)?.text === "Self-test ✓", "text did not change");
    return "text and fill changed, read back via get_selection";
  });

  await check("screenshot", async () => {
    const s = (await call("screenshot", { nodeId: a })) as Any;
    expect(s.kind === "image" && s.base64.length > 100, "no image");
    return `${s.width}×${s.height} PNG`;
  });

  await check("check_design finds planted problems", async () => {
    const r = (await call("render", {
      ...at(),
      beside: { id: a || b, side: "below" },
      nodes: [
        {
          id: "x",
          type: "frame",
          name: "Selftest broken",
          width: 300,
          height: 120,
          layout: "none",
          fill: "#FFFFFF",
          clip: true,
        },
        {
          id: "lc",
          parent: "x",
          type: "text",
          name: "Low contrast",
          text: "Hard to read",
          fontSize: 14,
          color: "#DDDDDD",
          x: 16,
          y: 16,
        },
        {
          id: "of",
          parent: "x",
          type: "text",
          name: "Overflow",
          text: "This line is far too long for its clipped frame and runs out",
          fontSize: 14,
          color: "#111111",
          x: 16,
          y: 60,
          width: 600,
        },
      ],
    })) as Any;
    broken = made(r.rootId);
    const c = (await call("check_design", { nodeId: broken })) as Any;
    const rules = new Set(c.findings.map((f: Any) => f.rule));
    expect(rules.has("low-contrast"), `low-contrast not found (got ${[...rules].join(", ") || "nothing"})`);
    expect(rules.has("text-overflow"), `text-overflow not found (got ${[...rules].join(", ")})`);
    return `${c.findings.length} findings incl. low-contrast and text-overflow`;
  });

  await check("duplicate (+ Dark mode when there is a design system)", async () => {
    const d = (await call("duplicate", {
      nodeId: a,
      name: "Selftest A copy",
      ...(hasDesignSystem ? { mode: "Dark" } : {}),
      side: "right",
    })) as Any;
    expect(d.id && d.id !== a, "no copy");
    made(d.id);
    return `copy ${d.id}${hasDesignSystem ? " in Dark" : ""}${d.warnings?.length ? ` (${d.warnings.join("; ")})` : ""}`;
  });

  await check("get_texts", async () => {
    const t = (await call("get_texts", { nodeId: a })) as Any;
    expect(t.count >= 2, `only ${t.count} texts`);
    return `${t.count} texts in reading order: ${t.texts
      .map((x: Any) => x.text)
      .slice(0, 3)
      .join(" / ")}`;
  });

  await check("annotate (Dev Mode)", async () => {
    const r = (await call("annotate", {
      notes: [{ nodeId: a, text: "**Self-test** note", category: "Spec", properties: ["width", "padding"] }],
      replace: true,
    })) as Any;
    const info = (await call("inspect_node", { id: a })) as Any;
    expect(r.applied === 1 && info.annotations === 1, `applied ${r.applied}, stored ${info.annotations}`);
    return "1 annotation stored";
  });

  await check("prototype: Smart Animate + after-delay", async () => {
    expect(a && b, "needs frames A and B");
    const r = (await call("prototype", {
      interactions: [
        {
          nodeId: a,
          trigger: "click",
          action: "navigate",
          targetId: b,
          animation: { type: "smart-animate", durationMs: 300, easing: "ease-out" },
        },
        {
          nodeId: b,
          trigger: "after-delay",
          delayMs: 1500,
          action: "navigate",
          targetId: a,
          animation: { type: "slide-in", direction: "right", durationMs: 400, easing: "gentle" },
        },
      ],
      replace: true,
      startFrames: [{ frameId: a, name: "Self-test" }],
    })) as Any;
    expect(r.applied === 2, `applied ${r.applied}: ${r.warnings.join("; ")}`);
    const ia = (await call("inspect_node", { id: a })) as Any;
    const ib = (await call("inspect_node", { id: b })) as Any;
    const ta = ia.reactions?.[0]?.actions?.[0]?.transition;
    const tb = ib.reactions?.[0]?.trigger;
    expect(ta?.type === "SMART_ANIMATE", `stored transition ${JSON.stringify(ta)}`);
    return `stored: ${ta.type} duration ${ta.duration} (${ta.easing?.type}); after-delay timeout ${tb?.timeout}. Present it: A → B on click should take ~0.3s, B → A after ~1.5s.`;
  });

  await check("prototype logic: variables, binding, set, if/else", async () => {
    expect(a && b, "needs frames A and B");
    const texts = (await call("get_texts", { nodeId: a })) as Any;
    const label = texts.texts?.[0]?.id as string | undefined;
    expect(label, "needs a text layer in A");
    const r = (await call("prototype", {
      variables: [
        { name: "selftestCount", type: "number", value: 0 },
        { name: "selftestOpen", type: "boolean", value: false },
      ],
      bind: [{ nodeId: label, property: "text", variable: "selftestCount" }],
      interactions: [
        {
          nodeId: a,
          trigger: "click",
          action: "navigate",
          targetId: b,
          set: [
            { variable: "selftestCount", add: 1 },
            { variable: "selftestOpen", toggle: true },
          ],
          if: { variable: "selftestCount", op: "<", value: 3 },
          else: { action: "none", set: [{ variable: "selftestCount", to: 0 }] },
        },
      ],
      replace: true,
    })) as Any;
    // Conditional actions need a paid Figma plan; nothing in the plugin can stand in for one.
    if (!r.applied && (r.warnings as string[]).some((w) => /Conditional actions/i.test(w)))
      return { skip: "This Figma plan does not allow conditional actions in a prototype." };
    expect(r.applied === 1 && !r.warnings.length, `applied ${r.applied}: ${r.warnings.join("; ")}`);
    const ia = (await call("inspect_node", { id: a })) as Any;
    const action = ia.reactions?.[0]?.actions?.[0];
    expect(action?.type === "CONDITIONAL", `stored ${JSON.stringify(action)?.slice(0, 200)}`);
    const blocks = action.conditionalBlocks as Any[];
    expect(blocks.length === 2 && blocks[0].actions.length === 3, `blocks ${JSON.stringify(blocks).slice(0, 300)}`);
    return 'stored: if selftestCount < 3 → +1, toggle, navigate; else reset. Present it: the first text of A shows the count. (Variables are in the "Prototype" collection.)';
  });

  await check("components: variants + interactive states (wire_states)", async () => {
    const r = (await call("render", {
      ...at(),
      beside: { id: b || a, side: "right" },
      nodes: [
        {
          id: "s",
          type: "frame",
          name: "Selftest components",
          layout: "horizontal",
          gap: 16,
          padding: 24,
          fill: "#FFFFFF",
        },
        {
          id: "d",
          parent: "s",
          type: "frame",
          name: "Chip",
          component: "Selftest Chip",
          variant: "State=Default",
          layout: "horizontal",
          padding: [6, 12, 6, 12],
          radius: 999,
          fill: "#F4F4F5",
        },
        { id: "dt", parent: "d", type: "text", text: "Chip", fontSize: 13, color: "#111111" },
        {
          id: "h",
          parent: "s",
          type: "frame",
          name: "Chip",
          component: "Selftest Chip",
          variant: "State=Hover",
          layout: "horizontal",
          padding: [6, 12, 6, 12],
          radius: 999,
          fill: "#E4E4E7",
        },
        { id: "ht", parent: "h", type: "text", text: "Chip", fontSize: 13, color: "#111111" },
      ],
    })) as Any;
    made(r.rootId);
    setId = r.components?.find((c: Any) => c.name === "Selftest Chip")?.id ?? "";
    expect(setId, `no component set (components: ${JSON.stringify(r.components ?? [])})`);
    const w = (await call("wire_states", { setIds: [setId] })) as Any;
    expect(w.wired >= 1, "no variant wired");
    return `set ${setId}, ${w.wired} variant(s) wired: hover a Chip instance in Present`;
  });

  // Instances need async main-component lookups under dynamic-page; check_design once broke on them.
  await check("check_design on a frame with instances", async () => {
    expect(setId, "needs the component set");
    const r = (await call("render", {
      ...at(),
      beside: { id: setId, side: "below" },
      nodes: [
        {
          id: "w",
          type: "frame",
          name: "Selftest instances",
          width: 390,
          layout: "vertical",
          padding: 24,
          gap: 12,
          fill: "#FFFFFF",
        },
        { id: "ci", parent: "w", type: "instance", componentId: setId },
      ],
    })) as Any;
    made(r.rootId);
    const c = (await call("check_design", { nodeId: r.rootId })) as Any;
    expect(Array.isArray(c.findings), "no findings list");
    return `${c.findings.length} findings`;
  });

  await check("motion (Figma Motion, Beta)", async () => {
    try {
      const r = (await call("motion", {
        tracks: [
          {
            nodeId: a,
            property: "opacity",
            keyframes: [
              { at: 0, value: 0 },
              { at: 0.4, value: 1, easing: "ease-out" },
            ],
          },
        ],
        styles: [],
      })) as Any;
      expect(r.tracks === 1, r.warnings?.join("; ") || "no track");
      const info = (await call("inspect_node", { id: a })) as Any;
      return `opacity track applied (tracks on node: ${JSON.stringify(info.motionTracks)}). Play the frame's timeline to see the fade.`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/not available/.test(msg)) return { skip: "Figma Motion is not available in this Figma version" };
      throw err;
    }
  });

  await check("audit_design_system (read only)", async () => {
    const r = (await call("audit_design_system", { nodeId: a, fix: false })) as Any;
    return r.summary;
  });

  await check("layer image (figma://node) and flow links", async () => {
    const r = (await call("render", {
      ...at(),
      beside: { id: broken || a, side: "right" },
      nodes: [
        { id: "f", type: "frame", name: "Selftest image of A", layout: "vertical", padding: 16, fill: "#FFFFFF" },
        { id: "im", parent: "f", type: "image", url: `figma://node/${a}`, width: 195, height: 150, fit: "fit" },
      ],
    })) as Any;
    made(r.rootId);
    const img = (await call("get_selection", { ids: [r.rootId] })) as Any;
    expect(
      img.nodes.some(
        (n: Any) => n.type === "image" || (Array.isArray(n.fill) && n.fill.some((f: Any) => f.type === "image")),
      ),
      "no image fill",
    );
    const l = (await call("link_flow", {
      name: "Self-test flow",
      pages: [
        { id: "a", frameId: a },
        { id: "b", frameId: b },
      ],
      startFrameId: a,
    })) as Any;
    return `image of A rendered; link_flow made ${l.links} links (none expected without data-link)`;
  });

  await check("organize: page order kept", async () => {
    const before = ((await call("get_page_overview", {})) as Any).pages.map((p: Any) => p.name);
    const r = (await call("organize", { pages: before.map((name: string) => ({ name })) })) as Any;
    expect(JSON.stringify(r.pages) === JSON.stringify(before), `order changed: ${r.pages.join(", ")}`);
    return `${r.pages.length} pages, order unchanged`;
  });

  results.push({
    name: "save_version",
    status: "skip",
    detail: "not run: it would add an entry to the file's version history (try /snapshot)",
  });

  const failed = results.some((r) => r.status === "fail");
  if (!failed) {
    await check("cleanup", async () => {
      await call("selftest_cleanup", { pageName: SELFTEST_PAGE, returnToPage, ...(page ? {} : { nodeIds: created }) });
      return page ? "scratch page removed" : `${created.length} self-test frames removed from this page`;
    });
  } else {
    if (page)
      await call("selftest_cleanup", { pageName: "9design · Self-test (keep)", returnToPage }).catch(() => undefined);
    results.push({
      name: "cleanup",
      status: "skip",
      detail: page
        ? `kept the "${page}" page to inspect the failures`
        : "kept the Selftest frames on this page to inspect the failures",
    });
  }
  return results;
}

export function selftestReport(results: CheckResult[]): string {
  const icon = { pass: "✓", fail: "✗", skip: "–" };
  const counts = { pass: 0, fail: 0, skip: 0 };
  for (const r of results) counts[r.status]++;
  return [
    `Self-test: ${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped`,
    ...results.map((r) => `${icon[r.status]} ${r.name}: ${r.detail}`),
  ].join("\n");
}
