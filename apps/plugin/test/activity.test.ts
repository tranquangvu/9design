import { describe, expect, it } from "vitest";
import { activityLabel, foldRepeats, isHiddenTool } from "../src/ui/activity";

describe("activity lines", () => {
  it("says what the agent does in plain words", () => {
    expect(activityLabel("render", { nodes: [{ name: "Hero" }, {}, {}] })).toBe('Drawing "Hero" (3 layers)');
    expect(activityLabel("update", { changes: [{}, {}], delete: [{}] })).toBe("Editing 2 layers, removing 1");
    expect(activityLabel("screenshot")).toBe("Looking at the result");
    expect(activityLabel("load_skill", { name: "landing-page" })).toBe("Using the landing-page skill");
    expect(activityLabel("render")).toBe("Drawing"); // replayed from history: no input
    expect(activityLabel("brand_new_tool")).toBe("brand new tool");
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
