/**
 * Page-side scripts, run with page.evaluate in headless Chrome. They are plain
 * JavaScript strings, not TypeScript functions: bundlers and tsx rewrite
 * function bodies (helper calls such as __name) that do not exist in the page.
 *
 * EXTRACT_SCRIPT walks the laid-out DOM and returns a RawEl tree: border-box
 * rects, the computed styles the converter needs, and text grouped into runs
 * the way the browser laid it out. All decisions are made in convert.ts.
 */

export interface RawRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Computed style subset, kebab-case keys. */
export type RawStyle = Record<string, string>;

export interface RawRun {
  /** Raw text (whitespace not collapsed yet), or "\n" for <br>. */
  text: string;
  br?: true;
  s: RawStyle;
  /** The text-* classes of the run's element and its ancestors, outermost first: which token a color class names. */
  c?: string;
}

export interface RawText extends RawRect {
  t: "text";
  runs: RawRun[];
  /** Laid-out line count. */
  lines: number;
  /** Width of the last line over the widest other line (wrapped text only). */
  last?: number;
}

export interface RawEl extends RawRect {
  t: "el";
  tag: string;
  s: RawStyle;
  /** id, class, data-name, data-fill, data-color, data-stroke, data-text-style, data-grid-style, component markers (data-component, data-variant, data-prop, data-hidden, data-toggle, data-swap, data-shared), alt, aria-label */
  a: Record<string, string>;
  kids: RawNode[];
  /** Width/height follow content (width/height "auto"), measured by toggling the inline style. */
  autoW?: boolean;
  autoH?: boolean;
  src?: string;
  svg?: string;
  icon?: string;
  component?: { id: string; props?: string };
  field?: { text: string; placeholder: boolean; color: string; type: string };
  pseudo?: boolean;
}

export type RawNode = RawEl | RawText;

/** Element styles read for every box. */
export const BOX_STYLES = [
  "display",
  "position",
  "z-index",
  "visibility",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "justify-content",
  "align-items",
  "align-self",
  "row-gap",
  "column-gap",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "background-color",
  "background-image",
  "background-size",
  "background-clip",
  "-webkit-background-clip",
  "box-shadow",
  "opacity",
  "overflow-x",
  "overflow-y",
  "filter",
  "backdrop-filter",
  "transform",
  "rotate",
  "scale",
  "translate",
  "object-fit",
  "text-align",
  "text-transform",
  "text-overflow",
  "white-space",
  "-webkit-line-clamp",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-decoration-line",
];

/** Styles read for each text run (from the text's parent element). */
export const RUN_STYLES = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "letter-spacing",
  "text-decoration-line",
  "white-space",
  "background-image",
  "background-clip",
  "-webkit-background-clip",
  "-webkit-text-fill-color",
];

/** Primary font families used by text, for loading them from Google Fonts before measuring. */
export const FAMILIES_SCRIPT = `(() => {
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim() || !n.parentElement) continue;
    seen.add(getComputedStyle(n.parentElement).fontFamily);
  }
  for (const el of document.querySelectorAll("input, textarea, select, button")) seen.add(getComputedStyle(el).fontFamily);
  return [...seen];
})()`;

/** Add a Google Fonts stylesheet per family (first URL that loads wins) and wait for the fonts, with a time limit. */
export const LOAD_FONTS_SCRIPT = (families: string[][], timeoutMs: number) => `(async () => {
  const add = (href) => new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve(true);
    link.onerror = () => { link.remove(); resolve(false); };
    document.head.appendChild(link);
  });
  const tryAll = async (urls) => { for (const u of urls) if (await add(u)) return true; return false; };
  const work = Promise.all(${JSON.stringify(families)}.map(tryAll))
    .then(() => { void document.body.offsetHeight; return document.fonts.ready; });
  await Promise.race([work, new Promise((r) => setTimeout(r, ${timeoutMs}))]);
  return true;
})()`;

export const EXTRACT_SCRIPT = `(() => {
  const BOX = ${JSON.stringify(BOX_STYLES)};
  const RUN = ${JSON.stringify(RUN_STYLES)};
  const SKIP = new Set(["script", "style", "link", "meta", "head", "title", "template", "noscript", "base"]);
  const LEAF = new Set(["img", "svg", "iconify-icon", "figma-instance", "input", "textarea", "select", "video", "canvas", "iframe", "picture"]);
  const ATTRS = ["id", "class", "data-name", "data-fill", "data-color", "data-stroke", "data-text-style", "data-grid-style", "data-component", "data-variant", "data-prop", "data-link", "data-photo", "data-illustration", "data-hidden", "data-toggle", "data-swap", "data-shared", "alt", "aria-label"];
  const sx = window.scrollX, sy = window.scrollY;

  const pick = (cs, keys) => { const o = {}; for (const k of keys) o[k] = cs.getPropertyValue(k); return o; };
  const textClasses = (el) => {
    const found = [];
    for (let e = el, depth = 0; e && e !== document.documentElement && depth < 12; e = e.parentElement, depth++) {
      const own = [...e.classList].filter((c) => c.startsWith("text-"));
      if (own.length) found.unshift(own.join(" "));
    }
    return found.join(" ");
  };
  const rect = (r) => ({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height });

  // Inline-level content that flows as text: text nodes, <br> and inline elements holding only such content.
  const inlineCache = new Map();
  const isInline = (n) => {
    if (n.nodeType === 3) return true;
    if (n.nodeType !== 1) return true;
    if (inlineCache.has(n)) return inlineCache.get(n);
    const tag = n.localName;
    let ok = false;
    if (tag === "br") ok = true;
    else if (!LEAF.has(tag) && !SKIP.has(tag)) {
      const d = getComputedStyle(n).display;
      ok = (d === "inline" || d === "contents") && [...n.childNodes].every(isInline);
    }
    inlineCache.set(n, ok);
    return ok;
  };

  const collectRuns = (n, runs) => {
    if (n.nodeType === 3) {
      if (n.textContent && n.parentElement) runs.push({ text: n.textContent, s: pick(getComputedStyle(n.parentElement), RUN), c: textClasses(n.parentElement) });
      return;
    }
    if (n.nodeType !== 1) return;
    if (n.localName === "br") { runs.push({ text: "\\n", br: true, s: pick(getComputedStyle(n), RUN) }); return; }
    if (getComputedStyle(n).display === "none") return;
    for (const c of n.childNodes) collectRuns(c, runs);
  };

  // Line boxes can overlap (tight line-height), so a new line is a rect whose bottom drops by
  // more than about half a line; inline pieces of one line share a baseline and differ by far less.
  // Each line's extent (left/right of its pieces) gives the last line's share for straggler checks.
  const countLines = (rects) => {
    const rs = [...rects].filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
    let lines = 0, bottom = -Infinity, height = 0;
    const spans = [];
    for (const r of rs) {
      if (r.bottom - bottom > 0.6 * Math.min(r.height, height || r.height)) { lines++; bottom = r.bottom; height = r.height; spans.push([r.left, r.right]); }
      else { bottom = Math.max(bottom, r.bottom); height = Math.max(height, r.height); const s = spans[spans.length - 1]; s[0] = Math.min(s[0], r.left); s[1] = Math.max(s[1], r.right); }
    }
    const widths = spans.map((s) => s[1] - s[0]);
    const last = widths.length > 1 ? widths[widths.length - 1] / Math.max(1, ...widths.slice(0, -1)) : undefined;
    return { lines: Math.max(1, lines), last };
  };

  const textGroup = (nodes) => {
    const runs = [];
    for (const n of nodes) collectRuns(n, runs);
    if (!runs.some((r) => r.text.trim())) return null;
    const range = document.createRange();
    range.setStartBefore(nodes[0]);
    range.setEndAfter(nodes[nodes.length - 1]);
    const b = range.getBoundingClientRect();
    const measured = countLines(range.getClientRects());
    return { t: "text", ...rect(b), runs, lines: measured.lines, ...(measured.last !== undefined ? { last: Math.round(measured.last * 100) / 100 } : {}) };
  };

  // Is width/height set by content? Toggle the inline style to "auto" and see whether the box changes.
  const autoSize = (el, prop) => {
    const before = el.getBoundingClientRect()[prop];
    const prev = el.style.getPropertyValue(prop);
    const prio = el.style.getPropertyPriority(prop);
    el.style.setProperty(prop, "auto", "important");
    const after = el.getBoundingClientRect()[prop];
    if (prev) el.style.setProperty(prop, prev, prio); else el.style.removeProperty(prop);
    return Math.abs(after - before) < 0.5;
  };

  const walk = (el) => {
    const tag = el.localName;
    if (SKIP.has(tag)) return [];
    const cs = getComputedStyle(el);
    if (cs.display === "none") return [];
    if (cs.display === "contents") return kidsOf(el);
    const a = {};
    for (const k of ATTRS) { const v = el.getAttribute(k); if (v !== null) a[k] = v; }
    const node = { t: "el", tag, ...rect(el.getBoundingClientRect()), s: pick(cs, BOX), a, kids: [] };
    for (const p of ["::before", "::after"]) {
      const c = getComputedStyle(el, p).content;
      if (c && c !== "none" && c !== "normal") node.pseudo = true;
    }
    if (tag === "img") { node.src = el.currentSrc || el.getAttribute("src") || ""; return [node]; }
    if (tag === "svg") { node.svg = el.outerHTML; return [node]; }
    if (tag === "iconify-icon" || el.hasAttribute("data-icon")) { node.icon = el.getAttribute("icon") || el.getAttribute("data-icon") || ""; return [node]; }
    if (tag === "figma-instance") {
      node.component = { id: el.getAttribute("component") || "", props: el.getAttribute("props") || undefined };
      node.autoH = autoSize(el, "height");
      return [node];
    }
    if (tag === "input" || tag === "textarea" || tag === "select") {
      const type = (el.getAttribute("type") || tag).toLowerCase();
      let text = tag === "select" ? (el.selectedOptions[0]?.textContent || "") : el.value || "";
      let placeholder = false;
      if (!text && el.placeholder) { text = el.placeholder; placeholder = true; }
      const color = placeholder ? getComputedStyle(el, "::placeholder").color : cs.color;
      node.field = { text, placeholder, color, type };
      return [node];
    }
    if (LEAF.has(tag)) return [node];
    node.kids = kidsOf(el);
    if (node.kids.length) { node.autoW = autoSize(el, "width"); node.autoH = autoSize(el, "height"); }
    return [node];
  };

  // Children in document order: element boxes, and runs of inline content grouped into text.
  function kidsOf(el) {
    const kids = [];
    let group = [];
    const flush = () => { if (group.length) { const t = textGroup(group); if (t) kids.push(t); group = []; } };
    for (const c of el.childNodes) {
      if (c.nodeType === 3 || (c.nodeType === 1 && isInline(c))) { group.push(c); continue; }
      if (c.nodeType !== 1) continue;
      flush();
      kids.push(...walk(c));
    }
    flush();
    return kids;
  }

  return walk(document.body)[0];
})()`;
