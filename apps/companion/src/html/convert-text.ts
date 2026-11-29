import type { Gradient } from "@9design/shared";
import { colorHex, parseColor, toHex } from "./color";
import type { InstanceInfo } from "./convert";
import { r2, type Item, type Out } from "./convert-items";
import { parseBackgroundImage, primaryFamily, px } from "./css";
import type { RawRun, RawStyle } from "./extract";

/** Inline text: runs → one text node with its dominant style and spans, plus the text of converted items. */

interface TextStyle {
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  italic?: boolean;
  color: string | Gradient;
  decoration?: "underline" | "strikethrough";
  letterSpacing?: number;
}

const SPAN_KEYS = ["fontFamily", "fontWeight", "fontSize", "italic", "color", "decoration", "letterSpacing"] as const;

/** A span resets what the dominant style sets and it does not: these are the "unset" values. */
const SPAN_RESET: Partial<Record<(typeof SPAN_KEYS)[number], unknown>> = {
  italic: false,
  decoration: "none",
  letterSpacing: 0,
};

function runStyle(
  s: RawStyle,
  bind: (hex: string, classes?: string) => string = (h) => h,
  classes?: string,
): TextStyle {
  const clipText = s["background-clip"] === "text" || s["-webkit-background-clip"] === "text";
  let color: string | Gradient | undefined;
  if (clipText) {
    const g = parseBackgroundImage(s["background-image"], { w: 100, h: 100 }).find(
      (l) => l.type === "linear" || l.type === "radial",
    );
    if (g) color = g as Gradient;
  }
  if (!color) {
    const fill = s["-webkit-text-fill-color"];
    const parsed = parseColor(fill && fill !== s.color && colorHex(fill) ? fill : (s.color ?? "#000"));
    color = bind(parsed ? toHex(parsed) : "#000000", classes);
  }

  // The property order is fixed: buildText compares styles by their JSON.
  const style: TextStyle = {
    fontFamily: primaryFamily(s["font-family"]),
    fontWeight: Math.min(900, Math.max(100, Math.round((parseInt(s["font-weight"] ?? "400", 10) || 400) / 100) * 100)),
    fontSize: r2(Math.max(1, px(s["font-size"]) || 16)),
    color,
  };
  if (s["font-style"] === "italic" || s["font-style"]?.startsWith("oblique")) style.italic = true;
  const deco = s["text-decoration-line"] ?? "";
  if (deco.includes("underline")) style.decoration = "underline";
  else if (deco.includes("line-through")) style.decoration = "strikethrough";
  const ls = px(s["letter-spacing"]);
  if (ls) style.letterSpacing = r2(ls);
  return style;
}

interface Char {
  ch: string;
  /** Index of the char's style. */
  st: number;
  /** Preserved whitespace (pre, pre-wrap, <br>): never collapsed. */
  pre: boolean;
}

/** Characters after CSS whitespace collapsing, each with the index of its run's style. */
function collapse(runs: RawRun[], bind?: (hex: string, classes?: string) => string) {
  const styles: TextStyle[] = [];
  // Styles are deduplicated by their JSON: one stringify per run instead of one per run and style.
  const styleIndex = new Map<string, number>();
  const chars: Char[] = [];
  for (const run of runs) {
    const style = runStyle(run.s, bind, run.c);
    const key = JSON.stringify(style);
    let st = styleIndex.get(key);
    if (st === undefined) {
      st = styles.push(style) - 1;
      styleIndex.set(key, st);
    }

    const ws = run.s["white-space"] ?? "normal";
    const pre = ws.startsWith("pre") || ws === "break-spaces";
    const text = run.br ? "\n" : pre ? run.text.replace(/\r\n?/g, "\n") : run.text.replace(/[\t\n\r\f ]+/g, " ");
    for (const ch of text) {
      if (!pre && ch === " " && (!chars.length || chars.at(-1)!.ch === " " || chars.at(-1)!.ch === "\n")) continue;
      chars.push({ ch, st, pre: pre || !!run.br });
    }
  }

  // Collapsible spaces at line ends and at the end disappear, as in CSS.
  const kept = chars.filter(
    (c, i) => !(c.ch === " " && !c.pre && (i === chars.length - 1 || chars[i + 1]!.ch === "\n")),
  );
  while (kept.length && kept.at(-1)!.ch === " " && !kept.at(-1)!.pre) kept.pop();
  return { styles, kept };
}

/** Spans for the stretches of text whose style differs from the dominant one. */
function spansFor(kept: Char[], styles: TextStyle[], mainIdx: number, main: TextStyle): Out[] {
  const spans: Out[] = [];
  let offset = 0;
  let i = 0;
  // Offsets are UTF-16 code units (what Figma's text ranges use).
  while (i < kept.length) {
    const st = kept[i]!.st;
    let j = i;
    let len = 0;
    while (j < kept.length && kept[j]!.st === st) len += kept[j++]!.ch.length;
    if (st !== mainIdx && kept.slice(i, j).some((c) => c.ch.trim())) {
      const s = styles[st]!;
      const diff: Out = {};
      for (const k of SPAN_KEYS) {
        if (JSON.stringify(s[k]) !== JSON.stringify(main[k])) diff[k] = s[k] ?? SPAN_RESET[k];
      }
      if (Object.keys(diff).length) spans.push({ start: offset, end: offset + len, ...diff });
    }
    offset += len;
    i = j;
  }
  return spans;
}

/** Runs → text with CSS whitespace collapsing, the dominant style, and spans for the rest. */
export function buildText(
  runs: RawRun[],
  bind?: (hex: string, classes?: string) => string,
): { text: string; style: Out; spans: Out[] } {
  const { styles, kept } = collapse(runs, bind);
  const text = kept.map((c) => c.ch).join("");

  // The dominant style is the one with the most visible characters.
  const weight = new Map<number, number>();
  for (const c of kept) if (c.ch.trim()) weight.set(c.st, (weight.get(c.st) ?? 0) + 1);
  const mainIdx = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const main = styles[mainIdx] ?? runStyle({});
  const spans = spansFor(kept, styles, mainIdx, main);

  const style: Out = {
    fontFamily: main.fontFamily,
    fontWeight: main.fontWeight,
    fontSize: main.fontSize,
    color: main.color,
  };
  if (main.italic) style.italic = true;
  if (main.decoration) style.decoration = main.decoration;
  if (main.letterSpacing) style.letterSpacing = main.letterSpacing;
  return { text, style, spans: spans.slice(0, 200) };
}

/**
 * The plain text of some runs. The instance resolver asks for the texts of every box on the way
 * down (textsOf recurses into the subtree), so the same runs are read many times: cache them.
 */
const textCache = new WeakMap<RawRun[], string>();

function runsText(runs: RawRun[]): string {
  let text = textCache.get(runs);
  if (text === undefined) {
    text = buildText(runs).text;
    textCache.set(runs, text);
  }
  return text;
}

/** Every text in a box, in reading order. */
export function textsOf(item: Item): string[] {
  if (item.k === "text") return [runsText(item.runs)];
  if (item.k !== "box") return [];
  return [...item.flow, ...item.abs].flatMap(textsOf);
}

/** Every icon in a box, in reading order. */
export function iconsOf(item: Item): string[] {
  if (item.k === "icon") return item.el.icon ? [item.el.icon.trim()] : [];
  if (item.k !== "box") return [];
  return [...item.flow, ...item.abs].flatMap(iconsOf);
}

/** A box that holds an icon, a label, or both (icon + label, label + icon, icon + label + icon). */
export function withIcons(item: Item): InstanceInfo["icons"] | null {
  if (item.k !== "box" || item.abs.length || !item.flow.length || item.flow.length > 3) return null;
  const kinds = item.flow.map((f) => (f.k === "icon" && f.el.icon ? "i" : f.k === "text" ? "t" : "x")).join("");
  const icon = (f: Item | undefined) => (f?.k === "icon" ? f.el.icon!.trim() : undefined);
  const text = (f: Item | undefined) => (f?.k === "text" ? runsText(f.runs) : "");
  if (kinds === "i") return { text: "", only: icon(item.flow[0]) };
  if (kinds === "it") return { text: text(item.flow[1]), leading: icon(item.flow[0]) };
  if (kinds === "ti") return { text: text(item.flow[0]), trailing: icon(item.flow[1]) };
  if (kinds === "iti") return { text: text(item.flow[1]), leading: icon(item.flow[0]), trailing: icon(item.flow[2]) };
  return null;
}

/** Text of an item that holds only text. */
export function plainText(item: Item): string | null {
  if (item.k === "text") return runsText(item.runs);
  if (item.k !== "box") return null;
  if (item.abs.length) return null;
  if (!item.flow.length) return "";
  const only = item.flow[0]!;
  return item.flow.length === 1 && only.k === "text" ? runsText(only.runs) : null;
}
