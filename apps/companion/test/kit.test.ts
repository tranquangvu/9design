import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_DESIGN_SYSTEM } from "@9design/shared";
import { describe, expect, it } from "vitest";
import { loadDesignSystem, saveDesignSystem } from "../src/design/system";
import { buildKit, importKit, kitHash, parseKit } from "../src/kit";
import { addMemory, readMemory } from "../src/memory";
import { readOptional } from "../src/config";
import { projectDir } from "../src/sessions";
import { loadSkills } from "../src/skills";

describe("team kit", () => {
  it("packs a project's design system, brief, memory and skills, and fills another project from it", async () => {
    const a = "kit-source";
    await mkdir(join(projectDir(a), "skills", "brand-voice"), { recursive: true });
    await saveDesignSystem(a, { system: { ...DEFAULT_DESIGN_SYSTEM, style: "maia", accent: "rose" } });
    await writeFile(join(projectDir(a), "PROJECT.md"), "# Quill\nNotes for writers.\n");
    await addMemory("project", a, "Cards use p-6");
    await writeFile(
      join(projectDir(a), "skills", "brand-voice", "SKILL.md"),
      "---\nname: brand-voice\ndescription: How Quill sounds.\n---\nWarm, short sentences.\n",
    );

    const { kit } = await buildKit(a);
    expect(kit.designSystem?.system.style).toBe("maia");
    expect(kit.brief).toContain("Notes for writers.");
    expect(kit.memory).toEqual([expect.stringMatching(/^Cards use p-6/)]);
    expect(kit.skills?.map((s) => s.name)).toEqual(["brand-voice"]);
    const text = JSON.stringify(kit);
    expect(parseKit(text)).toEqual(kit);
    expect(kitHash({ ...kit, updatedAt: "later" })).toBe(kitHash(kit));

    const b = "kit-teammate";
    await addMemory("project", b, "Already here");
    const imported = await importKit(b, parseKit(text)!, true);
    expect(imported).toEqual(expect.arrayContaining(["design system", "brief", "skill brand-voice"]));
    expect((await loadDesignSystem(b))?.system.accent).toBe("rose");
    expect(await readOptional(join(projectDir(b), "PROJECT.md"))).toContain("Quill");
    expect((await readMemory("project", b)).length).toBe(2);
    expect((await loadSkills(b)).some((s) => s.name === "brand-voice" && s.source === "project")).toBe(true);

    // Filling gaps never overwrites what the teammate already has.
    await writeFile(join(projectDir(b), "PROJECT.md"), "# Local brief\n");
    await importKit(b, parseKit(text)!, true);
    expect(await readOptional(join(projectDir(b), "PROJECT.md"))).toContain("Local brief");
  });
});
