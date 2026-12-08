import type { CanvasToolName } from "@9design/shared";
import { loadDesignSystem, saveDesignSystem, STYLE_GUIDE_PAGE } from "./system";

/**
 * Blocks marked data-shared="Name" (a header, a footer, a pricing card) are one component: the
 * first copy ever drawn becomes a main component on the Design System page, and every copy, on
 * this page and on later ones, an instance of it that keeps its own texts, images and icons. Editing the
 * main component then changes the block everywhere, as in a designer's file. Copies drawn later
 * with another layout get a component of their own (the old one would force its layout on them).
 */

type Call = (name: CanvasToolName, input: unknown) => Promise<unknown>;

export interface SharedReport {
  name: string;
  componentId: string;
  instances: number;
  /** An existing component was used (the block was drawn before, here or on another page). */
  reused: boolean;
}

export async function shareBlocks(
  projectId: string,
  marks: { id: string; name: string }[],
  created: Record<string, string>,
  call: Call,
): Promise<{ shared: SharedReport[]; warnings: string[]; moved: Record<string, string> }> {
  const groups = new Map<string, { first: number; ids: string[] }>();
  marks.forEach((m, i) => {
    const id = created[m.id];
    if (!id) return;
    const g = groups.get(m.name) ?? { first: i, ids: [] };
    g.ids.push(id);
    groups.set(m.name, g);
  });
  if (!groups.size) return { shared: [], warnings: [], moved: {} };
  const ds = await loadDesignSystem(projectId);
  const known = ds?.shared ?? {};
  const ids = [...groups.keys()].flatMap((n) => (known[n] ? [known[n]!] : []));
  const alive = ids.length
    ? new Set(((await call("nodes_exist", { ids })) as { existing: string[] }).existing)
    : new Set<string>();
  const shared: SharedReport[] = [];
  const warnings: string[] = [];
  // Frames that became instances (or the main component) have new ids; a shared root is one of them.
  const moved: Record<string, string> = {};
  // Inner blocks first, so an outer block's component holds instances of the inner ones.
  for (const [name, g] of [...groups].sort((a, b) => b[1].first - a[1].first)) {
    const existing = known[name] && alive.has(known[name]!) ? known[name] : undefined;
    try {
      const r = (await call("componentize", {
        ids: g.ids,
        name,
        // With the page as well, a copy whose layout changed gets a new component instead of the old one's.
        ...(existing ? { componentId: existing } : {}),
        ...(ds ? { page: STYLE_GUIDE_PAGE } : {}),
      })) as {
        componentId: string;
        instances: number;
        moved?: Record<string, string>;
        warnings?: string[];
        remade?: boolean;
      };
      const reused = !!existing && !r.remade;
      Object.assign(moved, r.moved);
      shared.push({ name, componentId: r.componentId, instances: r.instances, reused });
      warnings.push(...(r.warnings ?? []).map((w) => `Shared "${name}": ${w}`));
      if (ds && !reused) ds.shared = { ...(ds.shared ?? {}), [name]: r.componentId };
    } catch (err) {
      warnings.push(`Shared "${name}" stays drawn: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (ds && shared.some((s) => !s.reused)) await saveDesignSystem(projectId, ds);
  return { shared, warnings, moved };
}
