import { describe, expect, it } from "vitest";
import { applyTextEdits, textOnlyEdits } from "../src/responsive";

const frame = (title: string, extra: Record<string, unknown> = {}) => [
  { id: "1:1", parent: null, name: "Mobile", type: "frame", padding: 24, ...extra },
  { id: "1:2", parent: "1:1", name: title, type: "text", text: title, fontSize: 56 },
  { id: "1:3", parent: "1:1", name: "Book", type: "text", text: "Book a class" },
];

describe("responsive sync of copy edits", () => {
  it("finds text-only edits (Figma's auto-rename included)", () => {
    expect(textOnlyEdits(frame("Slow down."), frame("Breathe in."))).toEqual([
      { from: "Slow down.", to: "Breathe in." },
    ]);
    expect(textOnlyEdits(frame("Same"), frame("Same"))).toEqual([]);
  });

  it("refuses anything beyond copy", () => {
    expect(textOnlyEdits(frame("A"), frame("B", { padding: 32 }))).toBeNull();
    expect(textOnlyEdits(frame("A"), frame("A").slice(0, 2))).toBeNull(); // a layer was deleted
    const moved = frame("A");
    moved[2] = { ...moved[2]!, parent: "1:2" };
    expect(textOnlyEdits(frame("A"), moved)).toBeNull();
  });

  it("rewrites whole text runs in the source, escaping as needed", () => {
    const html = `<h1 class="text-4xl md:text-7xl">Slow down.</h1><p>Slow down. Breathe.</p><a title="Slow down.">Tom &amp; Jerry</a>`;
    expect(applyTextEdits(html, [{ from: "Slow down.", to: "Breathe in." }])).toBe(
      `<h1 class="text-4xl md:text-7xl">Breathe in.</h1><p>Slow down. Breathe.</p><a title="Slow down.">Tom &amp; Jerry</a>`,
    );
    expect(applyTextEdits(html, [{ from: "Tom & Jerry", to: "Tom & <Jerry>" }])).toContain(
      ">Tom &amp; &lt;Jerry&gt;</a>",
    );
    expect(applyTextEdits(html, [{ from: "Breathe.", to: "x" }])).toBeNull(); // only part of a text run
  });
});
