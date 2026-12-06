import { describe, expect, it } from "vitest";
import { acceptAttachments, attachmentsNote } from "../src/server/inputs";

const image = (name?: unknown) => ({ mediaType: "image/png", data: "iVBORw0KGgo=", width: 1440, height: 1246, name });

describe("attached images", () => {
  it("keeps up to eight, the pages of a PDF included, and tells the model what each one is", () => {
    const pages = Array.from({ length: 10 }, (_, i) => image(`Brand Styleguide.pdf (part ${i + 1} of 10)`));
    const accepted = acceptAttachments(pages);
    expect(accepted).toHaveLength(8);
    expect(accepted[0]).toMatchObject({ kind: "image", text: "Attachment: Brand Styleguide.pdf (part 1 of 10)" });

    const note = attachmentsNote(accepted);
    expect(note).toContain("1: Brand Styleguide.pdf (part 1 of 10), 1440×1246");
    expect(note).toContain("read every page");
  });

  it("cleans file names: one line, no markup, short", () => {
    const [named, unnamed] = acceptAttachments([image("<b>guide</b>\npage\u0000.png" + "x".repeat(300)), image(42)]);
    expect(named!.text).toMatch(/^Attachment: b guide \/b page \.pngx+$/);
    expect(named!.text!.length).toBeLessThanOrEqual(12 + 120);
    expect(unnamed).not.toHaveProperty("text");
    expect(attachmentsNote([unnamed!])).toContain("1: 1440×1246");
  });
});
