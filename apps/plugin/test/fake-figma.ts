/**
 * A small in-memory Figma plugin API, enough of it to run the canvas code in vitest: the node tree,
 * the properties the renderer writes, plugin data, reactions, bound variables, styles and the async
 * lookups. The Figma sandbox has no test runner, so everything in `src/main` used to be verifiable
 * only by hand in Figma desktop.
 *
 * It models bookkeeping, not Figma's engine: nothing here lays out auto layout, measures text or
 * resolves `fill`/`hug` sizing. Tests assert what the code *wrote* (structure, properties,
 * bindings, interactions), never a size Figma would have computed.
 */

let counter = 0;
const nextId = () => `${++counter}:${counter}`;

export const MIXED = Symbol("figma.mixed") as unknown as symbol;

/** Set by installFakeFigma: nodes made outside it (clones, instances) are registered by id too. */
let registerNode: (node: FakeNode) => void = () => {};

class FakeNode {
  id = nextId();
  name = "Node";
  type = "FRAME";
  parent: FakeNode | null = null;
  removed = false;
  visible = true;
  locked = false;
  opacity = 1;
  blendMode = "PASS_THROUGH";
  rotation = 0;
  x = 0;
  y = 0;
  width = 100;
  height = 100;

  /**
   * The stored x/y accumulated up the tree, with the stored size. This is not Figma's layout — auto
   * layout computes nothing here — only enough for a check that needs a box to exist at all, like
   * contrast, which reads colors and not geometry. Anything that depends on real sizing or on text
   * measurement is checked in Figma desktop.
   */
  get absoluteBoundingBox(): { x: number; y: number; width: number; height: number } {
    let x = this.x;
    let y = this.y;
    for (let p = this.parent; p && p.type !== "PAGE"; p = p.parent) {
      x += p.x;
      y += p.y;
    }
    return { x, y, width: this.width, height: this.height };
  }
  fills: unknown[] = [];
  strokes: unknown[] = [];
  strokeWeight: number | symbol = 1;
  strokeAlign = "INSIDE";
  strokeTopWeight = 1;
  strokeRightWeight = 1;
  strokeBottomWeight = 1;
  strokeLeftWeight = 1;
  dashPattern: number[] = [];
  effects: unknown[] = [];
  effectStyleId = "";
  fillStyleId: string | symbol = "";
  strokeStyleId = "";
  cornerRadius: number | symbol = 0;
  topLeftRadius = 0;
  topRightRadius = 0;
  bottomLeftRadius = 0;
  bottomRightRadius = 0;
  layoutPositioning = "AUTO";
  layoutSizingHorizontal = "FIXED";
  layoutSizingVertical = "FIXED";
  /** Grid auto layout, from the child's side: the cell it was appended at. */
  gridRowAnchorIndex = 0;
  gridColumnAnchorIndex = 0;
  gridRowSpan = 1;
  gridColumnSpan = 1;
  gridChildHorizontalAlign = "AUTO";
  gridChildVerticalAlign = "AUTO";
  layoutGrow = 0;
  layoutAlign = "INHERIT";
  reactions: unknown[] = [];
  boundVariables: Record<string, { type: string; id: string }> = {};
  componentPropertyReferences: Record<string, string> | null = null;
  private data = new Map<string, string>();

  constructor(type: string) {
    this.type = type;
  }

  setPluginData(key: string, value: string) {
    if (value) this.data.set(key, value);
    else this.data.delete(key);
  }
  getPluginData(key: string) {
    return this.data.get(key) ?? "";
  }
  setSharedPluginData(_ns: string, key: string, value: string) {
    this.setPluginData(key, value);
  }
  getSharedPluginData(_ns: string, key: string) {
    return this.getPluginData(key);
  }
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  /** Enough of an export for the screenshot tool: the scale it asked for, as bytes. */
  exportAsync(settings: { constraint?: { value: number } }) {
    return Promise.resolve(new Uint8Array([settings.constraint?.value ?? 1]));
  }
  resizeWithoutConstraints(width: number, height: number) {
    this.resize(width, height);
  }
  rescale(factor: number) {
    this.resize(this.width * factor, this.height * factor);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.removed = true;
    for (const child of this.children) child.remove();
  }
  setReactionsAsync(reactions: unknown[]) {
    this.reactions = reactions;
    return Promise.resolve();
  }
  setBoundVariable(field: string, variable: { id: string } | null) {
    if (variable) this.boundVariables[field] = { type: "VARIABLE_ALIAS", id: variable.id };
    else delete this.boundVariables[field];
  }
  setExplicitVariableModeForCollection() {}

  /** A deep copy with new ids, placed right after the original in its parent, as Figma does. */
  clone(): this {
    const copy = this.copy();
    const parent = this.parent as FakeContainer | null;
    if (parent) parent.insertChild(parent.children.indexOf(this) + 1, copy);
    return copy;
  }
  private copy(): this {
    const Ctor = this.constructor as new (type: string) => this;
    const copy = new Ctor(this.type);
    const kids = this.children;
    for (const [key, value] of Object.entries(this)) {
      if (key === "id" || key === "parent") continue;
      (copy as Record<string, unknown>)[key] = value instanceof Map ? new Map(value) : structuredCopy(value);
    }
    registerNode(copy);
    for (const child of kids) (copy as unknown as FakeContainer).appendChild(child.copy());
    return copy;
  }

  /** Containers override this; a leaf has no children, so `"children" in node` stays false for them. */
  get children(): FakeNode[] {
    return [];
  }
  set children(_value: FakeNode[]) {}
}

class FakeContainer extends FakeNode {
  #children: FakeNode[] = [];
  layoutMode = "NONE";
  layoutWrap = "NO_WRAP";
  itemSpacing = 0;
  counterAxisSpacing: number | null = null;
  primaryAxisAlignItems = "MIN";
  counterAxisAlignItems = "MIN";
  primaryAxisSizingMode = "FIXED";
  counterAxisSizingMode = "FIXED";
  paddingTop = 0;
  paddingRight = 0;
  paddingBottom = 0;
  paddingLeft = 0;
  clipsContent = true;
  strokesIncludedInLayout = false;
  overflowDirection = "NONE";
  numberOfFixedChildren = 0;
  itemReverseZIndex = false;
  gridStyleId = "";
  /** Grid auto layout, from the frame's side. Tracks are objects the caller mutates, as in Figma. */
  gridAutoTracks = "NONE";
  gridItemsPositioning = "MANUAL";
  gridRowGap = 0;
  gridColumnGap = 0;
  #gridRowSizes: { type: string; value?: number }[] = [{ type: "FLEX" }];
  #gridColumnSizes: { type: string; value?: number }[] = [{ type: "FLEX" }];

  get gridRowCount() {
    return this.#gridRowSizes.length;
  }
  set gridRowCount(count: number) {
    if (count < 1) throw new Error("gridRowCount must be at least 1");
    if (this.gridAutoTracks === "ROWS") throw new Error("gridRowCount is managed automatically");
    const occupied = Math.max(0, ...this.children.map((c) => c.gridRowAnchorIndex + c.gridRowSpan));
    if (count < occupied) throw new Error("Cannot remove rows that hold children");
    this.#gridRowSizes = resizeTracks(this.#gridRowSizes, count);
  }
  get gridColumnCount() {
    return this.#gridColumnSizes.length;
  }
  set gridColumnCount(count: number) {
    if (count < 1) throw new Error("gridColumnCount must be at least 1");
    const occupied = Math.max(0, ...this.children.map((c) => c.gridColumnAnchorIndex + c.gridColumnSpan));
    if (count < occupied) throw new Error("Cannot remove columns that hold children");
    this.#gridColumnSizes = resizeTracks(this.#gridColumnSizes, count);
  }
  get gridRowSizes() {
    return this.#gridRowSizes;
  }
  get gridColumnSizes() {
    return this.#gridColumnSizes;
  }

  appendChildAt(child: FakeNode, rowIndex: number, columnIndex: number) {
    if (this.layoutMode !== "GRID") throw new Error("appendChildAt needs a grid frame");
    if (rowIndex < 0 || rowIndex >= this.gridRowCount || columnIndex < 0 || columnIndex >= this.gridColumnCount)
      throw new Error(`Cell ${rowIndex},${columnIndex} is outside the grid`);
    const clash = this.children.find(
      (c) =>
        rowIndex < c.gridRowAnchorIndex + c.gridRowSpan &&
        c.gridRowAnchorIndex <= rowIndex &&
        columnIndex < c.gridColumnAnchorIndex + c.gridColumnSpan &&
        c.gridColumnAnchorIndex <= columnIndex,
    );
    if (clash) throw new Error(`Cell ${rowIndex},${columnIndex} is taken by "${clash.name}"`);
    this.appendChild(child);
    child.gridRowAnchorIndex = rowIndex;
    child.gridColumnAnchorIndex = columnIndex;
  }

  override get children(): FakeNode[] {
    return this.#children;
  }
  override set children(value: FakeNode[]) {
    this.#children = value;
  }

  appendChild(child: FakeNode) {
    this.insertChild(this.#children.length, child);
  }
  insertChild(index: number, child: FakeNode) {
    if (child.parent) child.parent.children = child.parent.children.filter((c) => c !== child);
    this.#children.splice(Math.max(0, Math.min(index, this.#children.length)), 0, child);
    child.parent = this;
  }
  findAll(predicate: (node: FakeNode) => boolean): FakeNode[] {
    const out: FakeNode[] = [];
    for (const child of this.#children) {
      if (predicate(child)) out.push(child);
      if ("findAll" in child) out.push(...(child as FakeContainer).findAll(predicate));
    }
    return out;
  }
  findOne(predicate: (node: FakeNode) => boolean): FakeNode | null {
    return this.findAll(predicate)[0] ?? null;
  }
  findAllWithCriteria({ types }: { types?: string[] }): FakeNode[] {
    return this.findAll((n) => !types || types.includes(n.type));
  }
  setGridStyleIdAsync(id: string) {
    this.gridStyleId = id;
    return Promise.resolve();
  }
}

/** Plain data (paints, bound variables) copied; nodes and functions shared, as a clone's references are. */
function structuredCopy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(structuredCopy);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, structuredCopy(v)]));
  return value;
}

/** Each instance's main component, for mirroring nested instances. */
const mainOf = new WeakMap<FakeNode, { main: FakeComponent }>();

/**
 * A main component (`figma.createComponent`): it makes instances and lists them. An instance is a
 * plain frame of type INSTANCE that knows its main component and can be swapped to another.
 */
class FakeComponent extends FakeContainer {
  instances: FakeContainer[] = [];
  componentPropertyDefinitions: Record<string, unknown> = {};
  remote = false;
  key = "";
  createInstance() {
    const instance = new FakeContainer("INSTANCE");
    instance.name = this.name;
    registerNode(instance);
    const state = { main: this as FakeComponent };
    this.instances.push(instance);
    mainOf.set(instance, state);
    // The instance mirrors the component's layers; nested instances stay instances of their own components.
    const mirror = (node: FakeNode): FakeNode => {
      const nested = mainOf.get(node);
      if (nested) return nested.main.createInstance();
      // A leaf's copy lands beside the original; appending it to the instance moves it there.
      if (!(node instanceof FakeContainer)) return node.clone();
      const box = new FakeContainer(node.type);
      box.name = node.name;
      registerNode(box);
      for (const child of node.children) box.appendChild(mirror(child));
      return box;
    };
    for (const child of this.children) instance.appendChild(mirror(child));
    Object.assign(instance, {
      getMainComponentAsync: () => Promise.resolve(state.main),
      swapComponent: (next: FakeComponent) => {
        state.main.instances = state.main.instances.filter((i) => i !== instance);
        state.main = next;
        next.instances.push(instance);
      },
    });
    return instance;
  }
  getInstancesAsync() {
    return Promise.resolve(this.instances.filter((i) => !i.removed));
  }
}

/** Figma adds flexible tracks when a grid grows and drops them from the end when it shrinks. */
function resizeTracks(tracks: { type: string; value?: number }[], count: number) {
  const out = tracks.slice(0, count);
  while (out.length < count) out.push({ type: "FLEX" });
  return out;
}

class FakeText extends FakeNode {
  characters = "";
  fontName: unknown = { family: "Inter", style: "Regular" };
  fontSize: number | symbol = 16;
  fontWeight: number | symbol = 400;
  lineHeight: unknown = { unit: "AUTO" };
  letterSpacing: unknown = { value: 0, unit: "PIXELS" };
  textAlignHorizontal = "LEFT";
  textAlignVertical = "TOP";
  textAutoResize = "WIDTH_AND_HEIGHT";
  textCase: string | symbol = "ORIGINAL";
  textDecoration: string | symbol = "NONE";
  textTruncation = "DISABLED";
  maxLines: number | null = null;
  paragraphSpacing = 0;
  textStyleId: string | symbol = "";
  hyperlink: unknown = null;

  constructor() {
    super("TEXT");
  }

  getRangeAllFontNames() {
    return [this.fontName];
  }
  getRangeFontName() {
    return this.fontName;
  }
  setRangeFontName() {}
  setRangeFontSize() {}
  /** Per-character overrides, so a span set by the renderer comes back as its own styled segment. */
  private overrides = new Map<number, { fills?: unknown; textDecoration?: string }>();
  private override(start: number, end: number, patch: { fills?: unknown; textDecoration?: string }) {
    for (let i = Math.max(0, start); i < Math.min(end, this.characters.length); i++)
      this.overrides.set(i, { ...this.overrides.get(i), ...patch });
  }
  setRangeFills(start: number, end: number, fills: unknown) {
    this.override(start, end, { fills });
  }
  setRangeFillStyleId() {}
  setRangeTextDecoration(start: number, end: number, textDecoration: string) {
    this.override(start, end, { textDecoration });
  }
  setRangeTextCase() {}
  setRangeLetterSpacing() {}
  setRangeBoundVariable() {}
  getRangeFills() {
    return this.fills;
  }
  getStyledTextSegments() {
    const base = {
      fontName: this.fontName,
      fontSize: this.fontSize,
      fontWeight: 400,
      fills: this.fills,
      textDecoration: this.textDecoration,
      textCase: this.textCase,
      letterSpacing: this.letterSpacing,
      lineHeight: this.lineHeight,
      fillStyleId: this.fillStyleId,
      textStyleId: this.textStyleId,
    };
    if (!this.overrides.size || !this.characters.length)
      return [{ ...base, characters: this.characters, start: 0, end: this.characters.length }];
    // One segment per run of characters that share their overrides, the way Figma reports spans.
    const segments: (typeof base & { characters: string; start: number; end: number })[] = [];
    for (let i = 0; i < this.characters.length; i++) {
      const style = { ...base, ...this.overrides.get(i) };
      const last = segments.at(-1);
      if (last && last.fills === style.fills && last.textDecoration === style.textDecoration) {
        last.end = i + 1;
        last.characters = this.characters.slice(last.start, i + 1);
      } else segments.push({ ...style, characters: this.characters[i]!, start: i, end: i + 1 });
    }
    return segments;
  }
  setTextStyleIdAsync(id: string) {
    this.textStyleId = id;
    return Promise.resolve();
  }
}

class FakePage extends FakeContainer {
  selection: FakeNode[] = [];
  constructor(name = "Page 1") {
    super("PAGE");
    this.name = name;
  }
  loadAsync() {
    return Promise.resolve();
  }
}

interface FakeVariable {
  id: string;
  name: string;
  resolvedType: string;
  variableCollectionId: string;
  scopes: string[];
  valuesByMode: Record<string, unknown>;
  setValueForMode(modeId: string, value: unknown): void;
  setVariableCodeSyntax?(): void;
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
  remove(): void;
}

interface FakeCollection {
  id: string;
  name: string;
  modes: { modeId: string; name: string }[];
  defaultModeId: string;
  variableIds: string[];
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
  addMode(name: string): string;
  renameMode(modeId: string, name: string): void;
  remove(): void;
}

export interface FakeFigma {
  /** Every node ever created, by id. */
  nodes: Map<string, FakeNode>;
  page: FakePage;
  frame(name: string, children?: FakeNode[]): FakeContainer;
  text(name: string, characters: string): FakeText;
  /** A vector, as an icon in a control: what the accessibility checks look for. */
  vector(name: string, fill?: { r: number; g: number; b: number }): FakeNode;
  variable(name: string, type?: string): FakeVariable;
  collection(name: string): FakeCollection;
  textStyle(name: string): {
    id: string;
    name: string;
    fontName: unknown;
    setPluginData(key: string, value: string): void;
  };
  gridStyle(name: string): { id: string; name: string };
  /** Modes a collection may have, as on Figma's plans (the Free plan allows 1); reset lifts it. */
  limitModes(count: number): void;
  reset(): void;
}

/** Installs the fake as the global `figma` and returns handles for building a canvas in a test. */
export function installFakeFigma(): FakeFigma {
  const nodes = new Map<string, FakeNode>();
  const register = <T extends FakeNode>(node: T): T => {
    nodes.set(node.id, node);
    return node;
  };

  registerNode = register;
  const page = register(new FakePage()) as FakePage;
  const pages: FakePage[] = [page];
  /** Figma puts every node it creates on the current page until something re-parents it. */
  const spawn = <T extends FakeNode>(node: T): T => {
    page.appendChild(register(node));
    return node;
  };
  const collections: FakeCollection[] = [];
  let modeLimit = Infinity;
  const variables: FakeVariable[] = [];
  const textStyles: { id: string; name: string; fontName: unknown; getPluginData?: (key: string) => string }[] = [];
  const paintStyles: { id: string; name: string; paints: unknown[] }[] = [];
  const effectStyles: { id: string; name: string; effects: unknown[] }[] = [];
  const gridStyles: { id: string; name: string; layoutGrids?: unknown[] }[] = [];

  /** A local style: a name, a description and plugin data, which is how the design system marks its own. */
  const makeStyle = <T extends object>(kind: string, list: { id: string }[], extra: T) => {
    const data = new Map<string, string>();
    const style = {
      id: `S:${kind}-${list.length + 1}`,
      name: "",
      description: "",
      getPluginData: (key: string) => data.get(key) ?? "",
      setPluginData: (key: string, value: string) => void data.set(key, value),
      ...extra,
    };
    list.push(style);
    return style;
  };
  const storage = new Map<string, unknown>();

  const styleById = (id: string) =>
    [...textStyles, ...paintStyles, ...effectStyles, ...gridStyles].find((s) => s.id === id) ?? null;

  const makeCollection = (name: string): FakeCollection => {
    const data = new Map<string, string>();
    const collection: FakeCollection = {
      id: `VariableCollectionId:${nextId()}`,
      name,
      modes: [{ modeId: "mode-1", name: "Mode 1" }],
      defaultModeId: "mode-1",
      variableIds: [],
      getPluginData: (key) => data.get(key) ?? "",
      setPluginData: (key, value) => void data.set(key, value),
      addMode(modeName) {
        // Figma's own wording, from a file on the Free plan.
        if (this.modes.length >= modeLimit) throw new Error(`in addMode: Limited to ${modeLimit} modes only`);
        const modeId = `mode-${this.modes.length + 1}`;
        this.modes.push({ modeId, name: modeName });
        return modeId;
      },
      renameMode(modeId, modeName) {
        const mode = this.modes.find((m) => m.modeId === modeId);
        if (mode) mode.name = modeName;
      },
      remove() {
        collections.splice(collections.indexOf(collection), 1);
      },
    };
    collections.push(collection);
    return collection;
  };

  const makeVariable = (name: string, collection: FakeCollection, type: string): FakeVariable => {
    const data = new Map<string, string>();
    let scopes: string[] = ["ALL_SCOPES"];
    const variable: FakeVariable = {
      id: `VariableID:${nextId()}`,
      name,
      resolvedType: type,
      variableCollectionId: collection.id,
      // Figma refuses an empty scope list on a BOOLEAN ("Invalid scope for this variable type");
      // FLOAT and STRING take it. Measured in Figma desktop, after it cost `prototype` its variables.
      get scopes() {
        return scopes;
      },
      set scopes(next: string[]) {
        if (!next.length && type === "BOOLEAN") throw new Error("in set_scopes: Invalid scope for this variable type");
        scopes = next;
      },
      valuesByMode: {},
      setValueForMode(modeId, value) {
        this.valuesByMode[modeId] = value;
      },
      setVariableCodeSyntax: () => {},
      getPluginData: (key) => data.get(key) ?? "",
      setPluginData: (key, value) => void data.set(key, value),
      remove() {
        variables.splice(variables.indexOf(variable), 1);
      },
    };
    collection.variableIds.push(variable.id);
    variables.push(variable);
    return variable;
  };

  const figma = {
    mixed: MIXED,
    editorType: "figma",
    fileKey: "test-file",
    root: {
      id: "0:0",
      name: "Test file",
      type: "DOCUMENT",
      children: pages,
      getPluginData: () => "",
      setPluginData: () => {},
      getSharedPluginData: () => "",
      setSharedPluginData: () => {},
      findAllWithCriteria: ({ types }: { types?: string[] }) =>
        pages.flatMap((p) => p.findAll((n) => !types || types.includes(n.type))),
    },
    get currentPage() {
      return page;
    },
    setCurrentPageAsync: () => Promise.resolve(),
    loadAllPagesAsync: () => Promise.resolve(),
    viewport: { center: { x: 0, y: 0 }, zoom: 1, scrollAndZoomIntoView: () => {} },
    notify: () => ({ cancel: () => {} }),
    on: () => {},
    off: () => {},
    closePlugin: () => {},
    triggerUndo: () => {},
    commitUndo: () => {},
    ui: { postMessage: () => {}, resize: () => {}, onmessage: null },
    clientStorage: {
      getAsync: (key: string) => Promise.resolve(storage.get(key)),
      setAsync: (key: string, value: unknown) => Promise.resolve(void storage.set(key, value)),
    },

    createFrame: () => spawn(new FakeContainer("FRAME")),
    createComponent: () => spawn(new FakeComponent("COMPONENT")),
    createText: () => spawn(new FakeText()),
    createRectangle: () => spawn(new FakeNode("RECTANGLE")),
    createEllipse: () => spawn(new FakeNode("ELLIPSE")),
    createLine: () => spawn(new FakeNode("LINE")),
    createVector: () => spawn(new FakeNode("VECTOR")),
    createSection: () => spawn(new FakeContainer("SECTION")),
    createSticky: () => spawn(new FakeText()),
    createShapeWithText: () => spawn(new FakeContainer("SHAPE_WITH_TEXT")),
    createConnector: () => spawn(new FakeNode("CONNECTOR")),
    createSlide: () => spawn(new FakeContainer("SLIDE")),
    createPage: () => {
      const created = register(new FakePage(`Page ${pages.length + 1}`)) as FakePage;
      pages.push(created);
      return created;
    },
    createImage: (bytes: Uint8Array) => ({ hash: `image-${bytes.length}-${nextId()}` }),
    createImageAsync: () =>
      Promise.resolve({ hash: `image-${nextId()}`, getSizeAsync: () => ({ width: 1, height: 1 }) }),
    createNodeFromSvg: (markup: string) => {
      if (!markup.includes("<svg")) throw new Error("not an svg");
      return spawn(new FakeContainer("FRAME"));
    },
    createComponentFromNode: (node: FakeNode) => {
      const component = register(new FakeComponent("COMPONENT"));
      component.name = node.name;
      const parent = node.parent as FakeContainer | null;
      if (parent) parent.insertChild(parent.children.indexOf(node), component);
      for (const child of [...node.children]) component.appendChild(child);
      // The frame's paints come across, but a variable-bound paint comes back fully opaque, as in Figma
      // (a "$destructive/10" Button variant turned solid red in a real file).
      const opaque = (paints: unknown[]) =>
        paints.map((p) =>
          (p as { boundVariables?: { color?: unknown } }).boundVariables?.color ? { ...(p as object), opacity: 1 } : p,
        );
      // The frame's auto layout comes across as it is.
      const layout = node as unknown as Record<string, unknown>;
      for (const key of [
        "layoutMode",
        "primaryAxisAlignItems",
        "counterAxisAlignItems",
        "itemSpacing",
        "paddingTop",
        "paddingRight",
        "paddingBottom",
        "paddingLeft",
      ])
        if (key in layout) (component as unknown as Record<string, unknown>)[key] = layout[key];
      Object.assign(component, {
        width: node.width,
        height: node.height,
        fills: opaque(node.fills),
        strokes: opaque(node.strokes),
        componentPropertyDefinitions: {},
      });
      node.remove();
      return component;
    },
    combineAsVariants: (components: FakeNode[], parent: FakeContainer, index?: number) => {
      const set = register(new FakeContainer("COMPONENT_SET"));
      if (index === undefined) parent.appendChild(set);
      else parent.insertChild(index, set);
      for (const c of components) set.appendChild(c);
      // Real sets always have the map, empty until a property is added; the renderer reads it.
      Object.assign(set, { componentPropertyDefinitions: {} });
      return set;
    },
    group: (children: FakeNode[], parent: FakeContainer) => {
      const group = register(new FakeContainer("GROUP"));
      parent.appendChild(group);
      for (const c of children) group.appendChild(c);
      return group;
    },

    getNodeByIdAsync: (id: string) => {
      const node = nodes.get(id);
      return Promise.resolve(node && !node.removed ? node : null);
    },
    getStyleByIdAsync: (id: string) => Promise.resolve(styleById(id)),
    // Figma Motion (Beta): enough of it for get_design_context to list the presets.
    motion: {
      figmaAnimationStyles: () => [
        { name: "motion.preset_name.opacity", description: "Fades in or out.", props: { opacityVisible: "boolean" } },
        { name: "motion.preset_name.scale", description: "Scales in or out.", props: { scaleVisible: "boolean" } },
      ],
    },
    base64Encode: (bytes: Uint8Array) => Array.from(bytes).join(","),
    getLocalTextStylesAsync: () => Promise.resolve(textStyles),
    getLocalPaintStylesAsync: () => Promise.resolve(paintStyles),
    getLocalEffectStylesAsync: () => Promise.resolve(effectStyles),
    getLocalGridStylesAsync: () => Promise.resolve(gridStyles),
    createTextStyle: () =>
      makeStyle("text", textStyles, {
        fontName: { family: "Inter", style: "Regular" },
        fontSize: 14,
        lineHeight: { unit: "PIXELS", value: 20 },
        letterSpacing: { unit: "PIXELS", value: 0 },
        textCase: "ORIGINAL",
        boundVariables: {} as Record<string, unknown>,
        setBoundVariable(field: string, value: unknown) {
          (this.boundVariables as Record<string, unknown>)[field] = value;
        },
      }),
    createEffectStyle: () => makeStyle("effect", effectStyles, { effects: [] as unknown[] }),
    createGridStyle: () => makeStyle("grid", gridStyles, { layoutGrids: [] as unknown[] }),
    loadFontAsync: () => Promise.resolve(),
    listAvailableFontsAsync: () =>
      Promise.resolve(
        ["Regular", "Medium", "Semi Bold", "Bold", "Italic"].map((style) => ({ fontName: { family: "Inter", style } })),
      ),

    variables: {
      createVariableCollection: makeCollection,
      createVariable: (name: string, collection: FakeCollection, type: string) => makeVariable(name, collection, type),
      getLocalVariablesAsync: (type?: string) =>
        Promise.resolve(type ? variables.filter((v) => v.resolvedType === type) : variables),
      getLocalVariableCollectionsAsync: () => Promise.resolve(collections),
      getVariableByIdAsync: (id: string) => Promise.resolve(variables.find((v) => v.id === id) ?? null),
      getVariableCollectionByIdAsync: (id: string) => Promise.resolve(collections.find((c) => c.id === id) ?? null),
      importVariableByKeyAsync: () => Promise.reject(new Error("no team library in tests")),
      setBoundVariableForPaint: (paint: object, _field: string, variable: { id: string } | null) => ({
        ...paint,
        boundVariables: variable ? { color: { type: "VARIABLE_ALIAS", id: variable.id } } : {},
      }),
    },
    teamLibrary: {
      getAvailableLibraryVariableCollectionsAsync: () => Promise.resolve([]),
      getVariablesInLibraryCollectionAsync: () => Promise.resolve([]),
    },
    importComponentByKeyAsync: () => Promise.reject(new Error("no team library in tests")),
    importStyleByKeyAsync: () => Promise.reject(new Error("no team library in tests")),
    base64Decode: (value: string) => Uint8Array.from(Buffer.from(value, "base64")),
  };

  (globalThis as unknown as { figma: unknown }).figma = figma;

  const handle: FakeFigma = {
    nodes,
    page,
    frame(name, children = []) {
      const frame = register(new FakeContainer("FRAME"));
      frame.name = name;
      page.appendChild(frame);
      for (const child of children) frame.appendChild(child);
      return frame;
    },
    text(name, characters) {
      const node = register(new FakeText());
      node.name = name;
      node.characters = characters;
      return node;
    },
    vector(name, fill = { r: 0, g: 0, b: 0 }) {
      const node = register(new FakeNode());
      node.type = "VECTOR";
      node.name = name;
      Object.assign(node, { fills: [{ type: "SOLID", color: fill }], width: 16, height: 16 });
      return node;
    },
    variable(name, type = "FLOAT") {
      const collection = collections[0] ?? makeCollection("Theme");
      return makeVariable(name, collection, type);
    },
    collection: makeCollection,
    textStyle(name) {
      const data = new Map<string, string>();
      const style = {
        id: `S:text-${textStyles.length + 1}`,
        name,
        fontName: { family: "Inter", style: "Regular" },
        fontSize: 14,
        lineHeight: { unit: "PIXELS", value: 20 },
        getPluginData: (key: string) => data.get(key) ?? "",
        setPluginData: (key: string, value: string) => void data.set(key, value),
      };
      textStyles.push(style);
      return style;
    },
    gridStyle(name) {
      const style = makeStyle("grid", gridStyles, { layoutGrids: [] as unknown[] });
      style.name = name;
      return style;
    },
    limitModes(count) {
      modeLimit = count;
    },
    reset() {
      modeLimit = Infinity;
      page.children = [];
      page.selection = [];
      nodes.clear();
      nodes.set(page.id, page);
      collections.length = 0;
      variables.length = 0;
      textStyles.length = 0;
      effectStyles.length = 0;
      gridStyles.length = 0;
    },
  };
  return handle;
}

/** A node as the tests read it back (the fake's classes are structural, not Figma's). */
export type Fake = FakeNode & FakeContainer & FakeText;
