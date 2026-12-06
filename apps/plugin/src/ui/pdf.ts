import type { Attachment } from "@9design/shared";
import type * as PdfLib from "pdfjs-dist";

/**
 * PDFs the user attaches (a brand guide, a brief, a spec) are read here, in the plugin UI, so every
 * model gets them the same way: each page as images the model can read, plus its text layer when the
 * PDF has one. Many brand guides have none (their type is outlined), so the images carry the hex codes
 * and font names: pages are rendered wide enough for small print to stay legible and cut into tiles
 * that fit a vision model's long edge.
 */

/** Render width of a page: a style guide's 9 pt hex labels stay readable at this size. */
const PAGE_WIDTH = 1440;
/** Tallest tile: with PAGE_WIDTH the long edge stays within what vision models take without downscaling. */
const MAX_TILE_HEIGHT = 1400;
/** Very small or very large pages are not scaled beyond this. */
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
/** A PDF larger than this is not read (the plugin UI holds it in memory). */
export const MAX_PDF_BYTES = 40 * 1024 * 1024;
/** Characters of a PDF's text layer kept; the rest is cut. */
const MAX_PDF_TEXT = 200_000;

export interface PdfTile {
  /** 1-based page number. */
  page: number;
  scale: number;
  /** Top of the tile and its size in rendered pixels. */
  y: number;
  width: number;
  height: number;
  /** 1-based part of the page and how many parts it has. */
  part: number;
  parts: number;
}

/**
 * The tiles to render, page by page, until `budget` images are used. A page is taken whole or not at
 * all, so the model never sees half a page. Sizes are in PDF points (1/72 in).
 */
export function planPdfTiles(pages: { width: number; height: number }[], budget: number): PdfTile[] {
  const tiles: PdfTile[] = [];
  for (const [i, size] of pages.entries()) {
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, PAGE_WIDTH / size.width));
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const parts = Math.max(1, Math.ceil(height / MAX_TILE_HEIGHT));
    if (tiles.length + parts > budget) break;
    // Equal parts, so the last one is not a thin strip.
    const step = Math.ceil(height / parts);
    for (let part = 0; part < parts; part++) {
      const y = part * step;
      tiles.push({ page: i + 1, scale, y, width, height: Math.min(step, height - y), part: part + 1, parts });
    }
  }
  return tiles;
}

/** "Guide.pdf, page 2 (part 1 of 3)": what the model is told each image is. */
export const tileName = (file: string, tile: PdfTile, pages: number) =>
  `${file}${pages > 1 ? `, page ${tile.page}` : ""}${tile.parts > 1 ? ` (part ${tile.part} of ${tile.parts})` : ""}`;

export interface PdfRead {
  images: Attachment[];
  /** The text layer, page by page; empty when the PDF has none (outlined type, scans). */
  text: string;
  pages: number;
  /** Pages sent as images (the first ones); the rest travel as text only. */
  renderedPages: number;
}

type PdfJs = typeof PdfLib;

let loading: Promise<PdfJs> | null = null;

/**
 * pdf.js, loaded on first use. Its worker runs on the main thread ("fake worker"): the plugin UI
 * is one inlined file with no URL to start a Worker from, and a PDF is read once per attach.
 */
function pdfjs(): Promise<PdfJs> {
  loading ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs")]).then(
    ([lib, worker]) => {
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
      return lib;
    },
  );
  return loading;
}

/** Read a PDF: up to `budget` page images (whole pages first to last) and the whole text layer. */
export async function readPdf(file: File, budget: number): Promise<PdfRead> {
  if (file.size > MAX_PDF_BYTES) throw new Error(`larger than ${MAX_PDF_BYTES / 1024 / 1024} MB`);
  const lib = await pdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    // Nothing is fetched: fonts the PDF does not embed fall back to the system's.
    useSystemFonts: true,
    disableAutoFetch: true,
  });
  const doc = await task.promise;

  try {
    const sizes: { width: number; height: number }[] = [];
    let text = "";
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      sizes.push({ width, height });
      if (text.length < MAX_PDF_TEXT) {
        const content = await page.getTextContent();
        const lines = content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
          .join("")
          .replace(/[ \t]+\n/g, "\n")
          .trim();
        if (lines) text += `${doc.numPages > 1 ? `--- Page ${n} ---\n` : ""}${lines}\n\n`;
      }
    }

    const tiles = planPdfTiles(sizes, budget);
    const images: Attachment[] = [];
    let canvas: HTMLCanvasElement | null = null;
    let rendered = 0;
    for (const tile of tiles) {
      // A page is rendered once, then cut into its tiles.
      if (tile.page !== rendered) {
        const page = await doc.getPage(tile.page);
        const viewport = page.getViewport({ scale: tile.scale });
        canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        // Transparent pages read as black in some viewers: render on white, like paper.
        await page.render({ canvas, viewport, background: "#ffffff" }).promise;
        rendered = tile.page;
      }
      images.push(cut(canvas!, tile, tileName(file.name, tile, doc.numPages)));
    }

    return { images, text: text.trim().slice(0, MAX_PDF_TEXT), pages: doc.numPages, renderedPages: rendered };
  } finally {
    void task.destroy();
  }
}

/** One tile of a rendered page, as PNG (crisp small print) or JPEG when the PNG would be too large. */
function cut(page: HTMLCanvasElement, tile: PdfTile, name: string): Attachment {
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = tile.height;
  canvas.getContext("2d")!.drawImage(page, 0, tile.y, page.width, tile.height, 0, 0, page.width, tile.height);
  let dataUrl = canvas.toDataURL("image/png");
  let mediaType: Attachment["mediaType"] = "image/png";
  // The companion takes up to ~4.5 MB per image.
  if (dataUrl.length > 4_000_000) {
    dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    mediaType = "image/jpeg";
  }
  return { mediaType, data: dataUrl.slice(dataUrl.indexOf(",") + 1), name, width: canvas.width, height: tile.height };
}
