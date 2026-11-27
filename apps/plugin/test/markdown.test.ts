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
    const blocks = parseMarkdown("The error:\n\n```\nCannot call\n```\n\n| # | Rule |\n|---|---|\n| 1 | **safe-area** |\n| 2 | tiny-text |\nDone.");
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
});
