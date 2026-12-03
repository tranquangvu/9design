/**
 * Real data for designs: a CSV, TSV or JSON file the user attached becomes rows the model puts
 * in tables, lists, cards and charts, instead of invented content (`read_data`).
 */

export type ColumnKind = "number" | "date" | "boolean" | "url" | "email" | "text" | "empty";

export interface DataTable {
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  kinds: Record<string, ColumnKind>;
}

export const isDataFile = (path: string) => /\.(csv|tsv|json)$/i.test(path);

/** Parses a data file by its extension (content sniffing for JSON with another name). */
export function parseData(path: string, text: string): DataTable {
  const body = text.replace(/^\uFEFF/, "");
  if (/\.json$/i.test(path) || /^\s*[[{]/.test(body)) return fromJson(body);
  const delimiter = /\.tsv$/i.test(path) || (!body.includes(",") && body.includes("\t")) ? "\t" : sniff(body);
  return fromRecords(parseCsv(body, delimiter));
}

/** RFC 4180: quoted fields with "" escapes and line breaks inside quotes. */
export function parseCsv(text: string, delimiter = ","): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((f) => f !== "")) records.push(record);
      record = [];
    } else field += c;
  }
  record.push(field);
  if (record.some((f) => f !== "")) records.push(record);
  return records;
}

/** Semicolon CSV (European spreadsheets) when the header has more semicolons than commas. */
function sniff(text: string): string {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  return (header.match(/;/g)?.length ?? 0) > (header.match(/,/g)?.length ?? 0) ? ";" : ",";
}

function fromRecords(records: string[][]): DataTable {
  const [header = [], ...data] = records;
  const columns = uniqueNames(header.map((h, i) => h.trim() || `Column ${i + 1}`));
  const rows = data.map((r) => Object.fromEntries(columns.map((c, i) => [c, typed(r[i]?.trim() ?? "")])));
  return { columns, rows, kinds: kindsOf(columns, rows) };
}

function fromJson(text: string): DataTable {
  let value: unknown = JSON.parse(text);
  // { "products": [...] } or { "data": { "items": [...] } }: the first array of records inside.
  for (let depth = 0; depth < 3 && value && !Array.isArray(value) && typeof value === "object"; depth++) {
    const inner = Object.values(value as Record<string, unknown>);
    value = inner.find(Array.isArray) ?? inner.find((v) => v && typeof v === "object");
  }
  if (!Array.isArray(value)) throw new Error("The JSON holds no list of records.");
  if (value.every(Array.isArray)) return fromRecords((value as unknown[][]).map((r) => r.map((v) => String(v ?? ""))));
  const records = value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object");
  const columns: string[] = [];
  for (const r of records) for (const k of Object.keys(flatten(r))) if (!columns.includes(k)) columns.push(k);
  const rows = records.map((r) => {
    const flat = flatten(r);
    return Object.fromEntries(columns.map((c) => [c, flat[c] ?? null]));
  });
  return { columns, rows, kinds: kindsOf(columns, rows) };
}

/** Nested objects as "a.b" columns; arrays of plain values joined. */
function flatten(r: Record<string, unknown>, prefix = "", out: Record<string, string | number | boolean | null> = {}) {
  for (const [k, v] of Object.entries(r)) {
    const key = prefix + k;
    if (v === null || v === undefined) out[key] = null;
    else if (Array.isArray(v)) out[key] = v.every((x) => typeof x !== "object") ? v.join(", ") : JSON.stringify(v);
    else if (typeof v === "object" && prefix.split(".").length < 3)
      flatten(v as Record<string, unknown>, `${key}.`, out);
    else if (typeof v === "number" || typeof v === "boolean") out[key] = v;
    else out[key] = typeof v === "object" ? JSON.stringify(v) : String(v);
  }
  return out;
}

function typed(s: string): string | number | boolean | null {
  if (s === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(s) && !(s.length > 1 && s.startsWith("0") && !s.startsWith("0."))) return Number(s);
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === "true";
  return s;
}

function kindsOf(columns: string[], rows: DataTable["rows"]): Record<string, ColumnKind> {
  return Object.fromEntries(
    columns.map((c) => {
      const values = rows.map((r) => r[c]).filter((v) => v !== null && v !== "");
      if (!values.length) return [c, "empty"];
      const all = (test: (v: string | number | boolean) => boolean) => values.every((v) => test(v!));
      if (all((v) => typeof v === "number")) return [c, "number"];
      if (all((v) => typeof v === "boolean")) return [c, "boolean"];
      if (all((v) => typeof v === "string" && /^https?:\/\//.test(v))) return [c, "url"];
      if (all((v) => typeof v === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))) return [c, "email"];
      if (all((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v))))
        return [c, "date"];
      return [c, "text"];
    }),
  );
}

function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const count = (seen.get(n) ?? 0) + 1;
    seen.set(n, count);
    return count > 1 ? `${n} ${count}` : n;
  });
}
