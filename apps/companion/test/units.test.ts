import { afterEach, describe, expect, it, vi } from "vitest";
import { transcriptText } from "../src/agent";
import { fetchImage, isPrivateAddress, resolveAssets } from "../src/assets";
import { addMemory, deleteMemory, readMemory } from "../src/memory";
import { formatUserMessage } from "../src/prompt";
import { createSession, listSessions, loadSession, saveSession, toHistory } from "../src/sessions";
import { loadSkills, parseSkill } from "../src/skills";

describe("assets: SSRF guard", () => {
  it("flags private, loopback and link-local addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "151.101.1.69", "2606:4700::1111"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("refuses non-https and local image URLs without fetching", async () => {
    expect(await fetchImage("http://example.com/a.png")).toMatchObject({ kind: "error", message: expect.stringMatching(/https/) });
    expect(await fetchImage("https://localhost/a.png")).toMatchObject({ kind: "error", message: expect.stringMatching(/local/) });
    expect(await fetchImage("https://192.168.0.10/a.png")).toMatchObject({ kind: "error", message: expect.stringMatching(/private/) });
  });
});

describe("assets: resolution", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("downloads icons for render calls and reports unknown ones", async () => {
    const fetchMock = vi.fn(async (url: string | URL) =>
      String(url).includes("/lucide/check.svg") ? new Response('<svg viewBox="0 0 24 24"></svg>') : new Response("404", { status: 404 }),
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
    expect(names).toEqual(expect.arrayContaining(["dashboard", "forms", "landing-page", "mobile-app"]));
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
    s.messages.push({ role: "user", content: formatUserMessage("hi", { fileName: "F", pageName: "P", selection: [] }) });
    await saveSession(s);
    expect((await listSessions("proj-sess")).map((x) => x.id)).toEqual([s.id]);
    expect((await loadSession("proj-sess", s.id))?.messages).toHaveLength(1);
    expect(await loadSession("proj-sess", "../../etc/passwd")).toBeNull();
  });

  it("strips the context block from history and summarizes tools in transcripts", () => {
    const messages = [
      { role: "user" as const, content: formatUserMessage("Make a card", { fileName: "F", pageName: "P", selection: [] }) },
      {
        role: "assistant" as const,
        content: [
          { type: "text" as const, text: "Sure." },
          { type: "tool_use" as const, id: "t1", name: "render", input: { nodes: [] } },
        ],
      },
      { role: "user" as const, content: [{ type: "tool_result" as const, tool_use_id: "t1", content: "{\"rootId\":\"1:2\"}" }] },
    ];
    expect(toHistory(messages)).toEqual([
      { role: "user", text: "Make a card" },
      { role: "assistant", text: "Sure." },
      { role: "tool", name: "render" },
    ]);
    const text = transcriptText(messages);
    expect(text).toContain("TOOL CALL render");
    expect(text).toContain("TOOL RESULT: {\"rootId\":\"1:2\"}");
  });
});
