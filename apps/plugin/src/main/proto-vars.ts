import type { PrototypeInput } from "@9design/shared";

/**
 * Prototype logic with Figma variables: state (a cart count, a logged-in flag, the selected plan)
 * that interactions change and check, and layers that follow it (a badge shows the count, a panel
 * is visible while a flag is on). Variables live in a "Prototype" collection that 9design owns;
 * a name the file already has (any collection) is used as it is.
 */

type Interaction = PrototypeInput["interactions"][number];
type VariableSet = NonNullable<Interaction["set"]>[number];
type Condition = NonNullable<Interaction["if"]>;

const COLLECTION = "Prototype";
const TYPES = { boolean: "BOOLEAN", number: "FLOAT", string: "STRING" } as const;
const OPS: Record<Condition["op"], ExpressionFunction> = {
  "==": "EQUALS",
  "!=": "NOT_EQUAL",
  ">": "GREATER_THAN",
  "<": "LESS_THAN",
  ">=": "GREATER_THAN_OR_EQUAL",
  "<=": "LESS_THAN_OR_EQUAL",
};

export class PrototypeVariables {
  private byName = new Map<string, Variable>();
  private loaded = false;

  constructor(private warnings: string[]) {}

  /** Creates (or resets the starting value of) the declared variables. */
  async declare(list: NonNullable<PrototypeInput["variables"]>) {
    if (!list.length) return;
    await this.load();
    const collection = await this.collection();
    for (const v of list) {
      const type = TYPES[v.type];
      let variable = this.byName.get(v.name.toLowerCase());
      if (variable && variable.resolvedType !== type) {
        this.warnings.push(`Variable "${v.name}" exists as ${variable.resolvedType}; kept it.`);
        continue;
      }
      if (!variable) {
        variable = figma.variables.createVariable(v.name, collection, type);
        hideFromPickers(variable, this.warnings);
        this.byName.set(v.name.toLowerCase(), variable);
      }
      const value = coerce(v.value, type);
      if (value === undefined) {
        this.warnings.push(`Variable "${v.name}": ${JSON.stringify(v.value)} is not a ${v.type}.`);
        continue;
      }
      if (variable.variableCollectionId === collection.id) variable.setValueForMode(collection.defaultModeId, value);
    }
  }

  async get(name: string): Promise<Variable> {
    await this.load();
    const v = this.byName.get(name.trim().toLowerCase());
    if (!v) throw new Error(`no variable "${name}" (declare it in variables)`);
    return v;
  }

  /** A layer that follows a variable: a text shows it, a layer is visible while it is true. */
  async bind(b: NonNullable<PrototypeInput["bind"]>[number]) {
    const node = await figma.getNodeByIdAsync(b.nodeId);
    if (!node || !("setBoundVariable" in node)) throw new Error(`${b.nodeId} cannot follow a variable`);
    const v = await this.get(b.variable);
    if (b.property === "text") {
      if (node.type !== "TEXT") throw new Error(`${node.name} is not a text layer`);
      await figma.loadFontAsync(node.fontName === figma.mixed ? { family: "Inter", style: "Regular" } : node.fontName);
      node.setBoundVariable("characters", v);
    } else {
      if (v.resolvedType !== "BOOLEAN") throw new Error(`visible needs a boolean variable, "${v.name}" is not`);
      (node as SceneNode).setBoundVariable("visible", v);
    }
  }

  /** SET_VARIABLE actions for an interaction's changes. */
  async sets(list: VariableSet[] | undefined): Promise<Action[]> {
    const out: Action[] = [];
    for (const s of list ?? []) {
      const v = await this.get(s.variable);
      let value: VariableData;
      if (s.toggle) {
        if (v.resolvedType !== "BOOLEAN") throw new Error(`toggle needs a boolean, "${v.name}" is not`);
        value = expression("NOT", "BOOLEAN", [alias(v)]);
      } else if (s.add !== undefined) {
        if (v.resolvedType !== "FLOAT") throw new Error(`add needs a number, "${v.name}" is not`);
        value = expression("ADDITION", "FLOAT", [alias(v), literal(s.add, "FLOAT")]);
      } else if (s.to !== undefined) {
        const coerced = coerce(s.to, v.resolvedType);
        if (coerced === undefined) throw new Error(`"${v.name}" cannot be set to ${JSON.stringify(s.to)}`);
        value = literal(coerced, v.resolvedType);
      } else throw new Error(`set "${s.variable}" needs to, add or toggle`);
      out.push({ type: "SET_VARIABLE", variableId: v.id, variableValue: value });
    }
    return out;
  }

  /** The condition of a conditional interaction, as a Figma expression. */
  async condition(c: Condition): Promise<VariableData> {
    const v = await this.get(c.variable);
    const value = coerce(c.value, v.resolvedType);
    if (value === undefined) throw new Error(`"${v.name}" cannot be compared with ${JSON.stringify(c.value)}`);
    return expression(OPS[c.op], "BOOLEAN", [alias(v), literal(value, v.resolvedType)]);
  }

  /** Switches a variable mode in the prototype: the first collection that has a mode of that name. */
  async mode(name: string): Promise<Action> {
    const wanted = name.trim().toLowerCase();
    for (const c of await figma.variables.getLocalVariableCollectionsAsync()) {
      const mode = c.modes.find((m) => m.name.toLowerCase() === wanted);
      if (mode) return { type: "SET_VARIABLE_MODE", variableCollectionId: c.id, variableModeId: mode.modeId };
    }
    throw new Error(`no variable mode "${name}" in this file`);
  }

  private async load() {
    if (this.loaded) return;
    this.loaded = true;
    for (const v of await figma.variables.getLocalVariablesAsync()) {
      if (v.resolvedType === "COLOR") continue;
      // The Prototype collection wins over a same-named token elsewhere.
      const key = v.name.toLowerCase();
      if (!this.byName.has(key) || (await this.isPrototype(v))) this.byName.set(key, v);
    }
  }

  private prototypeCollection?: VariableCollection;

  private async isPrototype(v: Variable) {
    const c = await this.findCollection();
    return !!c && v.variableCollectionId === c.id;
  }

  private async findCollection(): Promise<VariableCollection | undefined> {
    if (this.prototypeCollection) return this.prototypeCollection;
    const found = (await figma.variables.getLocalVariableCollectionsAsync()).find(
      (c) => c.name === COLLECTION && c.getPluginData("owner") === "9design",
    );
    if (found) this.prototypeCollection = found;
    return found;
  }

  private async collection(): Promise<VariableCollection> {
    const found = await this.findCollection();
    if (found) return found;
    const created = figma.variables.createVariableCollection(COLLECTION);
    created.setPluginData("owner", "9design");
    this.prototypeCollection = created;
    return created;
  }
}

/**
 * State, not a design token: keep it out of the property pickers. An empty scope list hides a
 * variable everywhere, but Figma refuses it for BOOLEAN ("in set_scopes: Invalid scope for this
 * variable type"; FLOAT and STRING take it, measured in Figma desktop), and that threw before the
 * variable was usable, so `prototype` lost every variable and every interaction that read one.
 * ALL_SCOPES is the fallback: shown in the pickers, which costs nothing but tidiness.
 */
function hideFromPickers(variable: Variable, warnings: string[]) {
  for (const scopes of [[], ["ALL_SCOPES"]] as VariableScope[][]) {
    try {
      variable.scopes = scopes;
      return;
    } catch {
      // The next candidate, else Figma's own default.
    }
  }
  warnings.push(`Variable "${variable.name}" is shown in the variable pickers: Figma refused its scopes.`);
}

function coerce(value: boolean | number | string, type: VariableResolvedDataType): VariableValue | undefined {
  if (type === "BOOLEAN")
    return typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : undefined;
  if (type === "FLOAT") {
    const n = typeof value === "number" ? value : Number(value);
    return typeof value !== "boolean" && Number.isFinite(n) ? n : undefined;
  }
  if (type === "STRING") return String(value);
  return undefined;
}

const alias = (v: Variable): VariableData => ({
  type: "VARIABLE_ALIAS",
  resolvedType: v.resolvedType,
  value: { type: "VARIABLE_ALIAS", id: v.id },
});

const literal = (value: VariableValue, type: VariableResolvedDataType): VariableData => ({
  type: type as VariableDataType,
  resolvedType: type,
  value,
});

const expression = (fn: ExpressionFunction, type: VariableResolvedDataType, args: VariableData[]): VariableData => ({
  type: "EXPRESSION",
  resolvedType: type,
  value: { expressionFunction: fn, expressionArguments: args },
});
