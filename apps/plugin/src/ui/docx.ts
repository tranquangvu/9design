/**
 * Word documents (.docx) the user attaches (a brief, requirements, meeting notes) are read here, in the
 * plugin UI, as text: headings, paragraphs, lists and tables become Markdown, so every model reads them
 * the same way. A .docx is a ZIP of XML parts; the browser's own DecompressionStream inflates it, so no
 * library is bundled. Images inside the document are not sent (export it as PDF to keep them).
 */

/** A .docx larger than this is not read (the plugin UI holds it in memory). */
export const MAX_DOCX_BYTES = 20 * 1024 * 1024;
/** Characters of a document's text kept; the rest is cut. */
const MAX_DOCX_TEXT = 200_000;
/** An inflated XML part larger than this is refused (a ZIP bomb, not a document). */
const MAX_PART_BYTES = 64 * 1024 * 1024;

// ---------- ZIP ----------

/**
 * The parts of a ZIP archive, inflated on demand. Sizes and offsets come from the central directory,
 * since local headers may leave them out (data descriptors). ZIP64 and encryption are not supported.
 */
export async function readZipPart(bytes: Uint8Array, name: string): Promise<Uint8Array | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // End of central directory: 22 bytes plus a comment of up to 64 KB, at the very end.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a Word document (no ZIP directory)");

  const entries = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < entries && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("damaged ZIP directory");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const entryName = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (entryName !== name) continue;

    if (flags & 1) throw new Error("the document is password-protected");
    if (size > MAX_PART_BYTES || local + 30 > bytes.length) throw new Error("the document is too large or damaged");
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error("damaged ZIP entry");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + compressed);
    if (method === 0) return data;
    if (method === 8) return inflate(data);
    throw new Error(`unsupported compression (${method})`);
  }
  return null;
}

/** Inflate a part, stopping at MAX_PART_BYTES whatever the directory claims (it can lie). */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PART_BYTES) {
      void reader.cancel();
      throw new Error("the document is too large once unpacked");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

// ---------- WordprocessingML → Markdown ----------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decodeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });

const attr = (attrs: string, name: string) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
  return m ? decodeXml(m[1]!) : undefined;
};

/**
 * Heading levels by style id, from styles.xml. Style ids are localized ("berschrift1" in German Word),
 * but a heading style's name is always "heading N" (or "Title"), and some styles set an outline level.
 */
export function headingStyles(stylesXml: string): Map<string, number> {
  const levels = new Map<string, number>();
  for (const m of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1]!, "w:styleId");
    if (!id) continue;
    const name = attr(/<w:name\b([^>]*)\/?>/.exec(m[2]!)?.[1] ?? "", "w:val")?.toLowerCase() ?? "";
    const outline = attr(/<w:outlineLvl\b([^>]*)\/?>/.exec(m[2]!)?.[1] ?? "", "w:val");
    const heading = /^heading (\d)$/.exec(name);
    if (name === "title") levels.set(id, 1);
    else if (heading) levels.set(id, Math.min(6, Number(heading[1])));
    else if (outline !== undefined && Number(outline) < 9) levels.set(id, Math.min(6, Number(outline) + 1));
  }
  return levels;
}

/** The fallback when styles.xml is missing: English style ids ("Heading2", "Title"). */
const builtInHeading = (style: string) => {
  if (/^title$/i.test(style)) return 1;
  const m = /^heading\s?(\d)$/i.exec(style);
  return m ? Math.min(6, Number(m[1])) : 0;
};

interface Paragraph {
  text: string;
  style: string;
  /** List level (0-based), or -1 when the paragraph is not a list item. */
  list: number;
}

interface Table {
  rows: string[][];
  row: string[] | null;
  cell: string[] | null;
}

const cellText = (s: string) =>
  s
    .replace(/\s*\n\s*/g, " ")
    .replace(/\|/g, "\\|")
    .trim();

/** Markdown of a document.xml: headings, paragraphs, lists (as bullets) and tables. */
export function docxToMarkdown(documentXml: string, headings = new Map<string, number>()): string {
  const out: string[] = [];
  const tables: Table[] = [];
  let para: Paragraph | null = null;
  let inText = false;

  /** Where a finished paragraph or table goes: the innermost open cell, or the document. */
  const emit = (line: string, blank = true, block = blank) => {
    const table = tables[tables.length - 1];
    if (table?.cell) return void table.cell.push(line);
    // A block after a list item or a table starts on its own, not as part of them.
    if (block && line && out.length && out[out.length - 1] !== "") out.push("");
    out.push(line, ...(blank ? [""] : []));
  };

  const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(documentXml)?.[1] ?? documentXml;
  for (const m of body.matchAll(/<(\/?)([\w:]+)\b([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, close, tag, attrs = "", selfClose, text] = m;
    if (text !== undefined) {
      if (inText && para) para.text += decodeXml(text);
      continue;
    }

    switch (tag) {
      case "w:p":
        if (selfClose) emit("");
        else if (!close) para = { text: "", style: "", list: -1 };
        else if (para) {
          const content = para.text.replace(/[ \t]+$/gm, "");
          const level = headings.get(para.style) ?? builtInHeading(para.style);
          if (!content.trim()) {
            if (tables[tables.length - 1]?.cell == null) emit("", false);
          } else if (level && !tables.length) emit(`${"#".repeat(level)} ${content.trim()}`);
          else if (para.list >= 0) emit(`${"  ".repeat(para.list)}- ${content.trim()}`, false);
          else emit(content.trim());
          para = null;
        }
        break;
      case "w:pStyle":
        if (para) para.style = attr(attrs, "w:val") ?? "";
        break;
      case "w:numPr":
        if (para && !close && para.list < 0) para.list = 0;
        break;
      case "w:ilvl":
        if (para) para.list = Math.min(8, Number(attr(attrs, "w:val") ?? 0) || 0);
        break;
      case "w:t":
        inText = !close && !selfClose;
        break;
      case "w:tab":
      case "w:ptab":
        if (para && !close) para.text += "\t";
        break;
      case "w:br":
      case "w:cr":
        if (para && !close) para.text += "\n";
        break;
      case "w:noBreakHyphen":
        if (para) para.text += "-";
        break;
      case "w:sym": {
        const char = attr(attrs, "w:char");
        if (para && char) para.text += String.fromCodePoint(parseInt(char, 16) & 0xffff || 0x20);
        break;
      }
      case "w:tbl":
        if (!close) tables.push({ rows: [], row: null, cell: null });
        else {
          const table = tables.pop();
          if (table)
            for (const [i, line] of tableMarkdown(table.rows, tables.length > 0).entries())
              emit(line, false, i === 0 && !tables.length);
          if (table && !tables.length) out.push("");
        }
        break;
      case "w:tr": {
        const table = tables[tables.length - 1];
        if (!table) break;
        if (!close) table.row = [];
        else if (table.row) {
          table.rows.push(table.row);
          table.row = null;
        }
        break;
      }
      case "w:tc": {
        const table = tables[tables.length - 1];
        if (!table) break;
        if (!close) table.cell = [];
        else if (table.cell) {
          table.row?.push(cellText(table.cell.filter(Boolean).join("\n")));
          table.cell = null;
        }
        break;
      }
    }
  }

  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A Markdown table (the first row as its header), or "a; b" lines for a table inside a cell. */
function tableMarkdown(rows: string[][], nested: boolean): string[] {
  const filled = rows.filter((r) => r.some(Boolean));
  if (!filled.length) return [];
  if (nested) return filled.map((r) => r.filter(Boolean).join("; "));
  const width = Math.max(...filled.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(filled[0]!), line(Array<string>(width).fill("---")), ...filled.slice(1).map(line)];
}

/** Read a .docx: its body as Markdown, cut at MAX_DOCX_TEXT characters. */
export async function readDocx(file: File): Promise<string> {
  if (file.size > MAX_DOCX_BYTES) throw new Error(`larger than ${MAX_DOCX_BYTES / 1024 / 1024} MB`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decoder = new TextDecoder();
  const document = await readZipPart(bytes, "word/document.xml");
  if (!document) throw new Error("not a Word document");
  const styles = await readZipPart(bytes, "word/styles.xml").catch(() => null);
  const markdown = docxToMarkdown(decoder.decode(document), styles ? headingStyles(decoder.decode(styles)) : undefined);
  return markdown.length > MAX_DOCX_TEXT ? `${markdown.slice(0, MAX_DOCX_TEXT)}\n\n[… cut]` : markdown;
}
