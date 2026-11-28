import { describe, expect, it } from "vitest";
import { activityDetail, activityLabel, foldRepeats, isHiddenTool, summarizeRun } from "../src/ui/activity";

describe("activity lines", () => {
  it("says what the agent does in plain words", () => {
    expect(activityLabel("render", { nodes: [{ name: "Hero" }, {}, {}] })).toBe('Drawing "Hero"');
    expect(activityLabel("update", { changes: [{}, {}], delete: [{}] })).toBe("Editing 2 layers, removing 1");
    expect(activityLabel("screenshot")).toBe("Looking at the result");
    expect(activityLabel("load_skill", { name: "landing-page" })).toBe("Using the landing-page skill");
    expect(activityLabel("submit_review")).toBe("Submit review");
    expect(activityLabel("render")).toBe("Drawing"); // replayed from history: no input
    expect(activityLabel("brand_new_tool")).toBe("brand new tool");
  });

  it("adds what a step worked on", () => {
    expect(activityDetail("render", { nodes: [{ name: "Hero" }, { type: "text" }, {}], page: "Screens" })).toBe("3 layers · 1 text · on Screens");
    expect(activityDetail("update", { changes: [{ id: "1", set: { fills: [], padding: 4 } }, { id: "2", set: { text: "a", fills: [] } }] })).toBe("fills, padding, text");
    expect(activityDetail("screenshot", {})).toBe("latest design");
    expect(activityDetail("screenshot", { nodeId: "1:2" })).toBe("");
    expect(activityDetail("render")).toBe(""); // replayed from history
  });

  it("sums up a finished run in one line", () => {
    expect(summarizeRun(["get_selection", "render", "screenshot", "check_design", "screenshot", "render", "get_texts"])).toBe(
      "Drew 2 designs, checked the design, looked at the result 2×, read the file",
    );
    expect(summarizeRun(["update"])).toBe("Made an edit");
    expect(summarizeRun(["brand_new_tool"])).toBe("Brand new tool");
  });

  it("hides bookkeeping tools", () => {
    for (const t of ["inspect_node", "nodes_exist", "kit_read", "selftest_cleanup"]) expect(isHiddenTool(t)).toBe(true);
    expect(isHiddenTool("render")).toBe(false);
  });

  it("folds repeats but never a running step", () => {
    const l = (label: string, state: "running" | "ok" | "error" = "ok") => ({ label, name: "x", state });
    expect(foldRepeats([l("A"), l("A"), l("B"), l("A"), l("A", "error"), l("A", "running"), l("A", "running")]).map((x) => `${x.label}:${x.state}×${x.count}`)).toEqual([
      "A:ok×2",
      "B:ok×1",
      "A:ok×1",
      "A:error×1",
      "A:running×1",
      "A:running×1",
    ]);
  });
});
