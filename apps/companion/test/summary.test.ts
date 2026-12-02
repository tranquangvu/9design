import { describe, expect, it } from "vitest";
import type { Flow, Review } from "@9design/shared";
import { jobSummary } from "../src/server/summary";

const flow = (over: Partial<Flow> = {}): Flow =>
  ({
    id: "f1",
    name: "Folio notes",
    platform: "mobile",
    width: 393,
    section: "Folio notes · flow",
    figmaPage: "Folio notes",
    summary: "",
    status: "done",
    diagramId: "9:1",
    linked: 2,
    pages: [
      { id: "sign-in", name: "Sign in", purpose: "", content: [], links: ["home"], status: "done", frameId: "9:2" },
      { id: "home", name: "Home", purpose: "", content: [], links: [], status: "done", frameId: "9:3" },
    ],
    ...over,
  }) as Flow;

const review = (over: Partial<Review> = {}): Review => ({
  id: "r1",
  nodeIds: ["9:3"],
  names: ["Home"],
  status: "done",
  round: 2,
  maxRounds: 2,
  issues: [
    { n: 1, severity: "P2", problem: "Avatar initials fail contrast.", fix: "", status: "resolved", round: 1 },
    { n: 2, severity: "P2", problem: "Inactive filter labels are 4.39:1.", fix: "", status: "open", round: 2 },
    { n: 3, severity: "P2", problem: "Tabs are 30px tall, under 44px.", fix: "", status: "unresolved", round: 1 },
  ],
  history: [
    { round: 1, score: 24, maxScore: 28, open: 2 },
    { round: 2, score: 22, maxScore: 28, open: 2 },
  ],
  ...over,
});

describe("jobSummary", () => {
  it("recaps a built flow and its review, with what is left", () => {
    const s = jobSummary({
      end: "done",
      // The flow's own frames (screens, diagram) are reported by the flow line, not as frames.
      frames: [
        { id: "9:1", name: "user flow" },
        { id: "9:2", name: "Sign in" },
        { id: "9:3", name: "Home" },
      ],
      flow: flow(),
      review: review(),
    })!;
    expect(s.title).toBe("Done");
    expect(s.points).toEqual([
      'Built 2/2 screens of "Folio notes" on the "Folio notes" page, linked as a clickable prototype (2 links).',
      "Reviewed: 24 → 22/28, 1 issue fixed, 2 still open.",
    ]);
    expect(s.next).toEqual([
      "Press Present in Figma to click through the prototype.",
      "P2: Inactive filter labels are 4.39:1.",
      "P2: Tabs are 30px tall, under 44px.",
    ]);
  });

  it("names the frames of a job without a flow, and says it stopped", () => {
    const s = jobSummary({
      end: "stopped",
      frames: ["Hero", "Pricing", "FAQ", "Footer", "Header", "Nav"].map((name, i) => ({ id: `1:${i}`, name })),
    })!;
    expect(s).toMatchObject({ status: "stopped", title: "Stopped" });
    expect(s.points).toEqual(['Worked on "Hero", "Pricing", "FAQ", "Footer" and 2 more.']);
    expect(s.next).toEqual([]);
  });

  it("points at Continue when screens are left", () => {
    const s = jobSummary({
      end: "stopped",
      frames: [],
      flow: flow({
        status: "paused",
        linked: undefined,
        pages: [
          { id: "a", name: "A", purpose: "", content: [], links: [], status: "done", frameId: "9:2" },
          { id: "b", name: "B", purpose: "", content: [], links: [], status: "failed" },
          { id: "c", name: "C", purpose: "", content: [], links: [], status: "pending" },
        ],
      }),
    })!;
    expect(s.points).toEqual(['Built 1/3 screens of "Folio notes" on the "Folio notes" page.', 'Could not build "B".']);
    expect(s.next).toEqual(["Press Continue on the flow card to build the 2 screens left."]);
  });

  it("says what was edited in place", () => {
    expect(jobSummary({ end: "done", frames: [], edits: 3, edited: ["Home"] })!.points).toEqual([
      'Edited "Home" in place.',
    ]);
    expect(jobSummary({ end: "done", frames: [], edits: 1 })!.points).toEqual(["Made 1 edit on the canvas."]);
  });

  it("has nothing to say for a job that drew nothing", () => {
    expect(jobSummary({ end: "done", frames: [] })).toBeNull();
  });
});
