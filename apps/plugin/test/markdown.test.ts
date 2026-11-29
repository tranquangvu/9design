import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "../src/ui/markdown";

describe("chat markdown", () => {
  it("parses bold and inline code, leaving the rest as text", () => {
    expect(parseInline("a **ship** verdict, `check_design` failed")).toEqual([
      { t: "text", v: "a " },
      { t: "bold", v: "ship" },
      { t: "text", v: " verdict, " },
      { t: "code", v: "check_design" },
      { t: "text", v: " failed" },
    ]);
    expect(parseInline("2 * 3 and a lone ` tick")).toEqual([{ t: "text", v: "2 * 3 and a lone ` tick" }]);
  });

  it("parses fenced code and tables", () => {
    const blocks = parseMarkdown(
      "The error:\n\n```\nCannot call\n```\n\n| # | Rule |\n|---|---|\n| 1 | **safe-area** |\n| 2 | tiny-text |\nDone.",
    );
    expect(blocks.map((b) => b.k)).toEqual(["para", "code", "table", "para"]);
    expect(blocks[1]).toEqual({ k: "code", v: "Cannot call" });
    const table = blocks[2] as Extract<(typeof blocks)[number], { k: "table" }>;
    expect(table.head.map((c) => c[0]!.v)).toEqual(["#", "Rule"]);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0]![1]).toEqual([{ t: "bold", v: "safe-area" }]);
  });

  it("keeps pipes that are not a table", () => {
    expect(parseMarkdown("| just a line |")).toEqual([{ k: "para", inline: [{ t: "text", v: "| just a line |" }] }]);
  });

  it("parses italic, strikethrough and links, but not stray markers", () => {
    expect(parseInline("*Pay when it matters.* and _now_, ~~old~~ [docs](https://x.dev)")).toEqual([
      { t: "italic", v: "Pay when it matters." },
      { t: "text", v: " and " },
      { t: "italic", v: "now" },
      { t: "text", v: ", " },
      { t: "strike", v: "old" },
      { t: "text", v: " " },
      { t: "link", v: "docs", href: "https://x.dev" },
    ]);
    expect(parseInline("snake_case_name and 2*3*4")).toEqual([{ t: "text", v: "snake_case_name and 2*3*4" }]);
    expect(parseInline("`a *b*` **c**")).toEqual([
      { t: "code", v: "a *b*" },
      { t: "text", v: " " },
      { t: "bold", v: "c" },
    ]);
  });

  it("parses headings, rules, quotes and paragraphs split by blank lines", () => {
    const blocks = parseMarkdown("### What's in it\nFirst line\nsame paragraph\n\nSecond\n\n---\n> quoted\n> more");
    expect(blocks).toEqual([
      { k: "heading", level: 3, inline: [{ t: "text", v: "What's in it" }] },
      { k: "para", inline: [{ t: "text", v: "First line\nsame paragraph" }] },
      { k: "para", inline: [{ t: "text", v: "Second" }] },
      { k: "rule" },
      { k: "quote", inline: [{ t: "text", v: "quoted\nmore" }] },
    ]);
  });

  it("parses nested and numbered lists", () => {
    const blocks = parseMarkdown(
      "Plans:\n- **Free**\n- Paid:\n  - Pro\n  - Studio\n    with teams\n- Footer\n\n1. Swap names\n2. Run sync\nAfter.",
    );
    expect(blocks.map((b) => b.k)).toEqual(["para", "list", "list"]);
    const ul = blocks[1] as Extract<(typeof blocks)[number], { k: "list" }>;
    expect(ul.ordered).toBe(false);
    expect(ul.items.map((i) => i.inline.map((x) => x.v).join(""))).toEqual(["Free", "Paid:", "Footer"]);
    expect(ul.items[1]!.children[0]!.items.map((i) => i.inline[0]!.v)).toEqual(["Pro", "Studio\nwith teams"]);
    const ol = blocks[2] as Extract<(typeof blocks)[number], { k: "list" }>;
    expect(ol).toMatchObject({ ordered: true, start: 1 });
    // A line right under an item continues it.
    expect(ol.items.map((i) => i.inline[0]!.v)).toEqual(["Swap names", "Run sync\nAfter."]);
  });

  it("starts numbered lists where the model did and keeps a code fence's language", () => {
    expect(parseMarkdown("3. third\n4. fourth")[0]).toMatchObject({ k: "list", ordered: true, start: 3 });
    expect(parseMarkdown("```tsx\n<Button />\n```")[0]).toEqual({ k: "code", v: "<Button />", lang: "tsx" });
    expect(parseMarkdown("* * *")[0]).toEqual({ k: "rule" });
  });
});
