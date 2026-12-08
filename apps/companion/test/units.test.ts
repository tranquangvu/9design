import { z } from "zod";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codexArgs } from "../src/cli/codex";
import { createFlow, journeyGaps, journeyProblems, pagePrompt, PlanFlowInput } from "../src/flow";
import {
  createPlan,
  flowPageContext,
  PlanDesignInput,
  planBrief,
  plannedDesignSystem,
  planResult,
  writesCanvas,
} from "../src/plan";
import { ReferenceBudget, RESEARCH_BROWSER_ACTIONS } from "../src/reference-budget";
import { hostPlatforms, hostsFor, isMobileDevice, mentionsMobileApp } from "../src/reference-platform";
import { LOCAL_TOOLS, missingChoices, uncuratedHtmlFonts, type LocalToolContext } from "../src/local-tools";
import {
  droppedKeys,
  executeTool,
  forModel,
  jsonSchema,
  MAX_CREATED_IDS,
  MAX_SELECTION_RESULT_CHARS,
  toolSpecs,
} from "../src/tools";
import { DEFAULT_LOCAL_TOOLS } from "../src/local-tools";
import { chatCanvasTools, JOB_TOOLS, sentTools } from "../src/tool-scope";
import { estimateTokens } from "../src/compaction";
import { Binder } from "../src/html/convert-binder";
import { analyzeBrand } from "../src/brand";
import { turnCost } from "../src/spend";
import { describeEdits, trimSnapshot } from "../src/edits";
import { runSelfTest, selftestReport } from "../src/selftest";
import { INTERNAL_TOOL_INPUTS, TOOL_INPUTS } from "@9design/shared";
import { chartHtml, niceScale } from "../src/chart";
import { diagramHtml, diagramLayout, layers } from "../src/diagram";
import { cleanHtml, componentName, htmlToJsx, reactComponent } from "../src/export-code";
import { normalizeBaseUrl } from "../src/providers";
import {
  cleanSummary,
  compactLimit,
  DEFAULT_COMPACT_AT,
  FALLBACK_COMPACT_AT,
  isContextOverflow,
  summaryBlock,
} from "../src/compaction";
import { fetchImage, isPrivateAddress, resolveAssets } from "../src/assets";
import { addMemory, deleteMemory, readMemory } from "../src/memory";
import { formatUserMessage } from "../src/prompt";
import {
  createSession,
  listSessions,
  loadSession,
  migrate,
  saveSession,
  threadFor,
  threadRecap,
  toHistory,
} from "../src/sessions";
import { loadSkills, parseSkill, readSkillFile, skillFiles, skillsIndex } from "../src/skills";

describe("assets: SSRF guard", () => {
  it("flags private, loopback and link-local addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "151.101.1.69", "2606:4700::1111"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("refuses non-https and local image URLs without fetching", async () => {
    expect(await fetchImage("http://example.com/a.png")).toMatchObject({
      kind: "error",
      message: expect.stringMatching(/https/),
    });
    expect(await fetchImage("https://localhost/a.png")).toMatchObject({
      kind: "error",
      message: expect.stringMatching(/local/),
    });
    expect(await fetchImage("https://192.168.0.10/a.png")).toMatchObject({
      kind: "error",
      message: expect.stringMatching(/private/),
    });
  });
});

describe("assets: resolution", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("downloads icons for render calls and reports unknown ones", async () => {
    const fetchMock = vi.fn(async (url: string | URL) =>
      String(url).includes("/lucide/check.svg")
        ? new Response('<svg viewBox="0 0 24 24"></svg>')
        : new Response("404", { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const assets = await resolveAssets("render", {
      nodes: [
        { id: "a", type: "icon", icon: "lucide:check" },
        { id: "b", type: "icon", icon: "lucide:does-not-exist" },
      ],
    });
    expect(assets?.["icon:lucide:check"]).toEqual({ kind: "svg", svg: '<svg viewBox="0 0 24 24"></svg>' });
    expect(assets?.["icon:lucide:does-not-exist"]).toMatchObject({ kind: "error" });
    expect(await resolveAssets("update", { changes: [] })).toBeUndefined();
  });
});

describe("skills", () => {
  it("parses frontmatter", () => {
    const s = parseSkill("---\nname: my-skill\ndescription: Does things\n---\n# Body\nText", "user");
    expect(s).toMatchObject({ name: "my-skill", description: "Does things", source: "user", body: "# Body\nText" });
  });

  it("rejects skills without a valid name or description", () => {
    expect(parseSkill("---\nname: Bad Name\ndescription: x\n---\nbody", "user")).toBeNull();
    expect(parseSkill("---\nname: ok\n---\nbody", "user")).toBeNull();
    expect(parseSkill("no frontmatter", "user")).toBeNull();
  });

  it("loads the built-in skills", async () => {
    const names = (await loadSkills("proj-skills")).map((s) => s.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "dashboard",
        "design-references",
        "forms",
        "illustration",
        "landing-page",
        "mobile-app",
        "visual-design",
      ]),
    );
  });

  it("ships every reference file a built-in skill points to, and descriptions that fit the index", async () => {
    const skills = (await loadSkills("proj-skills")).filter((s) => s.source === "builtin");
    for (const skill of skills) {
      // parseSkill cuts descriptions at 700 characters: a cut one would end mid-sentence in the prompt.
      expect(skill.description.length, skill.name).toBeLessThan(700);
      const listed = (await skillFiles(skill)).map((f) => f.path);
      for (const [path] of skill.body.matchAll(/references\/[a-z0-9/-]+\.md/g))
        expect(listed, `${skill.name}: ${path}`).toContain(path);
      for (const path of listed)
        expect((await readSkillFile(skill, path)).length, `${skill.name}: ${path}`).toBeGreaterThan(200);
    }
    // visual-design names its direction files in prose: each one exists.
    const visual = skills.find((s) => s.name === "visual-design")!;
    const directions = /directions\/<name>\.md` \(([^)]+)\)/.exec(visual.body)![1]!.split(", ");
    expect(directions.length).toBeGreaterThan(8);
    for (const d of directions)
      expect((await readSkillFile(visual, `references/directions/${d}.md`)).startsWith("# Direction")).toBe(true);
  });

  it("tells the model to pair the look with the kind of screen while visual-design is on", async () => {
    const skills = await loadSkills("proj-skills");
    expect(skillsIndex(skills)).toContain("visual-design for the look");
    expect(skillsIndex(skills.filter((s) => s.name !== "visual-design"))).not.toContain("visual-design for the look");
  });
});

describe("memory", () => {
  it("adds, reads and deletes items per scope", async () => {
    await addMemory("project", "proj-mem", "Brand color is teal");
    await addMemory("project", "proj-mem", "Use sentence case\nfor buttons");
    let items = await readMemory("project", "proj-mem");
    expect(items).toHaveLength(2);
    expect(items[1]).toMatch(/^Use sentence case for buttons \(\d{4}-\d{2}-\d{2}\)$/);
    expect(await readMemory("project", "other-project")).toEqual([]);

    await deleteMemory("project", "proj-mem", 0);
    items = await readMemory("project", "proj-mem");
    expect(items).toHaveLength(1);
    await expect(deleteMemory("project", "proj-mem", 5)).rejects.toThrow();
  });
});

describe("sessions", () => {
  it("saves, lists and loads sessions per project", async () => {
    const s = createSession("proj-sess", "  A   pricing page  ");
    expect(s.title).toBe("A pricing page");
    // A long prompt is cut at a word, with an ellipsis, never mid-word.
    const long = createSession(
      "p",
      "Make the filter tabs at least 44px tall and give the inactive labels enough contrast, please.",
    );
    expect(long.title).toBe("Make the filter tabs at least 44px tall and give the inactive labels enough…");
    expect(long.title.length).toBeLessThanOrEqual(80);
    s.log.push({ role: "user", text: "hi" });
    await saveSession(s);
    expect((await listSessions("proj-sess")).map((x) => x.id)).toEqual([s.id]);
    expect((await loadSession("proj-sess", s.id))?.log).toHaveLength(1);
    expect(await loadSession("proj-sess", "../../etc/passwd")).toBeNull();
  });

  it("keeps screenshots and other large strings out of the session file, once each, and puts them back on load", async () => {
    const { readdir, readFile, stat, unlink } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const dir = join(process.env.NINEDESIGN_HOME!, "projects", "proj-blobs", "sessions");
    const image = "iVBORw0KGgo".repeat(6000); // ~66 KB of "base64"
    const html = `<div>${"x".repeat(40_000)}</div>`;
    const s = createSession("proj-blobs", "long session");
    const thread = threadFor(s, { provider: "anthropic", model: "claude-opus-5-5" });
    const messages = [
      { role: "user", content: "design a page" },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "render_html", input: { html } }] },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "t1",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/png", data: image } },
              { type: "text", text: "Screenshot" },
            ],
          },
        ],
      },
      // The same screenshot again (a second look at the same frame): stored once.
      { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: image } }] },
    ];
    thread.messages.push(...structuredClone(messages));
    await saveSession(s);

    const raw = await readFile(join(dir, `${s.id}.json`), "utf8");
    expect(raw.length).toBeLessThan(2_000);
    expect(raw).toContain("9design-blob:");
    expect(raw).toContain("design a page");
    expect(await readdir(join(dir, "blobs"))).toHaveLength(2);
    // What is in memory was not touched, and what comes back is identical to what went in.
    expect(thread.messages).toEqual(messages);
    const loaded = (await loadSession("proj-blobs", s.id))!;
    expect(loaded.threads["anthropic:claude-opus-5-5"]!.messages).toEqual(messages);

    // Saving again writes nothing new; a transcript with a missing blob is dropped, the session survives.
    const before = (await stat(join(dir, "blobs"))).mtimeMs;
    await saveSession(loaded);
    expect((await stat(join(dir, "blobs"))).mtimeMs).toBe(before);
    for (const f of await readdir(join(dir, "blobs"))) await unlink(join(dir, "blobs", f));
    const holed = (await loadSession("proj-blobs", s.id))!;
    expect(holed.log).toEqual(loaded.log);
    expect(holed.threads).toEqual({});
  });

  it("lists sessions from an index, opening only files it has not seen", async () => {
    const { readFile, writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const dir = join(process.env.NINEDESIGN_HOME!, "projects", "proj-index", "sessions");
    const a = createSession("proj-index", "first");
    await saveSession(a);
    const b = createSession("proj-index", "second");
    await saveSession(b);
    const index = JSON.parse(await readFile(join(dir, ".index.json"), "utf8"));
    expect(Object.keys(index).sort()).toEqual([a.id, b.id].sort());
    expect(index[a.id].summary).toMatchObject({ id: a.id, title: "first" });

    // The listed title comes from the index while the file is unchanged...
    index[a.id].summary.title = "from the index";
    await writeFile(join(dir, ".index.json"), JSON.stringify(index));
    expect((await listSessions("proj-index")).find((x) => x.id === a.id)?.title).toBe("from the index");
    // ...a file the index does not know (an older version wrote it) is read, and the index is never taken for a session.
    const c = { ...createSession("proj-index", "third"), updatedAt: "2099-01-01T00:00:00.000Z" };
    await writeFile(join(dir, `${c.id}.json`), JSON.stringify(c));
    const listed = await listSessions("proj-index");
    expect(listed.map((x) => x.title)).toEqual(["third", expect.any(String), expect.any(String)]);
    expect(listed).toHaveLength(3);
    expect(Object.keys(JSON.parse(await readFile(join(dir, ".index.json"), "utf8")))).toHaveLength(3);
  });

  it("keeps one thread per API model and per CLI, and recaps turns a thread missed", () => {
    const s = createSession("proj-threads", "x");
    const opus = threadFor(s, { provider: "anthropic", model: "claude-opus-5-5" });
    expect(threadFor(s, { provider: "anthropic", model: "claude-opus-5-5" })).toBe(opus);
    expect(threadFor(s, { provider: "openai", model: "gpt-x" })).not.toBe(opus);
    const cc = threadFor(s, { provider: "claude-code", model: "opus" });
    expect(threadFor(s, { provider: "claude-code", model: "sonnet" })).toBe(cc); // a CLI switches models inside its session
    expect(cc.model).toBe("sonnet");

    s.log.push(
      { role: "user", text: "Make a card" },
      { role: "assistant", text: "Done.", model: "Opus" },
      { role: "tool", name: "render" },
    );
    opus.logIndex = s.log.length;
    expect(threadRecap(s, opus)).toBe("");
    const recap = threadRecap(s, cc);
    expect(recap).toContain("<conversation_so_far>");
    expect(recap).toContain("User: Make a card");
    expect(recap).toContain("Assistant (Opus): Done.");
    expect(recap).toContain("[tool: render]");
  });

  it("migrates v0.3 Anthropic sessions and v0.4 Claude Code sessions", () => {
    const messages = [
      {
        role: "user" as const,
        content: formatUserMessage("Make a card", { fileName: "F", pageName: "P", selection: [] }),
      },
      {
        role: "assistant" as const,
        content: [
          { type: "text" as const, text: "Sure." },
          { type: "tool_use" as const, id: "t1", name: "render", input: { nodes: [] } },
        ],
      },
      { role: "user" as const, content: [{ type: "tool_result" as const, tool_use_id: "t1", content: "{}" }] },
    ];
    expect(toHistory(messages)).toEqual([
      { role: "user", text: "Make a card" },
      { role: "assistant", text: "Sure." },
      { role: "tool", name: "render" },
    ]);
    const base = { id: "s1", projectId: "p", title: "t", createdAt: "", updatedAt: "" };
    const api = migrate({ ...base, messages } as never);
    expect(api.log).toHaveLength(3);
    expect(api.threads["anthropic:claude-opus-5-5"]).toMatchObject({ messages, logIndex: 3 });

    const cc = migrate({
      ...base,
      engine: "claude-code",
      history: [{ role: "user", text: "hi" }],
      claudeStarted: true,
    } as never);
    expect(cc.threads["claude-code"]).toMatchObject({ cliSessionId: "s1", logIndex: 1 });
  });
});

describe("providers", () => {
  it("accepts https endpoints and http only on localhost", () => {
    expect(normalizeBaseUrl("https://openrouter.ai/api/v1/")).toBe("https://openrouter.ai/api/v1");
    expect(normalizeBaseUrl("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    expect(() => normalizeBaseUrl("http://example.com/v1")).toThrow(/https/);
    expect(() => normalizeBaseUrl("https://user:pw@example.com")).toThrow(/credentials/);
    expect(() => normalizeBaseUrl("ftp://x")).toThrow();
  });

  it("runs Codex without shell, web or user config, with only our pre-approved MCP server", () => {
    const args = codexArgs({
      systemPrompt: 'Say "hi"',
      mcp: { url: "http://127.0.0.1:1/mcp", token: "secret" },
      model: "gpt-x",
      resumeId: "th-1",
    });
    expect(args.slice(0, 2)).toEqual(["exec", "--json"]);
    expect(args).toEqual(
      expect.arrayContaining([
        "--ignore-user-config",
        "--sandbox",
        "read-only",
        'approval_policy="never"',
        "features.shell_tool=false",
        'web_search="disabled"',
      ]),
    );
    expect(args).toContain('mcp_servers.ninedesign.default_tools_approval_mode="approve"');
    expect(args).toContain('developer_instructions="Say \\"hi\\""');
    expect(args.join(" ")).not.toContain("secret"); // the token travels in the environment
    expect(args.slice(-3)).toEqual(["resume", "th-1", "-"]);
  });
});

describe("compaction", () => {
  it("compacts at 200k by default, below 80% of the window and room for a reply, never under half", () => {
    // Large windows: the default cap, since every step re-sends the whole thread.
    expect(compactLimit(1_000_000)).toBe(DEFAULT_COMPACT_AT);
    expect(compactLimit(400_000)).toBe(DEFAULT_COMPACT_AT);
    expect(compactLimit(undefined)).toBe(DEFAULT_COMPACT_AT);
    expect(DEFAULT_COMPACT_AT).toBe(200_000);
    // 200k: a 64k reply and a step's tool results must still fit.
    expect(compactLimit(200_000)).toBe(120_000);
    expect(compactLimit(128_000)).toBe(64_000);
    expect(compactLimit(32_000)).toBe(16_000);
    // The user's own limit replaces the default, up to what the window allows; 0 switches compaction off.
    expect(compactLimit(1_000_000, 600_000)).toBe(600_000);
    expect(compactLimit(1_000_000, 2_000_000)).toBe(800_000);
    expect(compactLimit(undefined, 700_000)).toBe(FALLBACK_COMPACT_AT);
    expect(compactLimit(1_000_000, 100_000)).toBe(100_000);
    expect(compactLimit(200_000, 250_000)).toBe(120_000);
    expect(compactLimit(1_000_000, 0)).toBe(0);
  });

  it("recognizes each provider's too-long refusal, and nothing else", () => {
    const refused = (message: string, extra: object = {}) => Object.assign(new Error(message), { status: 400 }, extra);
    expect(isContextOverflow(refused("prompt is too long: 210000 tokens > 200000 maximum"))).toBe(true);
    expect(
      isContextOverflow(refused("input length and `max_tokens` exceed context limit: 150000 + 64000 > 200000")),
    ).toBe(true);
    expect(
      isContextOverflow(
        refused(
          "This model's maximum context length is 128000 tokens. However, your messages resulted in 130112 tokens.",
        ),
      ),
    ).toBe(true);
    expect(isContextOverflow(refused("Bad request", { code: "context_length_exceeded" }))).toBe(true);
    expect(
      isContextOverflow(
        refused("The input token count (1200000) exceeds the maximum number of tokens allowed (1048576)."),
      ),
    ).toBe(true);
    expect(isContextOverflow(refused("messages.3: tool_use ids must be unique"))).toBe(false);
    expect(isContextOverflow(refused("Your credit balance is too low"))).toBe(false);
    expect(isContextOverflow(Object.assign(new Error("Rate limit: too many tokens per minute"), { status: 429 }))).toBe(
      false,
    );
    expect(isContextOverflow(new Error("fetch failed"))).toBe(false);
  });

  it("keeps a real summary and drops a reply that is not one", () => {
    const text = `<summary>\n${"The user is making a landing page for a note-taking app. ".repeat(6)}\n</summary>`;
    expect(cleanSummary(text)).toMatch(/^The user is making/);
    expect(cleanSummary(text)).not.toContain("<summary>");
    expect(cleanSummary("ok")).toBe("");
    expect(summaryBlock("Frame 1:2 is the hero.")).toMatch(
      /^<conversation_summary>[\s\S]*Frame 1:2 is the hero\.\n<\/conversation_summary>$/,
    );
  });
});

describe("flows: plans", () => {
  const plan = {
    name: "Shop",
    platform: "desktop" as const,
    summary: "Browse, add to cart, pay.",
    pages: [
      { id: "list", name: "Products", purpose: "Browse", content: ["Grid"], links: ["cart"] },
      { id: "cart", name: "Cart", purpose: "Review", content: ["Items", "Total"], links: [] },
    ],
  };

  it("turns a plan into a flow with sizes and a section", () => {
    const flow = createFlow(plan);
    expect(flow).toMatchObject({ name: "Shop", width: 1440, section: "Shop · flow", status: "building" });
    expect(flow.height).toBeUndefined();
    expect(flow.pages.map((p) => p.status)).toEqual(["pending", "pending"]);
    expect(createFlow({ ...plan, platform: "mobile" })).toMatchObject({ width: 390, height: 844 });
    const prompt = pagePrompt(flow, flow.pages[0]!);
    expect(prompt).toContain("Build page 1/2");
    expect(prompt).toContain('Leads to: Cart (data-link="cart")');
    expect(prompt).toContain("This is the first page");
    expect(prompt).toContain('on the "Shop" page');
    expect(prompt).not.toContain("no design system yet");
    expect(pagePrompt(flow, flow.pages[0]!, true)).toMatch(
      /^This project has no design system yet[\s\S]*set_design_system/,
    );
  });

  it("gives a flow of several screens a Figma page of its own, not a single screen", () => {
    expect(createFlow(plan).figmaPage).toBe("Shop");
    expect(createFlow({ ...plan, pages: [{ ...plan.pages[0]!, links: [] }] }).figmaPage).toBeUndefined();
  });

  it("rejects duplicate pages and links to unknown pages", () => {
    expect(() => createFlow({ ...plan, pages: [plan.pages[0]!, plan.pages[0]!] })).toThrow(/Duplicate page id/);
    expect(() => createFlow({ ...plan, pages: [{ ...plan.pages[0]!, links: ["checkout"] }, plan.pages[1]!] })).toThrow(
      /list → checkout/,
    );
  });

  it("keeps the research behind a whole app: journeys of known pages, scope notes", () => {
    const full = {
      ...plan,
      research: ["Shoppers on phones", "Assumed: guest checkout"],
      journeys: [{ name: "Buy", pages: ["list", "cart"] }],
      scope: ["Seller tools: another app"],
      checks: ["Every price shows the currency"],
    };
    expect(PlanFlowInput.safeParse(full).success).toBe(true);
    const flow = createFlow(full);
    expect(flow).toMatchObject({ journeys: full.journeys, scope: full.scope, research: full.research });
    expect(journeyGaps(flow)).toEqual([]);
    expect(pagePrompt(flow, flow.pages[0]!)).toContain("- Every price shows the currency");

    expect(() => createFlow({ ...full, journeys: [{ name: "Buy", pages: ["list", "pay"] }] })).toThrow(/Buy: pay/);
    // Old plans without the new fields still parse.
    expect(PlanFlowInput.safeParse(plan).success).toBe(true);
  });

  it("points at journey steps without a planned link and pages in no journey", () => {
    const flow = createFlow({
      ...plan,
      pages: [...plan.pages, { id: "help", name: "Help", purpose: "FAQ", content: ["FAQ"], links: [] }],
      journeys: [{ name: "Return", pages: ["cart", "list"] }],
    });
    expect(journeyGaps(flow)).toEqual(["Return: cart does not link to list", "In no journey: help"]);
  });

  it("after the build, flags journeys with pages missing or steps not linked", () => {
    const flow = createFlow({ ...plan, journeys: [{ name: "Buy", pages: ["list", "cart"] }] });
    expect(journeyProblems(flow, [])).toEqual(["Buy: list, cart not built"]);
    for (const [i, p] of flow.pages.entries()) Object.assign(p, { status: "done", frameId: `1:${i}` });
    expect(journeyProblems(flow, [])).toEqual(["Buy: no link list → cart"]);
    expect(journeyProblems(flow, ["list>cart"])).toEqual([]);
    // An older plugin reports no edges: only missing pages count.
    expect(journeyProblems(flow)).toEqual([]);
  });
});

describe("graphics: curated fonts", () => {
  it("names the uncurated fonts of the HTML before any layout, never weights, variables or generic families", () => {
    const html = `<div class="font-['Playfair_Display'] font-[500] font-[family-name:var(--font-x)]">
      <p style="font-family: 'Comic Sans MS', cursive">a</p><p style="font-family: var(--font-sans)">b</p>
      <p class="font-[Inter,sans-serif]" style="font-family: serif">c</p></div>`;
    expect(uncuratedHtmlFonts(html)).toEqual(["Comic Sans MS"]);
  });
});

describe("plans: a proposed design system", () => {
  it("a first design system leaves nothing to a default", () => {
    expect(missingChoices({ font: "Inter" })).toEqual([
      "brandColor or accent",
      "baseColor",
      "radius",
      "mode",
      "style",
      "icons",
    ]);
    expect(
      missingChoices({
        accent: "blue",
        baseColor: "zinc",
        font: "Inter",
        radius: 0,
        mode: "dark",
        style: "lyra",
        icons: "remix",
      }),
    ).toEqual([]);
  });

  const choices = {
    brandColor: "#0f766e",
    font: "Figtree",
    headingFont: "Fraunces",
    radius: 1,
    mode: "light" as const,
    style: "luma",
    baseColor: "mist",
    icons: "phosphor",
    why: "A calm wellness app: soft teal, rounded and airy",
  };

  it("resolves the choices into a complete design system", () => {
    const planned = plannedDesignSystem(choices);
    expect(planned.why).toBe(choices.why);
    expect(planned.system).toMatchObject({
      brandColor: "#0F766E",
      accent: null,
      font: "Figtree",
      headingFont: "Fraunces",
      radius: 1,
      style: "luma",
      icons: "phosphor",
      baseColor: "mist",
    });
  });

  it("tells the model what each style looks like, so its shapes match the radius", () => {
    // Written out once, on set_design_system (always sent with the plans); a plan points to it.
    const planned = (z.toJSONSchema(PlanDesignInput) as any).properties.designSystem.properties.style.description;
    expect(planned).toMatch(/set_design_system's style/);
    const style = (z.toJSONSchema(LOCAL_TOOLS.set_design_system.schema) as any).properties.style.description;
    expect(style).toMatch(/sera: Editorial and typographic:.*no rounding/);
    expect(style).toMatch(/maia: .*pill buttons/);
    expect(style).toContain("Pick the style whose shapes match the radius you choose.");
  });

  it("refuses fonts that are not curated, naming the ones that are", () => {
    expect(() => plannedDesignSystem({ ...choices, font: "Comic Sans MS" })).toThrow(/not one of the curated.*Inter/);
  });

  it("goes into the plan and its brief, and a flow's first page builds with it instead of setting one up", () => {
    const goal = { goal: "Home of Calm", platform: "iPhone", research: ["a", "b"], direction: "Soft" };
    const input = PlanDesignInput.parse({
      ...goal,
      sections: [{ name: "Hero", purpose: "x" }],
      checks: ["a", "b"],
      designSystem: choices,
    });
    const plan = createPlan(input, "pending", plannedDesignSystem(input.designSystem!));
    expect(plan.designSystem?.system.font).toBe("Figtree");
    expect(planBrief(plan)).toContain("Design system (applied before the first design, do not set it again)");
    expect(PlanDesignInput.safeParse({ ...input, designSystem: { ...choices, why: undefined } }).success).toBe(false);

    const flowPlan = {
      name: "Calm",
      platform: "mobile" as const,
      summary: "Meditate.",
      pages: [
        { id: "home", name: "Home", purpose: "x", content: ["x"], links: [] },
        { id: "play", name: "Play", purpose: "x", content: ["x"], links: [] },
      ],
    };
    const flow = createFlow(flowPlan, plannedDesignSystem(choices));
    const first = pagePrompt(flow, flow.pages[0]!, true);
    expect(first).not.toContain("This project has no design system yet");
    expect(first).toContain("brand #0F766E, Figtree / headings Fraunces");
    expect(pagePrompt(flow, flow.pages[0]!)).not.toContain("brand #0F766E");
  });
});

describe("plans for one screen", () => {
  const input = {
    goal: "Pricing page for Quill, a note app for students",
    platform: "Responsive web 1440/768/390",
    research: ["Students compare price first", "Assumed: three plans, monthly and yearly"],
    direction: "Notebook paper with one ink color",
    sections: [
      { name: "Hero", purpose: "The promise", content: ["Headline", "Billing toggle"] },
      { name: "Plans", purpose: "Compare three plans" },
    ],
    checks: ["Three plans side by side on desktop", "One primary action per plan"],
  };

  it("validates tight bounds", () => {
    expect(PlanDesignInput.safeParse(input).success).toBe(true);
    expect(PlanDesignInput.safeParse({ ...input, checks: ["only one"] }).success).toBe(false);
    expect(PlanDesignInput.safeParse({ ...input, research: Array(6).fill("x") }).success).toBe(false);
    expect(PlanDesignInput.safeParse({ ...input, sections: [] }).success).toBe(false);
    expect(PlanDesignInput.safeParse({ ...input, goal: "x".repeat(401) }).success).toBe(false);
  });

  it("makes a plan, a brief and the result the model reads", () => {
    const plan = createPlan(PlanDesignInput.parse(input), "pending");
    expect(plan).toMatchObject({ approval: "pending", sections: [{ name: "Hero" }, { name: "Plans", content: [] }] });
    expect(planBrief(plan)).toContain("2. Plans: Compare three plans");
    expect(planBrief(plan)).toContain("- One primary action per plan");
    expect(planResult(plan, true)).toMatch(/Stop here: draw nothing/);
    expect(planResult(plan, false)).toMatch(/Now build it as planned/);
  });

  it("keeps up to five learned principles with their sources", () => {
    const learned = [
      {
        principle: "The recommended tier stands out by contrast, not a border",
        source: "https://shadcnblocks.com/block/pricing-9",
      },
    ];
    const plan = createPlan(PlanDesignInput.parse({ ...input, learned }), "pending");
    expect(plan.learned).toEqual(learned);
    expect(planBrief(plan)).toContain("Learned from references");
    expect(planBrief(plan)).toContain("never reproduce a reference's layout");
    expect(createPlan(PlanDesignInput.parse(input), "pending")).not.toHaveProperty("learned");
    expect(PlanDesignInput.safeParse({ ...input, learned: Array(6).fill(learned[0]) }).success).toBe(false);
    expect(
      PlanDesignInput.safeParse({ ...input, learned: [{ principle: "x".repeat(201), source: "a" }] }).success,
    ).toBe(false);
    expect(PlanDesignInput.safeParse({ ...input, learned: [{ principle: "x" }] }).success).toBe(false);
    expect(PlanFlowInput.shape.learned.safeParse(learned).success).toBe(true);
  });

  it("names the tools that write to the canvas", () => {
    for (const name of [
      "render_html",
      "render",
      "update",
      "duplicate",
      "draw_diagram",
      "set_design_system",
      "plan_variants",
    ])
      expect(writesCanvas(name)).toBe(true);
    for (const name of ["screenshot", "check_design", "get_selection", "plan_design", "plan_flow", "load_skill"])
      expect(writesCanvas(name)).toBe(false);
    expect(writesCanvas("audit_design_system", { fix: false })).toBe(false);
    expect(writesCanvas("audit_design_system", { fix: true })).toBe(true);
  });

  it("gives a flow page's review the flow's checks", () => {
    const flow = createFlow({
      name: "Shop",
      platform: "desktop",
      summary: "Browse and pay.",
      pages: [
        { id: "list", name: "Products", purpose: "Browse", content: ["Grid"], links: ["cart"] },
        { id: "cart", name: "Cart", purpose: "Review", content: ["Items"], links: [] },
      ],
      checks: ["Prices in EUR"],
    });
    expect(flowPageContext(flow, "cart")).toEqual({
      goal: "Shop: Browse and pay.",
      sections: [{ name: "Items", purpose: "Review" }],
      checks: ["Prices in EUR"],
    });
    expect(flowPageContext({ ...flow, checks: undefined }, "cart")).toBeUndefined();
  });
});

describe("handoff: code export", () => {
  const html = `<div data-figma-id="1:1" data-name="Pricing" class="flex flex-col gap-4 bg-background p-6" style="background-image:url(&quot;https://x.test/a.png&quot;);background-size:cover">
  <h1 data-figma-id="1:2" class="text-2xl font-bold">Plans {for} teams</h1>
  <img data-figma-id="1:3" src="https://x.test/b.png" class="size-10 rounded-full">
  <label for="email" class="ds-label">Email</label>
  <figma-instance data-figma-id="1:4" data-name="Logo" component="9:1"></figma-instance>
</div>`;
  it("drops Figma attributes and turns unknown instances into comments", () => {
    const clean = cleanHtml(html);
    expect(clean).not.toContain("data-figma-id");
    expect(clean).toContain("<!-- Logo (Figma component instance) -->");
  });
  it("converts to valid-looking JSX", () => {
    const jsx = htmlToJsx(html);
    expect(jsx).toContain('className="flex flex-col gap-4 bg-background p-6"');
    expect(jsx).toContain('style={{ backgroundImage: "url(\\"https://x.test/a.png\\")", backgroundSize: "cover" }}');
    expect(jsx).toContain('<img src="https://x.test/b.png" className="size-10 rounded-full" />');
    expect(jsx).toContain('htmlFor="email"');
    expect(jsx).toContain('Plans {"{"}for{"}"} teams');
    expect(jsx).toContain("{/* Logo (Figma component instance) */}");
    expect(componentName("Pricing / Desktop")).toBe("PricingDesktop");
    expect(reactComponent("Pricing", "<div></div>")).toMatch(/export function Pricing\(\) \{/);
  });
});

describe("brand from a website", () => {
  it("reduces CSS to custom properties, frequent colors, fonts and radii", () => {
    const css = [
      `:root { --brand-primary: #FF5A1F; --radius: 0.5rem; --unused: block; }
       body { font-family: "Plus Jakarta Sans", system-ui, sans-serif; color: #111111; background: #ffffff; }
       .btn { background: #FF5A1F; border-radius: 8px; } .btn:hover { background: #e14a12; }
       .card { border-radius: 12px; } .tag { background: #ff5a1f; border-radius: 8px; font-family: var(--font); }`,
    ];
    const b = analyzeBrand("", css);
    expect(b.customProperties).toEqual(expect.arrayContaining(["--brand-primary: #FF5A1F", "--radius: 0.5rem"]));
    expect(b.customProperties.some((p) => p.startsWith("--unused"))).toBe(false);
    expect(b.colors[0]).toEqual({ value: "#ff5a1f", uses: 3 });
    expect(b.colors.some((c) => c.value === "#ffffff")).toBe(false);
    expect(b.fonts).toEqual([{ family: "Plus Jakarta Sans", uses: 1 }]);
    expect(b.radii[0]).toEqual({ value: "8px", uses: 2 });
  });
});

describe("diagrams and charts", () => {
  it("lays a flow out in layers, back links included", () => {
    const input = {
      title: "Checkout",
      direction: "right" as const,
      nodes: ["cart", "address", "payment", "done", "help"].map((id) => ({ id, label: id, kind: "screen" as const })),
      edges: [
        { from: "cart", to: "address" },
        { from: "address", to: "payment" },
        { from: "cart", to: "payment", label: "saved address" },
        { from: "payment", to: "done" },
        { from: "payment", to: "cart" },
      ],
    };
    expect(Object.fromEntries(layers(input))).toEqual({ cart: 0, address: 1, payment: 2, done: 3, help: 0 });
    const html = diagramHtml(input, true);
    expect(html.match(/<path d="M[^"]*C/g)?.length).toBe(5);
    expect(html).toContain('stroke-dasharray="5 4"'); // payment → cart goes back
    expect(html).toContain(">saved address<");
    expect(html).not.toContain("<marker");
  });

  it("picks nice axis ticks and draws bars, lines and donuts", () => {
    expect(niceScale(0, 87)).toEqual({ min: 0, max: 100, step: 20 });
    expect(niceScale(0, 1234)).toEqual({ min: 0, max: 1250, step: 250 });
    const bars = chartHtml(
      {
        type: "bar",
        labels: ["Jan", "Feb", "Mar"],
        series: [
          { name: "A", values: [3, 5, 2] },
          { name: "B", values: [1, 2, 4] },
        ],
        width: 400,
        height: 200,
        legend: true,
      },
      { grid: "#FFFFFF1A" },
    );
    expect(bars.match(/<rect /g)?.length).toBe(6);
    expect(bars).toContain('stroke="#FFFFFF" stroke-opacity="0.1"');
    expect(bars).toContain('data-name="Legend"');
    const donut = chartHtml({
      type: "donut",
      labels: ["A", "B"],
      series: [{ name: "Share", values: [60, 40] }],
      width: 200,
      height: 200,
      legend: true,
    });
    expect(donut.match(/<path /g)?.length).toBe(2);
    const line = chartHtml({
      type: "area",
      labels: ["1", "2", "3"],
      series: [{ name: "Users", values: [10, 30, 20] }],
      width: 300,
      height: 150,
      legend: false,
      valuePrefix: "$",
    });
    expect(line).toContain('fill-opacity="0.15"');
    expect(line).toContain(">$30<");
  });
});

describe("spend", () => {
  it("prices Claude API turns from list prices, and nothing else", () => {
    const usage = { inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 20_000 };
    // Opus 5.5: $4 in, $20 out, $0.20 cache reads, $5 cache writes (per million).
    expect(turnCost({ provider: "anthropic", model: "claude-opus-5-5" }, usage)).toBeCloseTo(0.4 + 0.2 + 0.2 + 0.1, 6);
    expect(turnCost({ provider: "anthropic", model: "claude-haiku-5-5" }, usage)).toBeCloseTo(
      0.01 + 0.005 + 0.01 + 0.0025,
      6,
    );
    expect(turnCost({ provider: "claude-code", model: "claude-opus-5-5" }, usage)).toBeUndefined();
    expect(turnCost({ provider: "openai", model: "gpt-5.5" }, usage)).toBeUndefined();
  });
});

describe("selftest", () => {
  it("sends valid tool inputs and reports pass, fail and skip", async () => {
    const seen: string[] = [];
    let n = 0;
    const call = async (name: string, input: any): Promise<any> => {
      seen.push(name);
      const schema = (TOOL_INPUTS as any)[name] ?? (INTERNAL_TOOL_INPUTS as any)[name];
      const parsed = schema.safeParse(input);
      if (!parsed.success) throw new Error(`invalid ${name} input: ${parsed.error.message}`);
      switch (name) {
        case "render":
          return {
            rootId: `1:${++n}`,
            created: {},
            warnings: [],
            components: input.nodes.some((x: any) => x.component)
              ? [{ name: "Selftest Chip", id: "9:9", properties: {} }]
              : [],
          };
        case "inspect_node":
          return {
            size: [390, 300],
            layoutMode: "VERTICAL",
            parent: { type: "PAGE", name: "9design · Self-test" },
            annotations: 1,
            reactions: [
              {
                trigger: { type: "AFTER_TIMEOUT", timeout: 1500 },
                actions: [{ transition: { type: "SMART_ANIMATE", duration: 0.3, easing: { type: "EASE_OUT" } } }],
              },
            ],
          };
        case "get_selection":
          return {
            nodes: [
              { id: "t1", type: "text", text: seen.filter((x) => x === "update").length ? "Self-test ✓" : "Self-test" },
              { id: "im", type: "image" },
            ],
          };
        case "screenshot":
          return { kind: "image", base64: "x".repeat(200), width: 10, height: 10 };
        case "check_design":
          return { findings: [{ rule: "low-contrast" }, { rule: "text-overflow" }] };
        case "duplicate":
          return { id: "2:1", warnings: [] };
        case "get_texts":
          return { count: 3, texts: [{ text: "a" }, { text: "b" }] };
        case "annotate":
          return { applied: 1 };
        case "prototype":
          return { applied: 2, warnings: [] };
        case "wire_states":
          return { wired: 1 };
        case "motion":
          throw new Error("Figma Motion is not available in this Figma version.");
        case "audit_design_system":
          return { summary: "0 values" };
        case "link_flow":
          return { links: 0 };
        case "get_page_overview":
          return { pages: [{ name: "Page 1" }] };
        case "organize":
          return { pages: ["Page 1"] };
        default:
          return {};
      }
    };
    const ctx = { projectId: "selftest-unit", notify() {}, workspaceChanged() {}, callTool: call } as any;
    const results = await runSelfTest(call as any, ctx, "Page 1", false);
    const by = Object.fromEntries(results.map((r) => [r.name, r.status]));
    expect(by["motion (Figma Motion, Beta)"]).toBe("skip");
    expect(by["save_version"]).toBe("skip");
    // render_html needs Chrome; without it that check fails and the page is kept.
    const failing = results.filter((r) => r.status === "fail").map((r) => r.name);
    expect(failing.every((f) => f.startsWith("render_html") || f.startsWith("prototype"))).toBe(true);
    expect(selftestReport(results)).toMatch(/^Self-test: \d+ passed/);
  });

  it("draws on the current page when the file is at its plan's page limit", async () => {
    const renders: any[] = [];
    let cleanup: any;
    let n = 0;
    const call = async (name: string, input: any): Promise<any> => {
      if (name === "render") {
        if (input.page)
          throw new Error(
            "in createPage: The Starter plan only comes with 3 pages. Upgrade to Professional for unlimited pages",
          );
        renders.push(input);
        return {
          rootId: `1:${++n}`,
          created: {},
          warnings: [],
          components: input.nodes.some((x: any) => x.component) ? [{ name: "Selftest Chip", id: "9:9" }] : [],
        };
      }
      if (name === "selftest_cleanup") cleanup = input;
      if (name === "inspect_node")
        return {
          size: [390, 300],
          layoutMode: "VERTICAL",
          parent: { type: "PAGE", name: "Page 1" },
          annotations: 1,
          reactions: [],
        };
      if (name === "get_selection")
        return {
          nodes: [
            { id: "t1", type: "text", text: "Self-test ✓" },
            { id: "im", type: "image" },
          ],
        };
      if (name === "check_design") return { findings: [{ rule: "low-contrast" }, { rule: "text-overflow" }] };
      if (name === "duplicate") return { id: "2:1" };
      return {};
    };
    const ctx = { projectId: "selftest-limit", notify() {}, workspaceChanged() {}, callTool: call } as any;
    const results = await runSelfTest(call as any, ctx, "Page 1", false);
    expect(results[0]).toMatchObject({ status: "pass", detail: expect.stringContaining("page limit") });
    expect(renders.length).toBeGreaterThan(3);
    expect(renders.every((r) => !("page" in r))).toBe(true);
    // Cleanup (when nothing failed) removes only what the self-test made, never a page.
    if (cleanup) expect(cleanup.nodeIds).toEqual(expect.arrayContaining(["1:1", "2:1"]));
  });
});

describe("designer edits", () => {
  it("describes what the designer changed by hand, without layout noise", () => {
    const before = trimSnapshot([
      { id: "1", parent: null, name: "Hero", type: "frame", padding: 24, gap: 16, fill: "#FFFFFF", x: 0, width: 1440 },
      { id: "2", parent: "1", name: "Eyebrow", type: "text", text: "NEW", fontSize: 12 },
      { id: "3", parent: "1", name: "Title", type: "text", text: "Ship faster", fontSize: 48, color: "#111111" },
      { id: "4", parent: "1", name: "Badge", type: "frame" },
      { id: "5", parent: "4", name: "Badge label", type: "text", text: "Beta" },
    ]);
    const after = trimSnapshot([
      {
        id: "1",
        parent: null,
        name: "Hero",
        type: "frame",
        padding: 32,
        gap: 16,
        fill: "#FFFFFF",
        x: 200,
        width: 1200,
      },
      { id: "3", parent: "1", name: "Title", type: "text", text: "Ship faster", fontSize: 56, color: "$primary" },
      { id: "9", parent: "1", name: "Note", type: "text", text: "No credit card" },
    ]);
    expect(describeEdits(before, after)).toEqual([
      '"Hero" padding: 24 → 32',
      'Deleted "Eyebrow" (text "NEW")',
      '"Title" color: "#111111" → "$primary"',
      '"Title" fontSize: 48 → 56',
      'Deleted "Badge"',
      'Added text "Note" in "Hero" (text "No credit card")',
    ]);
  });
});

describe("FigJam diagram layout", () => {
  it("places native shapes in layers without overlaps", () => {
    const boxes = diagramLayout({
      title: "Flow",
      direction: "right",
      nodes: ["a", "b", "c", "d"].map((id) => ({ id, label: id.toUpperCase(), kind: "screen" as const })),
      edges: [
        { from: "a", to: "b" },
        { from: "a", to: "c" },
        { from: "b", to: "d" },
      ],
    });
    const by = Object.fromEntries(boxes.map((b) => [b.id, b]));
    expect(by.b!.x).toBeGreaterThan(by.a!.x);
    expect(by.b!.x).toBe(by.c!.x);
    expect(by.d!.x).toBeGreaterThan(by.b!.x);
    for (const p of boxes)
      for (const q of boxes)
        if (p !== q) expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true);
  });
});

describe("references during research: the browser budget", () => {
  it("allows a few browser actions before the first drawing, then refuses with a clear error", () => {
    const budget = new ReferenceBudget(3);
    budget.turnStarted(false);
    for (const action of ["open", "scroll", "click"]) budget.spend(action);
    // Text stays free.
    budget.spend("search");
    budget.spend("read");
    expect(() => budget.spend("watch")).toThrow(/Reference budget for research used \(3 browser actions/);
  });

  it("resets per turn, ends with the first drawing and does not apply to second opinions", () => {
    const budget = new ReferenceBudget(1);
    budget.turnStarted(false);
    budget.spend("open");
    expect(() => budget.spend("open")).toThrow();
    budget.drew();
    expect(() => budget.spend("open")).not.toThrow();

    budget.turnStarted(false);
    budget.spend("open");
    expect(() => budget.spend("back")).toThrow();

    budget.turnStarted(true);
    for (let i = 0; i < 10; i++) budget.spend("open");
    expect(RESEARCH_BROWSER_ACTIONS).toBe(10);
  });

  it("browse_reference spends the budget before it opens anything", async () => {
    const budget = new ReferenceBudget(0);
    budget.turnStarted(false);
    const ctx = {
      projectId: "p",
      notify: () => {},
      workspaceChanged: () => {},
      callTool: () => Promise.reject(new Error("no canvas")),
      references: { spend: (a: string) => budget.spend(a), mobile: () => false },
    } as LocalToolContext;
    await expect(
      LOCAL_TOOLS.browse_reference.run({ action: "open", url: "https://shadcnblocks.com/blocks/pricing" }, ctx),
    ).rejects.toThrow(/Reference budget for research used/);
  });
});

describe("reference sites by platform", () => {
  it("tells a mobile app from the user's words, a plan's platform or a device", () => {
    for (const text of [
      "Design a habit tracker mobile app",
      "an iOS app for runners",
      "Android onboarding",
      "iPhone settings screen",
      "thiết kế app mobile đặt lịch",
      "ứng dụng di động cho quán cà phê",
      "iOS app 393",
    ])
      expect(mentionsMobileApp(text), text).toBe(true);
    for (const text of [
      "A pricing page for a note-taking app",
      "Responsive web 1440/768/390",
      "a mobile-friendly landing page",
      "",
    ])
      expect(mentionsMobileApp(text), text).toBe(false);
    expect(isMobileDevice("iphone")).toBe(true);
    expect(isMobileDevice("ipad")).toBe(true);
    expect(isMobileDevice("desktop")).toBe(false);
    expect(isMobileDevice(undefined)).toBe(false);
  });

  it("knows which designs each site shows", () => {
    const links = [
      { url: "https://mobbin.com/browse/ios/apps", platform: "mobile" as const },
      { url: "https://www.land-book.com/", platform: "web" as const },
      { url: "https://screenlane.com/web/", platform: "web" as const },
      { url: "https://screenlane.com/ios/", platform: "mobile" as const },
      { url: "https://pageflows.com/" }, // saved before platforms existed
    ];
    expect(hostPlatforms("shadcnblocks.com", links)).toEqual(["web"]);
    expect(hostPlatforms("www.shadcnspace.com", links)).toEqual(["web"]);
    expect(hostPlatforms("mobbin.com", links)).toEqual(["mobile"]);
    expect(hostPlatforms("land-book.com", links)).toEqual(["web"]);
    expect(hostPlatforms("screenlane.com", links)).toEqual(["web", "mobile"]); // saved both ways
    expect(hostPlatforms("pageflows.com", links)).toEqual(["web"]);
    expect(hostPlatforms("dribbble.com", links)).toEqual([]); // linked in the chat: fits anything
    const hosts = ["shadcnblocks.com", "mobbin.com", "land-book.com", "screenlane.com", "dribbble.com"];
    expect(hostsFor(hosts, links, "mobile")).toEqual(["mobbin.com", "screenlane.com", "dribbble.com"]);
    expect(hostsFor(hosts, links, "web")).toEqual([
      "shadcnblocks.com",
      "land-book.com",
      "screenlane.com",
      "dribbble.com",
    ]);
  });

  const ctxFor = (target: "web" | "mobile", hosts: string[], spent: string[]) =>
    ({
      projectId: "p",
      notify: () => {},
      workspaceChanged: () => {},
      callTool: () => Promise.reject(new Error("no canvas")),
      referenceHosts: () => Promise.resolve(hosts),
      references: { spend: (a: string) => void spent.push(a), mobile: () => target === "mobile" },
    }) as LocalToolContext;

  it("refuses web galleries for a mobile app before opening anything", async () => {
    const spent: string[] = [];
    const ctx = ctxFor("mobile", [], spent);
    for (const url of [
      "https://shadcnblocks.com/blocks/pricing",
      "www.shadcnspace.com/blocks",
      "https://motionsites.ai",
    ])
      await expect(LOCAL_TOOLS.browse_reference.run({ action: "open", url }, ctx)).rejects.toThrow(
        /shows websites and web apps, not designs for a mobile app\. There is no reference site for a mobile app yet/,
      );
    expect(spent).toEqual([]);

    // With a site for mobile apps (here linked in the chat), the refusal names it.
    await expect(
      LOCAL_TOOLS.browse_reference.run(
        { action: "open", url: "https://shadcnblocks.com/blocks" },
        ctxFor("mobile", ["mobbin.com"], []),
      ),
    ).rejects.toThrow(/Reference sites for a mobile app: mobbin\.com\./);
  });

  it("searches only the sites for the platform designed", async () => {
    const none = await LOCAL_TOOLS.browse_reference.run(
      { action: "search", find: "onboarding" },
      ctxFor("mobile", [], []),
    );
    expect(none).toMatch(/^There is no reference site for a mobile app yet/);
    const own = await LOCAL_TOOLS.browse_reference.run(
      { action: "search", find: "onboarding" },
      ctxFor("mobile", ["mobbin.com"], []),
    );
    expect(own).not.toMatch(/no reference site/);
    const web = await LOCAL_TOOLS.browse_reference.run({ action: "search", find: "pricing" }, ctxFor("web", [], []));
    expect(web).not.toMatch(/no reference site/);
  });
});

describe("token diet", () => {
  it("hands the model the selection as HTML, the DSL only when it asks", () => {
    const read = {
      nodes: [{ id: "1:2", type: "frame" }],
      html: [{ id: "1:2", html: '<div data-figma-id="1:2"></div>' }],
    };
    expect(forModel("get_selection", {}, read)).toEqual({ html: read.html });
    expect(forModel("get_selection", { dsl: true }, read)).toEqual(read);
    // Without HTML (it could not be made) the DSL stays; other tools are untouched.
    expect(forModel("get_selection", {}, { nodes: read.nodes })).toEqual({ nodes: read.nodes });
    expect(forModel("screenshot", {}, read)).toBe(read);
  });

  it("reports the first ids of a large direct render, and how many more", () => {
    const created = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`n${i}`, `1:${i}`]));
    const out = forModel("render", {}, { rootId: "1:0", created }) as any;
    expect(Object.keys(out.created)).toHaveLength(MAX_CREATED_IDS);
    expect(out.created.n0).toBe("1:0");
    expect(out.createdMore).toMatch(/^140 more layers/);
    const small = { rootId: "1:0", created: { a: "1:0" } };
    expect(forModel("render", {}, small)).toBe(small);
  });

  it("hands over whole layers up to a budget, and the ids of the rest", () => {
    const big = (id: string) => ({ id, html: "x".repeat(15_000) });
    const out = forModel("get_selection", {}, { html: [big("1:1"), big("1:2"), big("1:3")] }) as any;
    expect(out.html.map((h: any) => h.id)).toEqual(["1:1", "1:2"]);
    expect(out.omitted).toMatch(/1 more layer.*ids 1:3/);
    // One layer larger than the budget: its head.
    const huge = forModel("get_selection", {}, { html: [{ id: "2:1", html: "y".repeat(90_000) }] }) as any;
    expect(huge.html[0].html.length).toBeLessThan(MAX_SELECTION_RESULT_CHARS + 200);
    expect(huge.omitted).toBeUndefined();
  });

  it("writes shared schema parts once, under a name that is not itself a cost", () => {
    const render = jsonSchema(TOOL_INPUTS.render) as { $defs: Record<string, unknown> };
    expect(render).toHaveProperty("$defs");
    expect(JSON.stringify(render).length / 4).toBeLessThan(5_000);

    // Zod calls them "__schema<n>"; render names them in ~140 places, so the prefix alone is ~500 tokens.
    const text = JSON.stringify(render);
    expect(text).not.toContain("__schema");
    expect(Object.keys(render.$defs).length).toBeGreaterThan(20);

    // Every reference still points at a definition that is there.
    const refs = [...text.matchAll(/"\$ref":"#\/\$defs\/([^"]+)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(50);
    for (const ref of new Set(refs)) expect(Object.keys(render.$defs)).toContain(ref);
  });
});

describe("Claude model names", async () => {
  const { claudeModelLabel, rememberClaudeModels } = await import("../src/providers/claude-models");
  it("names aliases by their line, known ids by version, and listed models by the API's name", () => {
    expect(claudeModelLabel("opus")).toBe("Opus");
    expect(claudeModelLabel("claude-sonnet-5-5")).toBe("Sonnet 5.5");
    expect(claudeModelLabel("claude-opus-7-0")).toBeUndefined();
    rememberClaudeModels([{ id: "claude-opus-7-0", label: "Opus 7" }]);
    expect(claudeModelLabel("claude-opus-7-0")).toBe("Opus 7");
  });
});

describe("fields the schema does not have", () => {
  const parse = (input: unknown) => droppedKeys(input, TOOL_INPUTS.render.parse(input));

  it("names a misspelt property instead of letting the design be quietly wrong", () => {
    const note = parse({
      nodes: [
        { id: "a", type: "frame", width: 100, height: 100 },
        { id: "t", parent: "a", type: "text", text: "Hi", size: 32, weight: 700 },
      ],
    });

    expect(note).toContain("nodes[1].size");
    expect(note).toContain("nodes[1].weight");
    expect(note).toContain("Check the spelling");
  });

  it("says nothing when every field is in the schema", () => {
    expect(parse({ nodes: [{ id: "t", type: "text", text: "Hi", fontSize: 32, fontWeight: 700 }] })).toBeNull();
    // A field the model wrote as undefined is not a mistake.
    expect(parse({ nodes: [{ id: "a", type: "frame", gap: undefined }] })).toBeNull();
  });

  it("keeps the note short when a lot was ignored", () => {
    const note = parse({ nodes: Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, type: "frame", nope: 1 })) });

    expect(note).toContain("and 6 more");
  });
});

describe("binding a color to a token", () => {
  // shadcn's own light palette: three tokens are white, and `primary-foreground` is tinted.
  const THEME = {
    background: "#ffffff",
    foreground: "#0c0a09",
    card: "#ffffff",
    popover: "#ffffff",
    primary: "#1f4d3a",
    "primary-foreground": "#f7fbf9",
    muted: "#f5f5f4",
    "muted-foreground": "#79716b",
    border: "#e7e5e4",
    input: "#e7e5e4",
  };
  const binder = (tokens: Record<string, string> = THEME) => new Binder(tokens, {});

  it("picks the token that matches how the color is used", () => {
    const b = binder();

    expect(b.bind("#FFFFFF", "fill")).toBe("$background");
    expect(b.bind("#0C0A09", "text")).toBe("$foreground");
    expect(b.bind("#E7E5E4", "stroke")).toBe("$border");
    // `input` comes before `border` for a fill: a filled divider is not a border.
    expect(b.bind("#E7E5E4", "fill")).toBe("$input");
  });

  it("keeps a color no token of its use covers", () => {
    // This theme has no white foreground token, so a white label stays white. Binding it to
    // `background` — the nearest white — would turn the text dark with the dark mode.
    expect(binder().bind("#FFFFFF", "text")).toBe("#FFFFFF");
    // With a white `primary-foreground` there is a token for it, and it binds.
    expect(binder({ ...THEME, "primary-foreground": "#ffffff" }).bind("#FFFFFF", "text")).toBe("$primary-foreground");
  });

  it("still binds a token the theme's roles do not name", () => {
    // A variable from the user's own file says nothing about its use, so it stays eligible.
    const b = binder({ ...THEME, "brand-ink": "#101820" });
    expect(b.bind("#101820", "text")).toBe("$brand-ink");
    expect(b.bind("#101820", "fill")).toBe("$brand-ink");
  });

  it("lets a class name the token, over the preference list", () => {
    const b = binder();
    expect(b.bind("#FFFFFF", "fill", "rounded-xl bg-card")).toBe("$card");
    expect(b.bind("#FFFFFF", "fill", "bg-popover")).toBe("$popover");
  });
});

describe("the tools a turn is given", () => {
  const cost = (specs: { description: string; parameters: unknown }[]) =>
    specs.reduce((n, s) => n + estimateTokens(s.description) + estimateTokens(JSON.stringify(s.parameters)), 0);

  it("drops the tools an editor cannot run, and nothing else", () => {
    // sticky_notes refuses outside FigJam, so its schema is dead weight in a design file.
    expect(chatCanvasTools("figma")).not.toContain("sticky_notes");
    expect(chatCanvasTools("figma")).toEqual(expect.arrayContaining(["render", "prototype", "annotate"]));
    // In FigJam nothing is dropped: undefined keeps the full list and its cached prefix.
    expect(chatCanvasTools("figjam")).toBeUndefined();
    expect(chatCanvasTools(undefined)).toEqual(chatCanvasTools("figma"));
  });

  it("scopes a page turn to the tools its prompt asks for", () => {
    // The flow and job prompts say: call render_html once, check it with a screenshot, fix problems.
    expect(JOB_TOOLS.local).toContain("render_html");
    expect(JOB_TOOLS.canvas).toEqual(expect.arrayContaining(["render", "update", "screenshot", "check_design"]));
    for (const gone of ["prototype", "motion", "annotate", "organize", "sticky_notes", "audit_design_system"])
      expect(JOB_TOOLS.canvas, gone).not.toContain(gone);
    for (const gone of ["plan_flow", "plan_design", "browse_reference", "set_design_system", "export_code"])
      expect(JOB_TOOLS.local, gone).not.toContain(gone);

    const full = cost(toolSpecs(DEFAULT_LOCAL_TOOLS));
    // The whole set is the largest fixed cost of a turn (~19k today), re-sent on every step.
    expect(full).toBeGreaterThan(12_000);
  });

  it("sends a kept thread the chat's tool list on every turn, and a fresh thread only its own", () => {
    // A different list would re-write the whole conversation in the provider's cache.
    const job = { localTools: JOB_TOOLS.local, canvasTools: JOB_TOOLS.canvas };
    const kept = sentTools(job, true, "figma");
    expect(kept).toEqual({ localTools: DEFAULT_LOCAL_TOOLS, canvasTools: chatCanvasTools("figma") });
    expect(sentTools({ localTools: [...DEFAULT_LOCAL_TOOLS, "reply_comment"] }, true, "figma").localTools).toEqual([
      ...DEFAULT_LOCAL_TOOLS,
      "reply_comment",
    ]);
    expect(sentTools(job, false, "figma")).toBe(job);
  });

  it("refuses a tool outside the turn's scope even though its schema was sent", async () => {
    const out = await executeTool(
      "plan_design",
      {},
      {
        callTool: async () => ({}),
        local: { projectId: "scope", notify: () => {}, workspaceChanged: () => {}, callTool: async () => ({}) },
        allowedLocal: JOB_TOOLS.local,
        allowedCanvas: JOB_TOOLS.canvas,
        signal: new AbortController().signal,
      },
    );
    expect(out).toEqual({ ok: false, error: "plan_design is not one of this turn's tools." });
  });
});
