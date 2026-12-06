import type { Attachment } from "@9design/shared";
import { MAX_DOCX_BYTES, readDocx } from "./docx";
import { MAX_PDF_BYTES, readPdf } from "./pdf";

/** Long edge sent to the model: vision models downscale beyond this anyway. */
const MAX_EDGE = 1568;

/** Read an image file (paste, drop, picker), downscale it and encode it for the prompt. */
export async function readImage(file: File): Promise<Attachment> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name || "File"} is not an image`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read the image"));
      el.src = url;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, width, height);
    // Screenshots stay crisp as PNG; photos and big images go as JPEG.
    const png = file.type === "image/png" && width * height <= 1_200_000;
    const dataUrl = canvas.toDataURL(png ? "image/png" : "image/jpeg", 0.85);
    return {
      mediaType: png ? "image/png" : "image/jpeg",
      data: dataUrl.slice(dataUrl.indexOf(",") + 1),
      name: file.name,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- files and folders ----------

/** A text file attached to a prompt (from a folder or picked on its own), by its relative path. */
export interface TextFile {
  path: string;
  text: string;
  /** The document it was read from (a PDF's text layer, a Word file), shown as that one file. */
  from?: string;
}

/** An attached image; `from` names the PDF it is a page of, so the composer shows the PDF once. */
export type AttachedImage = Attachment & { from?: string };

const TEXT_FILE =
  /\.(md|mdx|markdown|txt|json|csv|tsv|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|vue|svelte|astro|svg|ya?ml|toml|xml)$/i;
/** Never sent: dependencies, build output, version control, secrets. */
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.cache|coverage|\.turbo|vendor)(\/|$)/;
const SECRET =
  /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|pfx|keystore|jks)|id_(rsa|ecdsa|ed25519)[^/]*|\.npmrc|\.netrc|\.pypirc|credentials[^/]*)$/i;
export const MAX_TEXT_FILE = 200_000;
export const MAX_TEXT_TOTAL = 600_000;
export const MAX_FILES = 200;
/** Images per message: room for a few screenshots, or a multi-page PDF read as page images. */
export const MAX_IMAGES = 8;

export type FileKind =
  | { kind: "image" }
  | { kind: "text" }
  | { kind: "pdf" }
  | { kind: "docx" }
  | { kind: "skip"; reason: string; quiet?: boolean };

/** What to do with a file the user attached; `path` is relative to the folder they picked. */
export function classifyFile(path: string, size: number, type: string): FileKind {
  if (SKIP_DIR.test(path)) return { kind: "skip", reason: "dependency or build folder", quiet: true };
  if (/(^|\/)\.(DS_Store|gitkeep)$/.test(path)) return { kind: "skip", reason: "system file", quiet: true };
  if (SECRET.test(path)) return { kind: "skip", reason: "may hold secrets" };
  if (type.startsWith("image/") && !/svg/.test(type)) return { kind: "image" };
  if (TEXT_FILE.test(path) || type.startsWith("text/")) {
    if (size > MAX_TEXT_FILE) return { kind: "skip", reason: `larger than ${Math.round(MAX_TEXT_FILE / 1000)} KB` };
    return { kind: "text" };
  }
  if (/\.pdf$/i.test(path) || type === "application/pdf") {
    if (size > MAX_PDF_BYTES) return { kind: "skip", reason: `larger than ${MAX_PDF_BYTES / 1024 / 1024} MB` };
    return { kind: "pdf" };
  }
  if (/\.docx$/i.test(path) || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    // Word's lock files ("~$Brief.docx") sit next to an open document and hold no text.
    if (/(^|\/)~\$[^/]*$/.test(path)) return { kind: "skip", reason: "Word lock file", quiet: true };
    if (size > MAX_DOCX_BYTES) return { kind: "skip", reason: `larger than ${MAX_DOCX_BYTES / 1024 / 1024} MB` };
    return { kind: "docx" };
  }
  if (/\.doc$/i.test(path)) return { kind: "skip", reason: "old Word format: save it as .docx or PDF" };
  return { kind: "skip", reason: "not an image, PDF, Word or text file" };
}

const relPath = (f: File & { webkitRelativePath?: string; fullPath?: string }) =>
  (f.fullPath ?? f.webkitRelativePath ?? f.name).replace(/^\/+/, "") || f.name;

/** Files under dropped folders (DataTransfer entries), with their paths. */
export async function filesFromDrop(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (out.length > MAX_FILES * 5 || SKIP_DIR.test(entry.fullPath)) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push(Object.assign(file, { fullPath: entry.fullPath }));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns batches until an empty one.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const e of batch) await walk(e);
    }
  };
  const entries = Array.from(items)
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);
  for (const e of entries) await walk(e);
  return out;
}

export interface ReadResult {
  images: AttachedImage[];
  files: TextFile[];
  /** Explained to the user (quiet skips such as node_modules are counted, not listed). */
  skipped: string[];
}

/**
 * Sort what the user attached into images (up to MAX_IMAGES) and text files, within the budgets. A PDF
 * becomes page images (as many whole pages as the image budget allows) plus its text layer as a file; a
 * Word document (.docx) becomes its text, as Markdown.
 */
export async function readAttached(
  list: File[],
  have: { images: number; textChars: number; files: number },
): Promise<ReadResult> {
  const out: ReadResult = { images: [], files: [], skipped: [] };
  let quiet = 0;
  let chars = have.textChars;
  for (const f of list) {
    const path = relPath(f);
    const kind = classifyFile(path, f.size, f.type);
    if (kind.kind === "skip") {
      if (kind.quiet) quiet++;
      else out.skipped.push(`${path}: ${kind.reason}`);
      continue;
    }
    if (kind.kind === "pdf") {
      const budget = MAX_IMAGES - have.images - out.images.length;
      try {
        const pdf = await readPdf(f, budget);
        out.images.push(...pdf.images.map((image) => ({ ...image, from: path })));
        if (pdf.text && chars + pdf.text.length <= MAX_TEXT_TOTAL) {
          chars += pdf.text.length;
          out.files.push({ path: `${path}.txt`, text: pdf.text, from: path });
        }
        if (!pdf.images.length && !pdf.text)
          out.skipped.push(`${path}: no room for its pages (${MAX_IMAGES} images per message)`);
        else if (pdf.renderedPages < pdf.pages)
          out.skipped.push(
            `${path}: pages ${pdf.renderedPages + 1}–${pdf.pages} ${pdf.text ? "go as text only" : "were left out"} (${MAX_IMAGES} images per message)`,
          );
      } catch (err) {
        out.skipped.push(`${path}: could not read the PDF (${err instanceof Error ? err.message : String(err)})`);
      }
      continue;
    }
    if (kind.kind === "docx") {
      if (have.files + out.files.length >= MAX_FILES) {
        out.skipped.push(`${path}: more than ${MAX_FILES} files`);
        continue;
      }
      try {
        const text = await readDocx(f);
        if (!text) out.skipped.push(`${path}: the document has no text`);
        else if (chars + text.length > MAX_TEXT_TOTAL)
          out.skipped.push(`${path}: over the ${Math.round(MAX_TEXT_TOTAL / 1000)} KB of text per message`);
        else {
          chars += text.length;
          // Markdown, so the model sees its headings and tables as such.
          out.files.push({ path: `${path}.md`, text, from: path });
        }
      } catch (err) {
        out.skipped.push(`${path}: could not read the document (${err instanceof Error ? err.message : String(err)})`);
      }
      continue;
    }
    if (kind.kind === "image") {
      if (have.images + out.images.length >= MAX_IMAGES) {
        out.skipped.push(`${path}: only ${MAX_IMAGES} images per message`);
        continue;
      }
      try {
        out.images.push(await readImage(f));
      } catch (err) {
        out.skipped.push(`${path}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    if (have.files + out.files.length >= MAX_FILES) {
      out.skipped.push(`${path}: more than ${MAX_FILES} files`);
      continue;
    }
    const text = await f.text();
    if (chars + text.length > MAX_TEXT_TOTAL) {
      out.skipped.push(`${path}: over the ${Math.round(MAX_TEXT_TOTAL / 1000)} KB of text per message`);
      continue;
    }
    chars += text.length;
    out.files.push({ path, text });
  }
  if (quiet) out.skipped.push(`${quiet} file${quiet > 1 ? "s" : ""} in node_modules, .git or build folders`);
  return out;
}
