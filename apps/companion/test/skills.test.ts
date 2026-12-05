import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { buildClaudePlugin, withoutHooks } from "../src/claude-plugin";
import { HOME, loadConfig, writePrivate } from "../src/config";
import { installSkills, parseGithubUrl, pickFiles, removeSkill } from "../src/skill-install";
import {
  loadSkills,
  parseFrontmatter,
  parseSkill,
  readSkillFile,
  setSkillEnabled,
  skillBriefing,
  skillsIndex,
} from "../src/skills";

const config = await loadConfig();

const SKILL_MD = `---
name: design-taste
description: >-
  The anti-slop frontend skill. Builds professional company websites
  at the level of figma.com.
hooks:
  Stop:
    - hooks:
        - type: command
          command: 'node gate.mjs'
---

# Taste

Read references/layout.md first.`;

describe("skills: SKILL.md frontmatter", () => {
  it("reads folded block scalars and ignores nested maps such as hooks", () => {
    const meta = parseFrontmatter(SKILL_MD.split("---")[1]!);
    expect(meta.name).toBe("design-taste");
    expect(meta.description).toBe(
      "The anti-slop frontend skill. Builds professional company websites at the level of figma.com.",
    );
    expect(meta.hooks).toBeUndefined();
    expect(parseSkill(SKILL_MD, "user")).toMatchObject({
      name: "design-taste",
      body: "# Taste\n\nRead references/layout.md first.",
    });
  });
});

describe("skills: GitHub sources", () => {
  it("understands repository, folder, file and shorthand links", () => {
    expect(parseGithubUrl("https://github.com/leonxlnx/taste-skill")).toEqual({
      owner: "leonxlnx",
      repo: "taste-skill",
      path: "",
    });
    expect(parseGithubUrl("github.com/leonxlnx/taste-skill")).toEqual({
      owner: "leonxlnx",
      repo: "taste-skill",
      path: "",
    });
    expect(parseGithubUrl("https://github.com/leonxlnx/taste-skill.git")).toEqual({
      owner: "leonxlnx",
      repo: "taste-skill",
      path: "",
    });
    expect(parseGithubUrl("https://github.com/o/r/tree/main/skills/taste")).toEqual({
      owner: "o",
      repo: "r",
      ref: "main",
      path: "skills/taste",
    });
    expect(parseGithubUrl("https://github.com/o/r/blob/v2/skills/taste/SKILL.md")).toEqual({
      owner: "o",
      repo: "r",
      ref: "v2",
      path: "skills/taste",
    });
    expect(parseGithubUrl("o/r")).toEqual({ owner: "o", repo: "r", path: "" });
    expect(parseGithubUrl("https://gitlab.com/o/r")).toBeNull();
  });

  it("keeps guides and small text files within the budget, skipping binaries and nested skills", () => {
    const tree = [
      { path: "skills/taste/SKILL.md", type: "blob", size: 30_000 },
      { path: "skills/taste/references/layout.md", type: "blob", size: 12_000 },
      { path: "skills/taste/assets/hero.webp", type: "blob", size: 200_000 },
      { path: "skills/taste/assets/fx.js", type: "blob", size: 300_000 },
      { path: "skills/taste/assets/index.json", type: "blob", size: 9_000 },
      { path: "skills/taste/.hidden/x.md", type: "blob", size: 10 },
      { path: "skills/taste/other/SKILL.md", type: "blob", size: 100 },
      { path: "skills/taste/other/notes.md", type: "blob", size: 100 },
    ];
    const { keep, skipped } = pickFiles(tree, "skills/taste");
    expect(keep.map((f) => f.path)).toEqual([
      "skills/taste/SKILL.md",
      "skills/taste/references/layout.md",
      "skills/taste/assets/index.json",
    ]);
    expect(skipped).toBe(2);
  });
});

describe("skills: install, use, switch off, remove", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A tiny GitHub: API answers plus raw file contents. */
  function fakeGithub(files: Record<string, string>) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      const json = (v: unknown) =>
        new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
      if (url === "https://api.github.com/repos/acme/skills") return json({ default_branch: "main" });
      if (url.startsWith("https://api.github.com/repos/acme/skills/commits/")) return json({ sha: "abc123" });
      if (url.startsWith("https://api.github.com/repos/acme/skills/git/trees/abc123")) {
        return json({ tree: Object.entries(files).map(([path, text]) => ({ path, type: "blob", size: text.length })) });
      }
      const raw = /^https:\/\/raw\.githubusercontent\.com\/acme\/skills\/abc123\/(.+)$/.exec(url);
      if (raw && files[decodeURIComponent(raw[1]!)] !== undefined)
        return new Response(files[decodeURIComponent(raw[1]!)]);
      return new Response("not found", { status: 404 });
    });
    return calls;
  }

  it("installs every skill of a repository with its references and source", async () => {
    const calls = fakeGithub({
      "skills/taste/SKILL.md": SKILL_MD,
      "skills/taste/references/layout.md": "# Layout\nOne section per screen.",
      "skills/taste/assets/photo.png": "\u0000PNG",
      "skills/other/SKILL.md": "---\nname: other-skill\ndescription: Another one\n---\nBody",
      "README.md": "repo readme",
    });
    const installed = await installSkills("https://github.com/acme/skills", "user", "proj-skills-gh");
    expect(installed.map((s) => [s.name, s.files])).toEqual([
      ["design-taste", 2],
      ["other-skill", 1],
    ]);
    expect(calls.some((c) => c.endsWith("photo.png"))).toBe(false);
    const source = JSON.parse(await readFile(join(HOME, "skills", "design-taste", ".source.json"), "utf8"));
    expect(source).toMatchObject({
      kind: "github",
      repo: "acme/skills",
      ref: "main",
      commit: "abc123",
      path: "skills/taste",
      files: 2,
      skippedFiles: 1,
    });

    const skill = (await loadSkills("proj-skills-gh")).find((s) => s.name === "design-taste")!;
    expect(skill).toMatchObject({ source: "user", enabled: true, origin: { repo: "acme/skills" } });
    const brief = await skillBriefing(skill);
    expect(brief).toContain("You cannot run its scripts");
    expect(brief).toContain("- references/layout.md (1 KB)");
    expect(await readSkillFile(skill, "references/layout.md")).toContain("One section per screen.");
    await expect(readSkillFile(skill, "../../config.json")).rejects.toThrow(/not a text file/);

    // Switched off for this project: gone from the agent's index, still listed for the panel.
    await setSkillEnabled("proj-skills-gh", "design-taste", false);
    expect(skillsIndex(await loadSkills("proj-skills-gh", { includeDisabled: true }))).not.toContain("design-taste");
    expect(
      (await loadSkills("proj-skills-gh", { includeDisabled: true })).find((s) => s.name === "design-taste")?.enabled,
    ).toBe(false);
    expect((await loadSkills("proj-skills-other")).some((s) => s.name === "design-taste")).toBe(true);

    await removeSkill("user", "proj-skills-gh", "design-taste");
    await removeSkill("user", "proj-skills-gh", "other-skill");
    expect((await loadSkills("proj-skills-gh", { includeDisabled: true })).some((s) => s.name === "design-taste")).toBe(
      false,
    );
  });

  it("explains bad sources", async () => {
    fakeGithub({ "README.md": "no skills here" });
    await expect(installSkills("acme/skills", "user", "p")).rejects.toThrow(/No SKILL.md found/);
    await expect(installSkills("not a url", "user", "p")).rejects.toThrow(/Paste a GitHub repository/);
    await expect(removeSkill("user", "p", "../etc")).rejects.toThrow(/Invalid skill name/);
  });
});

describe("claude code plugin", () => {
  it("packages the built-in skills with both manifests", async () => {
    const out = join(HOME, "plugin-test");
    const built = await buildClaudePlugin(out);
    expect(built.skills).toContain("visual-design");
    expect(built.skills.length).toBeGreaterThan(5);
    expect(built.files).toBeGreaterThan(built.skills.length);

    const market = JSON.parse(await readFile(join(out, ".claude-plugin", "marketplace.json"), "utf8"));
    // Claude Code's schema: a marketplace needs a name, an owner and plugins with a name and a source.
    expect(market).toMatchObject({ name: "9design", owner: { name: "9design" } });
    expect(market.plugins).toEqual([{ name: "9design", source: "./plugins/9design", description: expect.any(String) }]);
    const manifest = JSON.parse(await readFile(join(built.pluginDir, ".claude-plugin", "plugin.json"), "utf8"));
    expect(manifest.name).toBe("9design");

    // Skills keep Claude Code's own layout, reference files included.
    const skill = await readFile(join(built.pluginDir, "skills", "visual-design", "SKILL.md"), "utf8");
    expect(parseSkill(skill, "builtin")?.name).toBe("visual-design");
    expect(
      await readFile(join(built.pluginDir, "skills", "visual-design", "references", "techniques.md"), "utf8"),
    ).not.toBe("");
    // No credentials in the folder: the MCP server is registered separately.
    const readme = await readFile(join(built.pluginDir, "README.md"), "utf8");
    expect(readme).toContain("9design claude-code");
    expect(JSON.stringify([market, manifest, readme])).not.toContain(config.token);

    // A rebuild drops a skill that is no longer there.
    await writePrivate(join(built.pluginDir, "skills", "gone", "SKILL.md"), "---\nname: gone\n---\n");
    await buildClaudePlugin(out);
    expect(existsSync(join(built.pluginDir, "skills", "gone"))).toBe(false);
  });

  it("never carries a skill's hooks into the plugin", () => {
    const stripped = withoutHooks(SKILL_MD);
    expect(stripped).not.toMatch(/hooks|gate\.mjs|type: command/);
    // Everything else survives, frontmatter and body.
    expect(parseSkill(stripped, "builtin")).toMatchObject({
      name: "design-taste",
      description: "The anti-slop frontend skill. Builds professional company websites at the level of figma.com.",
    });
    expect(stripped).toContain("Read references/layout.md first.");
    expect(withoutHooks("no frontmatter")).toBe("no frontmatter");
  });
});
