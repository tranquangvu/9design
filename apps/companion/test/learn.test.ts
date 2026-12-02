import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN_SYSTEM, type DesignSurvey } from "@9design/shared";
import { learnDesignSystem, learnedStylePrompt } from "../src/design/learn";

const c = <T>(key: T, count: number) => ({ key, count });

/** A light SaaS app: Manrope body, Fraunces headings, indigo buttons, gray cards, 8px radius, roomy. */
const SURVEY: DesignSurvey = {
  texts: 240,
  frames: 6,
  fonts: [c("Manrope", 5200), c("Fraunces", 900)],
  headingFonts: [c("Fraunces", 880), c("Manrope", 40)],
  textColors: [c("#111827", 4100), c("#6b7280", 1500), c("#4f46e5", 300), c("#dc2626", 60)],
  fills: [c("#ffffff", 90), c("#4f46e5", 40), c("#f3f4f6", 35), c("#dc2626", 4)],
  backgrounds: [c("#f9fafb", 6)],
  strokes: [c("#e5e7eb", 70), c("#4f46e5", 6)],
  radii: [c(8, 80), c(999, 10)],
  surfaces: [c("#ffffff", 50), c("#f3f4f6", 20)],
  fontSizes: [c(14, 3000), c(16, 1500), c(12, 600), c(32, 500), c(20, 300), c(15, 1)],
  fontWeights: [c("Regular", 3500), c("Medium", 1200), c("SemiBold", 800)],
  gaps: [c(16, 40), c(8, 30), c(24, 12)],
  paddings: [c(24, 50), c(16, 30)],
  shadows: [c("1/3/10", 25)],
};

describe("learnDesignSystem", () => {
  it("builds a design system that matches the existing designs", () => {
    const learned = learnDesignSystem(SURVEY)!;
    expect(learned.system).toMatchObject({
      font: "Manrope",
      headingFont: "Fraunces",
      brandColor: "#4F46E5",
      accent: null,
      mode: "light",
      radius: 0.5,
      overrides: {
        light: {
          background: "#F9FAFB",
          foreground: "#111827",
          "muted-foreground": "#6B7280",
          card: "#FFFFFF",
          muted: "#F3F4F6",
          border: "#E5E7EB",
          input: "#E5E7EB",
          destructive: "#DC2626",
        },
      },
    });
    expect(learned.style.summary).toMatchObject({
      typeScale: "12px, 14px, 16px, 20px, 32px",
      gaps: "8px, 16px, 24px",
      paddings: "16px, 24px",
      shadows: expect.stringContaining("blur 3px"),
    });
    expect(learned.style.missingFonts).toEqual([]);
  });

  it("reads a dark, sharp, compact product", () => {
    const learned = learnDesignSystem({
      ...SURVEY,
      fonts: [c("Proprietary Sans", 4000), c("IBM Plex Mono", 900)],
      headingFonts: [],
      backgrounds: [c("#0b0b0f", 4)],
      textColors: [c("#f4f4f5", 3000), c("#a1a1aa", 900)],
      radii: [c(0, 60)],
      paddings: [c(8, 40), c(12, 20)],
      shadows: [],
    })!;
    expect(learned.system).toMatchObject({ font: "IBM Plex Mono", mode: "dark", radius: 0, style: "lyra" });
    expect(learned.system.overrides?.dark).toMatchObject({ background: "#0B0B0F", foreground: "#F4F4F5" });
    expect(learned.style.missingFonts).toEqual(["Proprietary Sans"]);
    expect(learned.style.summary.shadows).toBe("none (flat)");
  });

  it("picks the compact preset for tight padding", () => {
    expect(learnDesignSystem({ ...SURVEY, paddings: [c(8, 50), c(12, 30)] })!.system.style).toBe("nova");
  });

  it("learns nothing from a nearly empty file", () => {
    expect(learnDesignSystem({ ...SURVEY, texts: 3 })).toBeNull();
  });

  it("tells the model what to keep and to match the rest of the screens", () => {
    const learned = learnDesignSystem(SURVEY)!;
    const prompt = learnedStylePrompt(learned, { frames: 6 });
    expect(prompt).toContain("no design system or style guide yet, but 6 screens");
    expect(prompt).toContain("- Fonts: Manrope; headings: Fraunces");
    expect(prompt).toContain("- Type scale: 12px, 14px, 16px, 20px, 32px");
    expect(prompt).toContain("- Brand / accent color: #4F46E5");
    expect(prompt).toMatch(/match everything else they show/);
    expect(DEFAULT_DESIGN_SYSTEM.font).not.toBe(learned.system.font);
  });
});
