/** What an attached file is, for its icon in the chat: from its extension. */
export type FileKind = "pdf" | "document" | "image" | "sheet" | "code" | "file";

/** A file the user sent with a prompt, as its message shows it: one file by name, or a count of several. */
export interface SentFile {
  label: string;
  kind: FileKind;
  /** A count ("3 images") rather than one file. */
  many?: boolean;
}

const EXTENSIONS: Record<string, FileKind> = {
  pdf: "pdf",
  doc: "document",
  docx: "document",
  md: "document",
  txt: "document",
  rtf: "document",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  svg: "image",
  avif: "image",
  csv: "sheet",
  tsv: "sheet",
  xls: "sheet",
  xlsx: "sheet",
  json: "code",
  css: "code",
  scss: "code",
  html: "code",
  js: "code",
  jsx: "code",
  ts: "code",
  tsx: "code",
  vue: "code",
  svelte: "code",
  yml: "code",
  yaml: "code",
};

export function fileKind(name: string): FileKind {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return (ext && EXTENSIONS[ext]) || "file";
}

/** Up to this many loose files are named one by one; more are shown as a count. */
const NAMED = 3;

/**
 * The files of a prompt as its message shows them: a PDF or Word file once (not the page images and
 * text it became), loose images and files by name, or counted when there are many (a whole folder).
 */
export function sentFiles(
  images: { name?: string; from?: string }[],
  files: { path: string; from?: string }[],
): SentFile[] {
  const base = (path: string) => path.split("/").pop()!;
  const docs = [...new Set([...images, ...files].flatMap((a) => (a.from ? [base(a.from)] : [])))];
  const looseImages = images.filter((a) => !a.from);
  const looseFiles = files.filter((f) => !f.from);

  const out: SentFile[] = docs.map((name) => ({ label: name, kind: fileKind(name) }));
  if (looseImages.length > NAMED || looseImages.some((a) => !a.name)) {
    if (looseImages.length) {
      const n = looseImages.length;
      out.push({ label: `${n} image${n > 1 ? "s" : ""}`, kind: "image", ...(n > 1 ? { many: true } : {}) });
    }
  } else out.push(...looseImages.map((a) => ({ label: a.name!, kind: "image" as const })));
  if (looseFiles.length > NAMED) out.push({ label: `${looseFiles.length} files`, kind: "file", many: true });
  else out.push(...looseFiles.map((f) => ({ label: base(f.path), kind: fileKind(f.path) })));
  return out;
}
