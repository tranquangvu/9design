import { describe, expect, it } from "vitest";
import { timeAgo } from "../src/ui/Sessions";

describe("chat list", () => {
  it("says how long ago a chat was used", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    const at = (min: number) => new Date(now - min * 60_000).toISOString();
    expect(timeAgo(at(0), now)).toBe("just now");
    expect(timeAgo(at(3), now)).toBe("3 min ago");
    expect(timeAgo(at(150), now)).toBe("3 h ago");
    expect(timeAgo(at(60 * 30), now)).toBe("yesterday");
    expect(timeAgo(at(60 * 24 * 4), now)).toBe("4 days ago");
    expect(timeAgo(at(60 * 24 * 9), now)).toBe("over a week ago");
    expect(timeAgo(at(60 * 24 * 21), now)).toBe("3 weeks ago");
    expect(timeAgo(at(60 * 24 * 400), now)).toBe("over a year ago");
  });
});
