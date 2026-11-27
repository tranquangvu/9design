/**
 * The small Markdown subset models write in chat replies: fenced code, tables,
 * **bold** and `code`. Parsed to plain data so the UI renders React elements
 * (never HTML strings: model text is untrusted).
 */

export type Inline = { t: "text" | "bold" | "code"; v: string };
export type Block = { k: "para"; inline: Inline[] } | { k: "code"; v: string } | { k: "table"; head: Inline[][]; rows: Inline[][][] };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: "bold", v: m[1] } : { t: "code", v: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => parseInline(c.trim()));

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
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) code.push(lines[i]!);
      blocks.push({ k: "code", v: code.join("\n") });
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
    para.push(line);
  }
  flush();
  return blocks.filter((b) => b.k !== "para" || b.inline.some((x) => x.v.trim()));
}
