import { afterEach, describe, expect, it, vi } from "vitest";
import { commentsPrompt, openThreads, parseFileKey, replyToComment } from "../src/comments";

afterEach(() => vi.unstubAllGlobals());

describe("Figma comments", () => {
  it("reads the file key from any Figma link", () => {
    expect(parseFileKey("https://www.figma.com/design/AbCdEf1234567890xyz/Quill?node-id=1-2")).toBe(
      "AbCdEf1234567890xyz",
    );
    expect(parseFileKey("https://figma.com/file/ABCDEFGHIJ12/x")).toBe("ABCDEFGHIJ12");
    expect(parseFileKey("https://example.com/design/AbCdEf1234567890xyz")).toBeNull();
  });

  it("lists open threads with replies, sends the token only to api.figma.com, and replies in a thread", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if ((init.method ?? "GET") === "POST") return new Response("{}");
      return new Response(
        JSON.stringify({
          comments: [
            {
              id: "1",
              message: "Make the CTA bigger",
              created_at: "2026-11-01T10:00:00Z",
              user: { handle: "Linh" },
              client_meta: { node_id: "12:34" },
            },
            {
              id: "2",
              parent_id: "1",
              message: "+1, and orange",
              created_at: "2026-11-01T11:00:00Z",
              user: { handle: "Minh" },
            },
            { id: "3", message: "Old, done", created_at: "2026-10-01T10:00:00Z", resolved_at: "2026-10-02T10:00:00Z" },
          ],
        }),
      );
    });
    const threads = await openThreads("TOKEN", "FILEKEY12345");
    expect(threads).toEqual([
      {
        id: "1",
        nodeId: "12:34",
        author: "Linh",
        message: "Make the CTA bigger",
        createdAt: "2026-11-01T10:00:00Z",
        replies: [{ author: "Minh", message: "+1, and orange" }],
      },
    ]);
    expect(commentsPrompt(threads)).toContain(
      "[comment 1 on layer 12:34] Linh: Make the CTA bigger\n   ↳ Minh: +1, and orange",
    );
    await replyToComment("TOKEN", "FILEKEY12345", "1", "Made it 48px and orange.");
    expect(calls.every((c) => c.url.startsWith("https://api.figma.com/v1/"))).toBe(true);
    expect((calls[0]!.init.headers as Record<string, string>)["X-Figma-Token"]).toBe("TOKEN");
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ message: "Made it 48px and orange.", comment_id: "1" });
    await expect(replyToComment("TOKEN", "FILEKEY12345", "../x", "hi")).rejects.toThrow(/Invalid comment id/);
  });
});
