/**
 * The Markdown models write in chat replies: headings, lists (nested, numbered), quotes, rules,
 * fenced code, tables, and **bold**, *italic*, ~~struck~~, `code` and [links](url) inline.
 * Parsed to plain data so the UI renders React elements (never HTML strings: model text is untrusted).
 */

export type Inline =
  { t: "text" | "bold" | "italic" | "strike" | "code"; v: string } | { t: "link"; v: string; href: string };
export interface ListItem {
  inline: Inline[];
  /** Nested lists under this item. */
  children: ListBlock[];
}
export type ListBlock = { k: "list"; ordered: boolean; start: number; items: ListItem[] };
export type Block =
  | { k: "para"; inline: Inline[] }
  | { k: "heading"; level: number; inline: Inline[] }
  | { k: "quote"; inline: Inline[] }
  | { k: "rule" }
  | { k: "code"; v: string; lang?: string }
  | { k: "table"; head: Inline[][]; rows: Inline[][][] }
  | ListBlock;

// Order matters: code spans first (nothing inside them is markup), then links, bold before italic.
const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*(?=\S)([^\n]+?)(?<=\S)\*\*|__(?=\S)([^\n]+?)(?<=\S)__|~~(?=\S)([^\n]+?)(?<=\S)~~|(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\w*])|(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  INLINE.lastIndex = 0;
  for (let m = INLINE.exec(text); m; m = INLINE.exec(text)) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "code", v: m[1] });
    else if (m[2] !== undefined) out.push({ t: "link", v: m[2], href: m[3]! });
    else if (m[4] !== undefined || m[5] !== undefined) out.push({ t: "bold", v: (m[4] ?? m[5])! });
    else if (m[6] !== undefined) out.push({ t: "strike", v: m[6] });
    else out.push({ t: "italic", v: (m[7] ?? m[8])! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => parseInline(c.trim()));
const FENCE = /^\s*```\s*([\w+-]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const blank = (l: string) => !l.trim();

interface Entry {
  indent: number;
  ordered: boolean;
  num: number;
  text: string;
}

/** A list from list lines: deeper indentation opens a list under the item before it. */
function buildList(entries: Entry[], from: number): [ListBlock, number] {
  const first = entries[from]!;
  const list: ListBlock = { k: "list", ordered: first.ordered, start: first.num, items: [] };
  let i = from;
  while (i < entries.length) {
    const e = entries[i]!;
    // Shallower, or a bullet list turning numbered (or back): this list ends.
    if (e.indent < first.indent || (e.indent === first.indent && e.ordered !== first.ordered)) break;
    const parent = list.items[list.items.length - 1];
    if (e.indent > first.indent && parent) {
      const [child, next] = buildList(entries, i);
      parent.children.push(child);
      i = next;
      continue;
    }
    list.items.push({ inline: parseInline(e.text), children: [] });
    i++;
  }
  return [list, i];
}

/** Whether a line starts a block of its own (and so does not continue a list item). */
const startsBlock = (line: string) =>
  FENCE.test(line) || HEADING.test(line) || HR.test(line) || ITEM.test(line) || QUOTE.test(line);

export function parseMarkdown(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ k: "para", inline: parseInline(para.join("\n")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (blank(line)) {
      flush();
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) code.push(lines[i]!);
      blocks.push({ k: "code", v: code.join("\n"), ...(fence[1] ? { lang: fence[1] } : {}) });
      continue;
    }
    // A table needs a header row followed by a |---| rule.
    if (isRow(line) && i + 1 < lines.length && isRule(lines[i + 1]!)) {
      flush();
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && isRow(lines[i]!); i++) rows.push(cells(lines[i]!));
      i--;
      blocks.push({ k: "table", head, rows });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ k: "heading", level: heading[1]!.length, inline: parseInline(heading[2]!) });
      continue;
    }
    // Before lists: "* * *" is a rule, not an item.
    if (HR.test(line)) {
      flush();
      blocks.push({ k: "rule" });
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const quoted: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]!); i++) quoted.push(QUOTE.exec(lines[i]!)![1]!);
      i--;
      blocks.push({ k: "quote", inline: parseInline(quoted.join("\n")) });
      continue;
    }
    if (ITEM.test(line)) {
      flush();
      const entries: Entry[] = [];
      for (; i < lines.length; i++) {
        const l = lines[i]!;
        const m = ITEM.exec(l);
        if (m && !HR.test(l)) {
          const marker = m[2]!;
          const ordered = /\d/.test(marker);
          entries.push({
            indent: m[1]!.replace(/\t/g, "  ").length,
            ordered,
            num: ordered ? parseInt(marker, 10) : 1,
            text: m[3]!,
          });
        } else if (blank(l)) {
          // A blank line inside a list only continues it when another item follows.
          const next = lines.slice(i + 1).find((x) => !blank(x));
          if (!next || !ITEM.test(next)) break;
        } else if (/^\s+\S/.test(l) || (!startsBlock(l) && !blank(lines[i - 1]!))) {
          // An indented line, or a line right under an item, continues that item.
          entries[entries.length - 1]!.text += `\n${l.trim()}`;
        } else break;
      }
      i--;
      for (let j = 0; j < entries.length;) {
        const [list, next] = buildList(entries, j);
        blocks.push(list);
        j = next;
      }
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks.filter((b) => b.k !== "para" || b.inline.some((x) => x.v.trim()));
}
