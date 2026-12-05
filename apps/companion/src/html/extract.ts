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
  /** Clockwise degrees of a plain rotation (rotate, or a transform that only rotates); the rect is the unrotated box. */
  rot?: number;
}

export type RawNode = RawEl | RawText;

/**
 * Styles copied from a ::before / ::after onto the real element that replaces it
 * (PSEUDO_SCRIPT). Everything that decides where the box sits, how big it is and
 * how it looks; `content` becomes the element's text or an <img>.
 */
const PSEUDO_STYLES = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "width",
  "height",
  "min-width",
  "min-height",
  "max-width",
  "max-height",
  "aspect-ratio",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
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
  "background-position",
  "background-repeat",
  "background-clip",
  "-webkit-background-clip",
  "box-shadow",
  "opacity",
  "filter",
  "backdrop-filter",
  "mix-blend-mode",
  "transform",
  "rotate",
  "scale",
  "translate",
  "overflow-x",
  "overflow-y",
  "object-fit",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "align-self",
  "justify-self",
  "order",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "text-decoration-line",
  "white-space",
];

/**
 * Turn every ::before / ::after into a real element, so the rest of the pipeline
 * measures and converts it like any other box (Figma has no pseudo-elements, and
 * a pseudo-element has no DOM node to measure).
 *
 * The generated content becomes the element's text (quoted strings) or an <img>
 * (url()); the pseudo's computed styles are copied as an inline style, and a
 * stylesheet drops the original so nothing is drawn twice. Content a copy cannot
 * carry — counters, unresolved attr() — is left alone: EXTRACT_SCRIPT still
 * flags it and the converter warns about it.
 */
export const PSEUDO_SCRIPT = `(() => {
  const COPY = ${JSON.stringify(PSEUDO_STYLES)};
  // Elements that take no children (a pseudo-element on them has nowhere to go).
  const VOID = new Set(["img", "input", "br", "hr", "svg", "iconify-icon", "figma-instance", "textarea", "select", "video", "canvas", "iframe", "source", "track", "embed", "object", "param", "area", "base", "col", "wbr", "script", "style", "link", "meta", "title", "template"]);

  // A CSS string: "…" or '…', with \\" and hex (\\201C ) escapes.
  const unescape = (raw) => {
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] !== "\\\\") { out += raw[i]; continue; }
      const hex = /^[0-9a-fA-F]{1,6}\\s?/.exec(raw.slice(i + 1));
      if (hex) { out += String.fromCodePoint(parseInt(hex[0], 16)); i += hex[0].length; continue; }
      out += raw[++i] ?? "";
    }
    return out;
  };

  // Computed content → { text, url } (null when a copy cannot carry it).
  const parse = (content) => {
    let text = "", url = null, i = 0;
    while (i < content.length) {
      const c = content[i];
      if (c === " " || c === "\\t" || c === "\\n") { i++; continue; }
      if (c === "/") break; // alt text for accessibility: not drawn
      if (c === '"' || c === "'") {
        let j = i + 1, raw = "";
        while (j < content.length && content[j] !== c) { if (content[j] === "\\\\") raw += content[j++]; raw += content[j++]; }
        if (j >= content.length) return null;
        text += unescape(raw);
        i = j + 1;
        continue;
      }
      const u = /^url\\((\\s*"([^"]*)"\\s*|\\s*'([^']*)'\\s*|([^)]*))\\)/.exec(content.slice(i));
      if (u) { url = (u[2] ?? u[3] ?? u[4] ?? "").trim(); i += u[0].length; continue; }
      return null; // counter(), attr() Chrome left unresolved, open-quote, …
    }
    return { text: text, url: url };
  };

  let made = 0;
  for (const el of [...document.querySelectorAll("*")]) {
    if (VOID.has(el.localName)) continue;
    const found = [];
    for (const which of ["before", "after"]) {
      const cs = getComputedStyle(el, "::" + which);
      const content = cs.content;
      if (!content || content === "none" || content === "normal") continue;
      const parsed = parse(content);
      if (parsed) found.push({ which: which, cs: cs, parsed: parsed });
    }
    // Both pseudos are read before the first one is inserted: inserting changes the layout they resolved against.
    for (const f of found) {
      const node = !f.parsed.text && f.parsed.url ? document.createElement("img") : document.createElement("span");
      if (node.localName === "img") node.setAttribute("src", f.parsed.url);
      else {
        node.textContent = f.parsed.text;
        if (!f.parsed.text) node.setAttribute("data-name", "Decoration");
      }
      for (const prop of COPY) {
        const value = f.cs.getPropertyValue(prop);
        if (value) node.style.setProperty(prop, value);
      }
      // Chrome reports width/height as content-box values, whatever box-sizing says.
      node.style.setProperty("box-sizing", "content-box");
      node.setAttribute("data-9d-pseudo", f.which);
      if (f.which === "before") el.insertBefore(node, el.firstChild);
      else el.appendChild(node);
      made++;
      el.setAttribute("data-9d-host", (el.getAttribute("data-9d-host") || "") + " " + f.which);
    }
  }

  if (made) {
    const sheet = document.createElement("style");
    sheet.textContent = '[data-9d-host~="before"]::before{content:none !important}[data-9d-host~="after"]::after{content:none !important}';
    document.head.appendChild(sheet);
  }
  return made;
})()`;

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
  "grid-template-columns",
  "grid-template-rows",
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

/**
 * The page's CSS variables, by the file token each one is named after. The pairs are
 * [token name, the --names to try]: the companion knows the file's tokens, the page does not.
 * getPropertyValue resolves var() chains, so a theme written as --primary: var(--brand) is a color
 * here either way.
 */
export const CSS_VARS_SCRIPT = (wanted: [token: string, names: string[]][]) => `(() => {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const pair of ${JSON.stringify(wanted)}) {
    for (const name of pair[1]) {
      const value = cs.getPropertyValue(name).trim();
      if (value) { out[pair[0]] = value; break; }
    }
  }
  return out;
})()`;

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

  // Clockwise degrees when the element is only rotated, 0 when it is not transformed at all,
  // null for anything else (scale, translate, 3D): those stay a warning in the converter.
  const DEG = /^(-?[0-9.]+)deg$/;
  const angleOf = (cs) => {
    let deg = 0;
    const r = DEG.exec((cs.rotate || "").trim());
    if (r) deg += parseFloat(r[1]);
    else if (cs.rotate && cs.rotate !== "none") return null;
    if ((cs.scale && cs.scale !== "none") || (cs.translate && cs.translate !== "none")) return null;
    const t = (cs.transform || "").trim();
    if (t && t !== "none") {
      const m = /^matrix\\(([^)]*)\\)$/.exec(t);
      const n = m ? m[1].split(",").map(Number) : null;
      if (!n || n.length !== 6 || n.some(isNaN)) return null;
      // A rotation matrix only: unit scale, no shear (determinant 1) and no translation.
      if (Math.abs(n[0] * n[3] - n[1] * n[2] - 1) > 0.01) return null;
      if (Math.abs(Math.sqrt(n[0] * n[0] + n[1] * n[1]) - 1) > 0.01) return null;
      if (Math.abs(n[4]) > 0.01 || Math.abs(n[5]) > 0.01) return null;
      deg += (Math.atan2(n[1], n[0]) * 180) / Math.PI;
    }
    return Math.round(deg * 100) / 100;
  };

  // A rotated element's rect is the bounding box of the rotation, and its children's rects are in
  // rotated space. Figma nests children inside the rotated frame, so the whole subtree is measured
  // with the rotation switched off (transforms never affect layout, so nothing reflows).
  const walk = (el) => {
    const turn = SKIP.has(el.localName) ? 0 : angleOf(getComputedStyle(el));
    if (!turn) return walkBox(el, turn);
    const prev = el.getAttribute("style");
    el.style.setProperty("transform", "none", "important");
    el.style.setProperty("rotate", "none", "important");
    try {
      return walkBox(el, turn);
    } finally {
      if (prev === null) el.removeAttribute("style"); else el.setAttribute("style", prev);
    }
  };

  const walkBox = (el, turn) => {
    const tag = el.localName;
    if (SKIP.has(tag)) return [];
    const cs = getComputedStyle(el);
    if (cs.display === "none") return [];
    if (cs.display === "contents") return kidsOf(el);
    const a = {};
    for (const k of ATTRS) { const v = el.getAttribute(k); if (v !== null) a[k] = v; }
    const node = { t: "el", tag, ...rect(el.getBoundingClientRect()), s: pick(cs, BOX), a, kids: [] };
    if (turn) node.rot = turn;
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
