import { describe, expect, it } from "vitest";
import {
  applySubmission,
  fixPrompt,
  newReview,
  reviewPrompt,
  structuralWeakness,
  type SubmitReviewInput,
} from "../src/review";

const target = { id: "1:2", name: "Home", width: 393, height: 852 };
const scores = { hierarchy: 3, layout: 3, spacing: 3, typography: 3, color: 3, imagery: 3, consistency: 3, content: 3 };
const submission = (over: Partial<SubmitReviewInput>): SubmitReviewInput => ({
  scores,
  specificity: "",
  issues: [],
  keep: "",
  summary: "",
  disposition: "fix",
  ...over,
});
const issue = (problem: string) => ({ severity: "P2" as const, problem, fix: "fix it" });

describe("review numbering", () => {
  it("numbers issues from 1 in the verdict pass, matching the verdicts", () => {
    const review = newReview([target], 3);
    applySubmission(review, submission({ issues: [issue("first"), issue("second")] }));
    review.round = 2;

    const prompt = reviewPrompt(review, [target], "a home screen", "rubric");
    expect(prompt).toMatch(/^1\. \[P2\] first/m);
    expect(prompt).toMatch(/^2\. \[P2\] second/m);
    expect(prompt).not.toMatch(/^0\. /m);
    expect(fixPrompt(review)).toMatch(/^1\. \[P2\] first/m);

    // Verdict 1 must land on the issue the prompt called 1.
    applySubmission(review, submission({ verdicts: [{ issue: 1, status: "resolved" }] }));
    expect(review.issues.find((i) => i.problem === "first")?.status).toBe("resolved");
    expect(review.issues.find((i) => i.problem === "second")?.status).toBe("open");
  });
});

describe("review prompt", () => {
  it("does not let the reviewer file designs left out of its run as missing", () => {
    const review = newReview([target], 3);
    const prompt = reviewPrompt(review, [target], "Ember: Discover, It's a Match, Chat", "rubric", {
      elsewhere: ["Discover", "It's a Match"],
    });
    expect(prompt).toContain('exist on the canvas but are not part of this review: "Discover", "It\'s a Match"');
    expect(prompt).toMatch(/Do not report them as missing/);
    expect(reviewPrompt(review, [target], "a home screen", "rubric", { elsewhere: [] })).not.toMatch(
      /not part of this review/,
    );
  });

  it("tells the reviewer when photos are placeholders", () => {
    const review = newReview([target], 3);
    expect(reviewPrompt(review, [target], "a landing page", "rubric", { placeholderPhotos: true })).toMatch(
      /random placeholders/,
    );
    expect(reviewPrompt(review, [target], "a landing page", "rubric")).not.toMatch(/placeholders/);
  });

  it("reviews every width of a responsive design, and asks for one issue per problem", () => {
    const desktop = { id: "1:2", name: "Pricing", width: 1280, height: 900 };
    const versions = [
      desktop,
      { id: "1:9", name: "Pricing · 768", width: 768, height: 1100, viewportOf: "Pricing" },
      { id: "1:10", name: "Pricing · 390", width: 390, height: 1400, viewportOf: "Pricing" },
    ];
    const prompt = reviewPrompt(newReview(versions, 3), versions, "a pricing page", "rubric");

    expect(prompt).toContain('the 390px version of "Pricing"');
    expect(prompt).toMatch(/other widths \(768px, 390px\)/);
    expect(prompt).toMatch(/File each problem once, naming the widths/);
    // A single design says nothing about widths.
    expect(reviewPrompt(newReview([desktop], 3), [desktop], "a pricing page", "rubric")).not.toMatch(/other widths/);
  });

  it("checks the design against the plan it was built from", () => {
    const review = newReview([target], 3);
    const prompt = reviewPrompt(review, [target], "a home screen", "rubric", {
      plan: {
        goal: "Home for Quill",
        sections: [{ name: "Recent notes", purpose: "Pick up where you left off" }],
        checks: ["The search field is the first thing on screen"],
      },
    });
    expect(prompt).toContain("1. Recent notes: Pick up where you left off");
    expect(prompt).toContain("- The search field is the first thing on screen");
    expect(prompt).toMatch(/each planned section that is missing and each check the design fails/);
    expect(reviewPrompt(review, [target], "a home screen", "rubric")).not.toContain("<plan>");
  });
});

describe("references after a weak review", () => {
  const reviewed = (over: Partial<SubmitReviewInput>) => {
    const review = newReview([target], 3);
    applySubmission(review, submission(over));
    return review;
  };

  it("leaves a design that holds up to the designer's own fixes", () => {
    // Details (spacing, a P2 on layout) are fixed from the issue; nothing to look up.
    const review = reviewed({
      issues: [
        issue("tight spacing"),
        { severity: "P2", criterion: "layout", problem: "cards uneven", fix: "equal heights" },
      ],
    });
    expect(structuralWeakness(review)).toBeNull();
    expect(fixPrompt(review, { references: true })).not.toMatch(/design-references/);
  });

  it("sends the designer to references when the structure is weak, naming the issues", () => {
    const review = reviewed({
      issues: [
        issue("tight spacing"),
        { severity: "P1", criterion: "hierarchy", problem: "no focal point in the hero", fix: "make one thing lead" },
      ],
    });
    expect(structuralWeakness(review)).toEqual([2]);
    const prompt = fixPrompt(review, { references: true });
    expect(prompt).toMatch(/blocks behind issue 2, load the design-references skill/);
    expect(prompt).toMatch(/your version improved, the reference's structure, or the two combined/);
  });

  it("also does so for a low layout or hierarchy score, a low total, and a rebuild", () => {
    expect(structuralWeakness(reviewed({ scores: { ...scores, layout: 2 } }))).toEqual([]);
    expect(structuralWeakness(reviewed({ scores: { ...scores, spacing: 1 } }))).toBeNull();
    expect(
      structuralWeakness(
        reviewed({
          scores: {
            hierarchy: 3,
            layout: 3,
            spacing: 2,
            typography: 2,
            color: 2,
            imagery: 2,
            consistency: 2,
            content: 2,
          },
        }),
      ),
    ).toEqual([]);
    const rebuild = reviewed({ disposition: "rebuild" });
    expect(structuralWeakness(rebuild)).toEqual([]);
    expect(fixPrompt(rebuild, { references: true })).toMatch(
      /For the weakest blocks, load the design-references skill/,
    );
  });

  it("never mentions references when the skill is off", () => {
    const review = reviewed({ disposition: "rebuild" });
    expect(fixPrompt(review)).not.toMatch(/design-references|browse_reference/);
    expect(fixPrompt(review, { references: false })).not.toMatch(/design-references|browse_reference/);
  });
});
