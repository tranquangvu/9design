/**
 * Team libraries: the design system most teams keep in a published library, not in each file.
 *
 * - Variables: the libraries the user enabled for this file list their variable collections
 *   (figma.teamLibrary, "teamlibrary" permission); a "$name" that is not local is looked up there and
 *   imported by key, so the design binds to the library variable.
 * - Components: the plugin API cannot list a library's components, so the ones the file already uses
 *   (instances whose main component is remote) are listed. The companion adds the rest from Figma's REST
 *   API when the user gave it a Figma token.
 * - Library components and styles are addressed as "lib:<key>" and imported by key when used.
 */

export const LIB = "lib:";

export interface LibraryVariable {
  name: string;
  key: string;
  type: VariableResolvedDataType;
  library: string;
}

export interface LibraryComponent {
  id: string;
  name: string;
  library?: string;
  properties: Record<string, unknown>;
}

const MAX_VARIABLES = 600;
const MAX_INSTANCES = 3000;
const MAX_COMPONENTS = 80;
/** Library contents change rarely; a few minutes keeps every render from listing them again. */
const TTL_MS = 5 * 60_000;

let variables: { at: number; list: LibraryVariable[] } | null = null;

/** Variables of the libraries enabled for this file (none without the permission or a paid plan). */
export async function libraryVariables(): Promise<LibraryVariable[]> {
  if (variables && Date.now() - variables.at < TTL_MS) return variables.list;
  const list: LibraryVariable[] = [];
  try {
    const collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
    for (const c of collections) {
      for (const v of await figma.teamLibrary.getVariablesInLibraryCollectionAsync(c.key)) {
        list.push({ name: v.name, key: v.key, type: v.resolvedType, library: c.libraryName });
        if (list.length >= MAX_VARIABLES) break;
      }
      if (list.length >= MAX_VARIABLES) break;
    }
  } catch {
    // No teamlibrary access (an older manifest, FigJam, a plan without libraries): local tokens only.
  }
  variables = { at: Date.now(), list };
  return list;
}

const imported = new Map<string, Variable>();

/** A library variable by name (as "$name" in the DSL), imported so it can be bound. */
export async function libraryVariable(name: string, type: VariableResolvedDataType): Promise<Variable | undefined> {
  const wanted = name.trim().toLowerCase();
  const found = (await libraryVariables()).find((v) => v.type === type && v.name.toLowerCase() === wanted);
  if (!found) return undefined;
  const known = imported.get(found.key);
  if (known) return known;
  try {
    const variable = await figma.variables.importVariableByKeyAsync(found.key);
    imported.set(found.key, variable);
    return variable;
  } catch {
    return undefined;
  }
}

/** Main components resolved at once: parallel enough to hide the round trips, small enough not to flood Figma. */
const BATCH = 100;
/**
 * The library components in use, kept briefly: get_design_context is called again and again in one
 * turn, and on a large file resolving thousands of instances takes seconds. A render or an update
 * drops it (forgetLibraryComponentsInUse), since that is how a new library instance arrives.
 */
const IN_USE_TTL_MS = 10_000;
let inUse: { at: number; list: Promise<LibraryComponent[]> } | null = null;

export function forgetLibraryComponentsInUse() {
  inUse = null;
}

/**
 * Library components the file already uses, with their properties, as "lib:<key>" ids. `scan` is the
 * document's instances when the caller already listed them (all pages loaded); otherwise they are listed here.
 */
export function libraryComponentsInUse(scan?: () => InstanceNode[]): Promise<LibraryComponent[]> {
  if (inUse && Date.now() - inUse.at < IN_USE_TTL_MS) return inUse.list;
  const entry = { at: Date.now(), list: findLibraryComponentsInUse(scan) };
  inUse = entry;
  // A failed scan is not kept.
  entry.list.catch(() => {
    if (inUse === entry) inUse = null;
  });
  return entry.list;
}

async function findLibraryComponentsInUse(scan?: () => InstanceNode[]): Promise<LibraryComponent[]> {
  let instances: InstanceNode[];
  if (scan) instances = scan();
  else {
    await figma.loadAllPagesAsync();
    instances = figma.root.findAllWithCriteria({ types: ["INSTANCE"] });
  }
  // Instances inside instances ("I…;…" ids) show the components their outer instance's main already uses.
  instances = instances.filter((i) => !i.id.startsWith("I")).slice(0, MAX_INSTANCES);

  const out = new Map<string, LibraryComponent>();
  const seen = new Set<string>(); // main component ids already looked at
  for (let i = 0; i < instances.length && out.size < MAX_COMPONENTS; i += BATCH) {
    const mains = await Promise.all(
      instances.slice(i, i + BATCH).map((instance) => instance.getMainComponentAsync().catch(() => null)),
    );
    for (const main of mains) {
      if (out.size >= MAX_COMPONENTS) break;
      if (!main || !main.remote || seen.has(main.id)) continue;
      seen.add(main.id);
      const owner = main.parent?.type === "COMPONENT_SET" ? main.parent : main;
      const id = LIB + owner.key;
      if (out.has(id)) continue;
      let properties: Record<string, unknown> = {};
      try {
        properties = Object.fromEntries(
          Object.entries(owner.componentPropertyDefinitions).map(([key, def]) => [
            key,
            def.type === "VARIANT"
              ? { type: def.type, options: def.variantOptions, default: def.defaultValue }
              : { type: def.type, default: def.defaultValue },
          ]),
        );
      } catch {
        // A broken set: listed without properties.
      }
      out.set(id, { id, name: owner.name, properties });
    }
  }
  return [...out.values()];
}

const components = new Map<string, ComponentNode>();

/** The component to instantiate for a "lib:<key>" id: a set's default variant, or the component. */
export async function importLibraryComponent(id: string): Promise<ComponentNode | null> {
  const key = id.slice(LIB.length);
  const known = components.get(key);
  if (known && !known.removed) return known;
  // A key is a set's or a single component's: try the set first.
  const main = await figma
    .importComponentSetByKeyAsync(key)
    .then((set) => set.defaultVariant)
    .catch(() => figma.importComponentByKeyAsync(key))
    .catch(() => null);
  if (main) components.set(key, main);
  return main;
}

const styles = new Map<string, Promise<BaseStyle | null>>();

/**
 * A library style by "lib:<key>" (text, paint or effect), imported once per key: every text layer of a
 * render names its style, and each import is a round trip. A failed import is tried again next time.
 */
export function importLibraryStyle(id: string): Promise<BaseStyle | null> {
  const key = id.slice(LIB.length);
  const known = styles.get(key);
  if (known) return known;
  const style = figma.importStyleByKeyAsync(key).catch(() => null);
  styles.set(key, style);
  void style.then((s) => {
    if (!s && styles.get(key) === style) styles.delete(key);
  });
  return style;
}
