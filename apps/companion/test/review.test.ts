import { describe, expect, it } from "vitest";
import { applySubmission, fixPrompt, newReview, reviewPrompt, type SubmitReviewInput } from "../src/review";

const target = { id: "1:2", name: "Home", width: 393, height: 852 };
const scores = { hierarchy: 3, layout: 3, spacing: 3, typography: 3, color: 3, imagery: 3, consistency: 3, content: 3 };
const submission = (over: Partial<SubmitReviewInput>): SubmitReviewInput => ({ scores, specificity: "", issues: [], keep: "", summary: "", disposition: "fix", ...over });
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
  it("tells the reviewer when photos are placeholders", () => {
    const review = newReview([target], 3);
    expect(reviewPrompt(review, [target], "a landing page", "rubric", { placeholderPhotos: true })).toMatch(/random placeholders/);
    expect(reviewPrompt(review, [target], "a landing page", "rubric")).not.toMatch(/placeholders/);
  });
});
