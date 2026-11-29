import { describe, expect, it } from "vitest";
import { classifyFile } from "../src/ui/attachments";

describe("attaching files and folders", () => {
  it("sorts images, text and what must not travel", () => {
    expect(classifyFile("brand/logo.png", 2_000, "image/png")).toEqual({ kind: "image" });
    expect(classifyFile("brand/spec.md", 2_000, "")).toEqual({ kind: "text" });
    expect(classifyFile("app/src/Button.tsx", 2_000, "")).toEqual({ kind: "text" });
    expect(classifyFile("brand/icon.svg", 2_000, "image/svg+xml")).toEqual({ kind: "text" }); // SVG is markup
    expect(classifyFile("app/.env.local", 100, "")).toMatchObject({ kind: "skip", reason: "may hold secrets" });
    expect(classifyFile("app/certs/server.key", 100, "")).toMatchObject({ kind: "skip", reason: "may hold secrets" });
    expect(classifyFile("app/node_modules/react/index.js", 100, "")).toMatchObject({ kind: "skip", quiet: true });
    expect(classifyFile("docs/brief.pdf", 100, "application/pdf")).toMatchObject({
      kind: "skip",
      reason: expect.stringMatching(/PDF/),
    });
    expect(classifyFile("video.mp4", 100, "video/mp4")).toMatchObject({
      kind: "skip",
      reason: "not an image or a text file",
    });
    expect(classifyFile("data/huge.json", 900_000, "")).toMatchObject({
      kind: "skip",
      reason: expect.stringMatching(/larger than/),
    });
  });
});
