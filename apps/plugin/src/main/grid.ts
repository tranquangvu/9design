import type { DslNode } from "@9design/shared";
import type { Ctx, Props } from "./props";

/**
 * Grid auto layout (`layout: "grid"`), Figma's own CSS-grid mode.
 *
 * Figma places grid children by cell, so every child's cell is worked out here
 * before anything is created: an explicit `row`/`column` wins, and the rest take
 * the next free cell row by row, the way CSS auto-placement does. The row count
 * follows from those cells, as it does in CSS.
 *
 * Track types are applied after the frame is sized (`applyGridTracks`): Figma
 * refuses a flexible track on an axis that hugs its content, so the frame has to
 * know its own sizing first.
 */

export interface GridCell {
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
}

export interface GridPlan {
  columns: number;
  rows: number;
  /** DSL id → the cell that child lands in. */
  cells: Map<string, GridCell>;
}

const DEFAULT_COLUMNS = 2;
const MAX_CELLS = 5000;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** The cells of every grid frame in a render, by the frame's DSL id. */
export function planGrids(nodes: DslNode[]): Map<string, GridPlan> {
  const plans = new Map<string, GridPlan>();
  const kids = new Map<string, DslNode[]>();
  for (const n of nodes) {
    if (!n.parent) continue;
    const list = kids.get(n.parent);
    if (list) list.push(n);
    else kids.set(n.parent, [n]);
  }
  for (const n of nodes) {
    if (n.type !== "frame" || n.layout !== "grid") continue;
    plans.set(n.id, planGrid(n.columns, kids.get(n.id) ?? []));
  }
  return plans;
}

function planGrid(columnCount: number | undefined, children: DslNode[]): GridPlan {
  const columns = clamp(columnCount ?? DEFAULT_COLUMNS, 1, 50);
  const taken = new Set<string>();
  const cells = new Map<string, GridCell>();
  const free = (row: number, column: number, rowSpan: number, columnSpan: number) => {
    for (let r = row; r < row + rowSpan; r++)
      for (let c = column; c < column + columnSpan; c++) if (taken.has(`${r}:${c}`)) return false;
    return true;
  };
  const mark = (row: number, column: number, rowSpan: number, columnSpan: number) => {
    for (let r = row; r < row + rowSpan; r++) for (let c = column; c < column + columnSpan; c++) taken.add(`${r}:${c}`);
  };

  // Where auto-placed children carry on from, as a cell index (row * columns + column).
  let cursor = 0;
  let rows = 1;
  for (const k of children) {
    // An absolute child is not in the grid at all: it sits on top, placed by x/y.
    if (k.position === "absolute") continue;
    const columnSpan = clamp(k.columnSpan ?? 1, 1, columns);
    const rowSpan = clamp(k.rowSpan ?? 1, 1, 50);
    let row: number;
    let column: number;
    if (k.row !== undefined || k.column !== undefined) {
      row = clamp(k.row ?? 0, 0, 1000);
      column = clamp(k.column ?? 0, 0, columns - columnSpan);
    } else {
      let at = cursor;
      for (;;) {
        row = Math.floor(at / columns);
        column = at % columns;
        if (column + columnSpan <= columns && free(row, column, rowSpan, columnSpan)) break;
        if (++at > MAX_CELLS) break;
      }
      cursor = at + columnSpan;
    }
    mark(row, column, rowSpan, columnSpan);
    cells.set(k.id, { row, column, rowSpan, columnSpan });
    rows = Math.max(rows, row + rowSpan);
  }
  return { columns, rows, cells };
}

/** Columns, rows and gaps of a grid frame. Called while it is created, before its children arrive. */
export function applyGridFrame(f: FrameNode | ComponentNode, p: Props, plan: GridPlan | undefined) {
  // Figma manages rows itself under "ROWS", and then refuses a row count: the plan sets it instead.
  f.gridAutoTracks = "NONE";
  f.gridItemsPositioning = "MANUAL";
  if (plan) {
    f.gridColumnCount = plan.columns;
    if (plan.rows > f.gridRowCount) f.gridRowCount = plan.rows;
  } else if (p.columns !== undefined) f.gridColumnCount = clamp(p.columns, 1, 50);
  const rowGap = p.gap;
  const columnGap = p.columnGap ?? p.gap;
  if (rowGap !== undefined) f.gridRowGap = Math.max(0, rowGap);
  if (columnGap !== undefined) f.gridColumnGap = Math.max(0, columnGap);
}

/**
 * Track widths and heights. Columns are an equal share of the row by default (CSS `1fr`), rows fit
 * their content (CSS `auto`); an axis that hugs its content takes no flexible track, so it hugs too.
 */
export function applyGridTracks(f: FrameNode | ComponentNode | InstanceNode, p: Props, ctx: Ctx) {
  if (f.layoutMode !== "GRID" || f.type === "INSTANCE") return;
  try {
    const columns = f.gridColumnSizes;
    const hugsWidth = f.layoutSizingHorizontal === "HUG";
    for (let i = 0; i < columns.length; i++) {
      const want = p.columnSizes?.[i];
      if (typeof want === "number") Object.assign(columns[i]!, { type: "FIXED", value: want });
      else if (want === "hug" || hugsWidth) columns[i]!.type = "HUG";
      else columns[i]!.type = "FLEX";
    }
    const rows = f.gridRowSizes;
    const hugsHeight = f.layoutSizingVertical === "HUG";
    for (let i = 0; i < rows.length; i++) {
      const want = p.rowSizes?.[i];
      if (typeof want === "number") Object.assign(rows[i]!, { type: "FIXED", value: want });
      else if (want === "fill" && !hugsHeight) rows[i]!.type = "FLEX";
      else rows[i]!.type = "HUG";
    }
  } catch (err) {
    ctx.warnings.push(`"${p.id ?? f.name}" grid tracks: ${err instanceof Error ? err.message : err}`);
  }
}

/** Put a child in its cell. Replaces appendChild: a grid child is appended at a row and a column. */
export function appendToGrid(parent: FrameNode | ComponentNode, node: SceneNode, cell: GridCell, ctx: Ctx) {
  try {
    const row = Math.min(cell.row, parent.gridRowCount - 1);
    const column = Math.min(cell.column, parent.gridColumnCount - 1);
    parent.appendChildAt(node, row, column);
    // Spans are set right after the child is appended, while the cells after it are still empty.
    const child = node as FrameNode;
    if (cell.columnSpan > 1) child.gridColumnSpan = Math.min(cell.columnSpan, parent.gridColumnCount - column);
    if (cell.rowSpan > 1) child.gridRowSpan = Math.min(cell.rowSpan, parent.gridRowCount - row);
  } catch (err) {
    ctx.warnings.push(`"${node.name}" could not go in the grid: ${err instanceof Error ? err.message : err}`);
    if (!node.parent) parent.appendChild(node);
  }
}
