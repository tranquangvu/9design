/**
 * The reference browser's page-side scripts (reference.ts). They are plain strings, like
 * html/extract.ts: tsx and esbuild rewrite function bodies with helpers that do not exist in the page.
 * Elements the model can act on are tagged data-ninedesign-ref="<n>" by OUTLINE_SCRIPT; the other
 * scripts find them by that number.
 */

const MAX_HEADINGS = 70;
const MAX_ELEMENTS = 70;
const MAX_NEAR_ELEMENTS = 40;

/** WebRTC does not go through the proxy (UDP) and can probe the local network: documents get none. */
export const HARDEN_SCRIPT = `(() => {
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) {
    try { Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false }); } catch (e) {}
  }
})()`;

/** The element that scrolls the page: the document, or the app's own scroll container. */
const SCROLLER = `(() => {
  const doc = document.scrollingElement || document.documentElement;
  if (doc.scrollHeight > innerHeight + 40) return doc;
  let best = doc, bestArea = 0;
  for (const el of document.querySelectorAll("main, div, section")) {
    if (el.scrollHeight <= el.clientHeight + 40) continue;
    const o = getComputedStyle(el).overflowY;
    if (o !== "auto" && o !== "scroll") continue;
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea) { best = el; bestArea = area; }
  }
  return best;
})()`;

export const OUTLINE_SCRIPT = (find: string | null, nearOnly: boolean) => `(() => {
  const find = ${JSON.stringify(find)};
  const nearOnly = ${nearOnly};
  const scroller = ${SCROLLER};
  const vh = innerHeight;
  const clean = (t) => (t || "").replace(/[\\u0000-\\u001f\\u007f]+/g, " ").replace(/\\s+/g, " ").trim();
  const box = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none") return null;
    return r;
  };
  for (const el of document.querySelectorAll("[data-ninedesign-ref]")) el.removeAttribute("data-ninedesign-ref");
  let n = 0;
  const tag = (el) => { el.setAttribute("data-ninedesign-ref", String(++n)); return n; };

  // Every heading is numbered, in document order, so its number stays the same while the page does.
  const headings = [];
  for (const h of document.querySelectorAll("h1, h2, h3")) {
    if (headings.length >= ${MAX_HEADINGS}) break;
    const text = clean(h.innerText).slice(0, 80);
    const r = box(h);
    if (!text || !r) continue;
    const heading = { ref: tag(h), level: Number(h.tagName[1]), text, near: r.bottom > -vh && r.top < vh * 2 };
    if (!find || text.toLowerCase().includes(find)) headings.push(heading);
  }

  const label = (el) => {
    const img = el.querySelector("img[alt]");
    return (clean(el.innerText) || clean(el.getAttribute("aria-label")) || clean(el.getAttribute("title")) || clean(img && img.alt)).slice(0, 80);
  };
  // Site navigation is the same on every page of a site: after the content in view, and left out once the page is known.
  const near = [], chrome = [], rest = [], found = [], seen = new Map();
  for (const el of document.querySelectorAll("a[href], button, summary, [role=button], [role=tab], [role=link], [role=menuitem]")) {
    const r = box(el);
    if (!r) continue;
    const text = label(el);
    let href;
    if (el.tagName === "A") {
      const raw = el.getAttribute("href") || "";
      if (/^(javascript|mailto|tel):/i.test(raw) || raw === "#") continue;
      try {
        const u = new URL(raw, location.href);
        href = u.origin === location.origin ? u.pathname + u.search + u.hash : u.href;
      } catch (e) { continue; }
      href = href.slice(0, 120);
    }
    if (!text && !href) continue;
    // One entry per address (a card's image and its title link to the same page): the longest label wins.
    const key = href ? "→" + href : text;
    const dup = seen.get(key);
    if (dup) {
      if (text.length > dup.label.length) dup.label = text;
      continue;
    }
    const kind = el.tagName === "A" ? "link" : el.getAttribute("role") === "tab" ? "tab" : "button";
    const item = { el, kind, label: text, href };
    seen.set(key, item);
    if (find) {
      found.push(item);
      continue;
    }
    if (el.closest("header, nav, footer, [role=banner], [role=navigation], [role=contentinfo]")) chrome.push(item);
    else (r.bottom > -vh * 0.25 && r.top < vh * 1.5 ? near : rest).push(item);
  }
  const matches = found.filter((i) => (i.label + " " + (i.href || "")).toLowerCase().includes(find || ""));
  const all = find ? matches : nearOnly ? near : near.concat(chrome, rest);
  const picked = all.slice(0, nearOnly ? ${MAX_NEAR_ELEMENTS} : ${MAX_ELEMENTS});
  const elements = picked.map((i) => ({ ref: tag(i.el), kind: i.kind, label: i.label, ...(i.href ? { href: i.href } : {}) }));

  let videos = 0;
  for (const v of document.querySelectorAll("video, canvas")) {
    const r = box(v);
    if (r && r.bottom > 0 && r.top < vh && r.width > 120) videos++;
  }
  return {
    url: location.href,
    title: clean(document.title).slice(0, 160),
    scrollY: Math.round(scroller.scrollTop),
    pageHeight: Math.round(scroller.scrollHeight),
    viewport: { width: innerWidth, height: vh },
    headings,
    elements,
    more: (find ? matches.length : near.length + chrome.length + rest.length) - picked.length,
    videos,
  };
})()`;

const FIND_REF = (ref: number) => `document.querySelector('[data-ninedesign-ref="${ref}"]')`;

/** Click by ref. Links that would open a new tab open here instead. */
export const CLICK_SCRIPT = (ref: number) => `(() => {
  const el = ${FIND_REF(ref)};
  if (!el) return false;
  const link = el.closest("a[target]");
  if (link) link.removeAttribute("target");
  el.scrollIntoView({ block: "center" });
  el.click();
  return true;
})()`;

export const SCROLL_SCRIPT = (to: string, ref: number | null) => `(() => {
  const scroller = ${SCROLLER};
  // "instant": a page with smooth scrolling would still be on its way when the screenshot is taken.
  const go = (top) => scroller.scrollTo({ top: Math.max(0, top), behavior: "instant" });
  if (${ref ?? "null"} !== null) {
    const el = ${FIND_REF(ref ?? 0)};
    if (!el) return false;
    const origin = scroller === (document.scrollingElement || document.documentElement) ? 0 : scroller.getBoundingClientRect().top;
    // Leave room for a sticky header.
    go(el.getBoundingClientRect().top - origin + scroller.scrollTop - 96);
    return true;
  }
  const step = Math.round(innerHeight * 0.85);
  if (${JSON.stringify(to)} === "top") go(0);
  else if (${JSON.stringify(to)} === "bottom") go(scroller.scrollHeight);
  else go(scroller.scrollTop + (${JSON.stringify(to)} === "up" ? -step : step));
  return true;
})()`;

/** The text of the section a ref belongs to (a heading's section ends where the next heading of its level starts), or of the page. */
export const READ_SCRIPT = (ref: number | null) => `(() => {
  const clean = (t) => (t || "").replace(/[\\u0000-\\u0008\\u000b-\\u001f\\u007f]+/g, " ").replace(/[ \\t]+/g, " ").replace(/\\n{3,}/g, "\\n\\n").trim();
  if (${ref ?? "null"} === null) return clean((document.querySelector("main") || document.body).innerText);
  let el = ${FIND_REF(ref ?? 0)};
  if (!el) return null;
  if (/^H[1-6]$/.test(el.tagName)) {
    const level = el.tagName;
    let section = el;
    while (section.parentElement && section.parentElement !== document.body && section.parentElement.querySelectorAll(level).length === 1) section = section.parentElement;
    el = section;
  }
  return clean(el.innerText);
})()`;

/** Everything a listing page names, uncapped by the viewport: for the reference library's catalog. */
export const ITEMS_SCRIPT = `(() => {
  const clean = (t) => (t || "").replace(/[\\u0000-\\u001f\\u007f]+/g, " ").replace(/\\s+/g, " ").trim();
  const root = document.querySelector("main") || document.body;
  const chrome = "header, nav, footer, [role=banner], [role=navigation], [role=contentinfo]";
  const here = location.origin + location.pathname;
  const headings = [];
  for (const h of root.querySelectorAll("h2, h3")) {
    if (headings.length >= 1500) break;
    if (h.closest(chrome)) continue;
    const title = clean(h.innerText).slice(0, 140);
    if (title.length < 4) continue;
    // The block a heading names is addressed by the nearest id that belongs to it alone.
    let owner = h.id ? h : h.closest("[id]");
    if (owner && owner !== h && owner.querySelectorAll("h2, h3").length !== 1) owner = null;
    headings.push({ title, url: owner && owner.id ? here + "#" + owner.id : here });
  }
  const links = new Map();
  for (const a of root.querySelectorAll("a[href]")) {
    if (links.size >= 1500) break;
    if (a.closest(chrome)) continue;
    let u;
    try { u = new URL(a.getAttribute("href"), location.href); } catch (e) { continue; }
    if (u.origin !== location.origin) continue;
    const img = a.querySelector("img[alt]");
    const title = (clean(a.innerText) || clean(a.getAttribute("aria-label")) || clean(a.getAttribute("title")) || clean(img && img.alt)).slice(0, 140);
    const url = u.origin + u.pathname;
    const had = links.get(url);
    if (!had || title.length > had.length) links.set(url, title);
  }
  return { title: clean(document.title).slice(0, 160), headings, links: [...links].map(([url, title]) => ({ title, url })) };
})()`;

export const CENTER_SCRIPT = (ref: number) => `(() => {
  const el = ${FIND_REF(ref)};
  if (!el) return null;
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`;
