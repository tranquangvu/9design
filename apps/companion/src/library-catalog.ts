/**
 * The whole catalog of the team libraries a file uses, from Figma's REST API: every component set,
 * component and style, not only the ones the file already has instances of (the plugin API cannot
 * list a library). Needs the user's Figma token, which goes only to api.figma.com, with read access
 * to the library files (library_content:read or file_content:read).
 *
 * The plugin reports library components by key ("lib:<key>"); each key names its library file, whose
 * contents are listed and cached. Entries are "lib:<key>" ids the plugin imports when they are used.
 */

const API = "https://api.figma.com/v1";
const TIMEOUT_MS = 15_000;
const TTL_MS = 10 * 60_000;
const MAX_FILES = 3;
const MAX_KEYS = 8;
const MAX_ENTRIES = 200;

export interface LibraryCatalog {
  libraries: string[];
  components: { id: string; name: string; description?: string }[];
  textStyles: { id: string; name: string }[];
  paintStyles: { id: string; name: string }[];
  effectStyles: { id: string; name: string }[];
}

type Fetch = typeof fetch;

interface Meta<T> {
  meta: T;
}
interface RawComponent {
  key: string;
  name: string;
  description?: string;
  file_key?: string;
  containing_frame?: { containingComponentSet?: unknown };
}
interface RawStyle {
  key: string;
  name: string;
  style_type: "TEXT" | "FILL" | "EFFECT" | "GRID";
}

const fileOfKey = new Map<string, string>();
const files = new Map<string, { at: number; name: string; catalog: Omit<LibraryCatalog, "libraries"> }>();

async function get<T>(token: string, path: string, fetchImpl: Fetch): Promise<T> {
  const res = await fetchImpl(`${API}${path}`, {
    headers: { "X-Figma-Token": token },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403)
    throw new Error("the Figma token cannot read the library (it needs library_content:read or file_content:read)");
  if (!res.ok) throw new Error(`Figma API error ${res.status}`);
  return (await res.json()) as T;
}

/** The library file a component (set) key comes from. */
async function libraryFile(token: string, key: string, fetchImpl: Fetch): Promise<string | undefined> {
  const known = fileOfKey.get(key);
  if (known) return known;
  for (const kind of ["component_sets", "components"]) {
    try {
      const { meta } = await get<Meta<RawComponent>>(token, `/${kind}/${key}`, fetchImpl);
      if (meta.file_key) {
        fileOfKey.set(key, meta.file_key);
        return meta.file_key;
      }
    } catch (err) {
      if (String(err).includes("token")) throw err;
    }
  }
  return undefined;
}

async function fileCatalog(token: string, fileKey: string, fetchImpl: Fetch) {
  const hit = files.get(fileKey);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const [sets, comps, styles, info] = await Promise.all([
    get<Meta<{ component_sets: RawComponent[] }>>(token, `/files/${fileKey}/component_sets`, fetchImpl),
    get<Meta<{ components: RawComponent[] }>>(token, `/files/${fileKey}/components`, fetchImpl),
    get<Meta<{ styles: RawStyle[] }>>(token, `/files/${fileKey}/styles`, fetchImpl),
    get<{ name?: string }>(token, `/files/${fileKey}?depth=1`, fetchImpl).catch(() => ({ name: undefined })),
  ]);
  const entry = (c: RawComponent) => ({
    id: `lib:${c.key}`,
    name: c.name,
    ...(c.description ? { description: c.description.slice(0, 120) } : {}),
  });
  const style = (type: RawStyle["style_type"]) =>
    styles.meta.styles
      .filter((s) => s.style_type === type)
      .slice(0, MAX_ENTRIES)
      .map((s) => ({ id: `lib:${s.key}`, name: s.name }));
  const value = {
    at: Date.now(),
    name: info.name ?? fileKey,
    catalog: {
      // Sets stand for their variants; components outside a set are listed on their own.
      components: [
        ...sets.meta.component_sets.map(entry),
        ...comps.meta.components.filter((c) => !c.containing_frame?.containingComponentSet).map(entry),
      ].slice(0, MAX_ENTRIES),
      textStyles: style("TEXT"),
      paintStyles: style("FILL"),
      effectStyles: style("EFFECT"),
    },
  };
  files.set(fileKey, value);
  return value;
}

/**
 * The catalog of the libraries behind these component keys (from get_design_context's library
 * components), or null when there are none. Throws with a readable reason when the token cannot read.
 */
export async function libraryCatalog(
  token: string,
  componentKeys: string[],
  fetchImpl: Fetch = fetch,
): Promise<LibraryCatalog | null> {
  const fileKeys = new Set<string>();
  for (const key of componentKeys.slice(0, MAX_KEYS)) {
    const file = await libraryFile(token, key, fetchImpl);
    if (file) fileKeys.add(file);
    if (fileKeys.size >= MAX_FILES) break;
  }
  if (!fileKeys.size) return null;

  const out: LibraryCatalog = { libraries: [], components: [], textStyles: [], paintStyles: [], effectStyles: [] };
  for (const fileKey of fileKeys) {
    const { name, catalog } = await fileCatalog(token, fileKey, fetchImpl);
    out.libraries.push(name);
    out.components.push(...catalog.components);
    out.textStyles.push(...catalog.textStyles);
    out.paintStyles.push(...catalog.paintStyles);
    out.effectStyles.push(...catalog.effectStyles);
  }
  return out;
}

/** Test hook: forget what was cached. */
export function clearLibraryCatalog() {
  fileOfKey.clear();
  files.clear();
}
