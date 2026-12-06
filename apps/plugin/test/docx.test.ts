import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { docxToMarkdown, headingStyles, readDocx, readZipPart } from "../src/ui/docx";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const doc = (body: string) => `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const p = (text: string, props = "") =>
  `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const cell = (text: string) => `<w:tc><w:tcPr/>${p(text)}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.map(cell).join("")}</w:tr>`;

/** A minimal ZIP: one stored and the rest deflated, with a central directory, like Word writes. */
function zip(files: Record<string, string>): Uint8Array {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [i, [name, text]] of Object.entries(files).entries()) {
    const raw = Buffer.from(text);
    const stored = i === 0;
    const data = stored ? raw : deflateRawSync(raw);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(nameBytes.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(stored ? 0 : 8, 10);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(nameBytes.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    central.push(dir, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, dirBytes, end]));
}

describe("reading a Word document", () => {
  it("keeps headings, lists, tables and line breaks as Markdown", () => {
    const xml = doc(
      p("Nova Prospect &amp; Co", '<w:pStyle w:val="Title"/>') +
        p("Goals", '<w:pStyle w:val="Heading2"/>') +
        p("Ship the CRM by Q3.") +
        p("Dashboard", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') +
        p("Pipeline view", '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>') +
        `<w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line</w:t><w:tab/><w:t>two</w:t></w:r></w:p>` +
        `<w:tbl>${row("Color", "Hex")}${row("Primary", "#8391BE")}${row("Danger | red", "#D14751")}</w:tbl>` +
        p("Thanks"),
    );
    expect(docxToMarkdown(xml)).toBe(
      [
        "# Nova Prospect & Co",
        "",
        "## Goals",
        "",
        "Ship the CRM by Q3.",
        "",
        "- Dashboard",
        "  - Pipeline view",
        "",
        "Line one\nLine\ttwo",
        "",
        "| Color | Hex |",
        "| --- | --- |",
        "| Primary | #8391BE |",
        "| Danger \\| red | #D14751 |",
        "",
        "Thanks",
      ].join("\n"),
    );
  });

  it("finds headings by style name when Word localized the style ids", () => {
    const styles = `<w:styles ${W}>
      <w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style>
      <w:style w:type="paragraph" w:styleId="Tiu"><w:name w:val="Title"/></w:style>
      <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    </w:styles>`;
    const levels = headingStyles(styles);
    expect([...levels]).toEqual([
      ["berschrift1", 1],
      ["Tiu", 1],
    ]);
    expect(docxToMarkdown(doc(p("Yêu cầu", '<w:pStyle w:val="berschrift1"/>') + p("Nội dung")), levels)).toBe(
      "# Yêu cầu\n\nNội dung",
    );
  });

  it("flattens a table inside a table cell", () => {
    const inner = `<w:tbl>${row("a", "b")}${row("c", "d")}</w:tbl>`;
    const xml = doc(`<w:tbl>${row("Name", "Notes")}<w:tr>${cell("Grid")}<w:tc>${inner}</w:tc></w:tr></w:tbl>`);
    expect(docxToMarkdown(xml)).toBe("| Name | Notes |\n| --- | --- |\n| Grid | a; b c; d |");
  });

  it("unpacks the document from the ZIP, stored or deflated", async () => {
    const bytes = zip({
      "[Content_Types].xml": "<Types/>",
      "word/document.xml": doc(p("Brief", '<w:pStyle w:val="Heading1"/>') + p("Dark theme, blue accent.")),
    });
    expect(new TextDecoder().decode((await readZipPart(bytes, "[Content_Types].xml"))!)).toBe("<Types/>");
    expect(await readZipPart(bytes, "word/missing.xml")).toBeNull();

    const file = new File([bytes as Uint8Array<ArrayBuffer>], "Brief.docx");
    expect(await readDocx(file)).toBe("# Brief\n\nDark theme, blue accent.");
    await expect(readDocx(new File(["not a zip"], "x.docx"))).rejects.toThrow(/not a Word document/);
  });
});
