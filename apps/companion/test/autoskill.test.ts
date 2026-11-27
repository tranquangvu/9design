import { describe, expect, it } from "vitest";
import { autoSkillBlock, autoSkillFor, loadSkills } from "../src/skills";

describe("skills applied by the kind of request", () => {
  it("applies landing-page to website pages that sell, in English and Vietnamese", () => {
    for (const r of [
      "Responsive landing page for a yoga studio",
      "A pricing page for a note-taking app with 3 plans",
      "Design the homepage of a coffee roaster",
      "a website for a guesthouse in the Westfjords",
      "Landing page for my iPhone app",
      "Thiết kế trang chủ cho tiệm bánh",
      "làm website giới thiệu studio kiến trúc",
    ])
      expect(autoSkillFor(r), r).toBe("landing-page");
  });

  it("leaves app screens and other work alone", () => {
    for (const r of [
      "Design the home screen of a habit tracker iPhone app",
      "An iPhone flow for a recipe app: home, recipe, filters sheet, profile",
      "An analytics dashboard for an online store",
      "make the hero title bigger",
    ])
      expect(autoSkillFor(r), r).toBeUndefined();
  });

  it("ships the built-in skill with its references and the MIT notice", async () => {
    const skill = (await loadSkills("autoskill-test")).find((s) => s.name === "landing-page")!;
    expect(skill.description).toMatch(/home page, landing page/);
    const block = await autoSkillBlock("autoskill-test", "A landing page for a bakery");
    expect(block).toContain('<skill name="landing-page"');
    expect(block).toContain("One section per screen");
    for (const f of ["references/copy.md", "references/layout.md", "references/sections.md", "NOTICE.md"]) expect(block).toContain(f);
  });
});
