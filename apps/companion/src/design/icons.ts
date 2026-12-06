import type { CanvasToolName, DesignSystem, DesignSystemState, RenderResult } from "@9design/shared";
import { ICON_COMPONENT_PREFIX } from "@9design/shared/constants";
import { fetchIcon } from "../assets";
import { htmlToDsl } from "../html";
import { ICON_COMPONENT_SIZE, ICON_REF } from "./components";
import { htmlDesign, iconName, loadDesignSystem, saveDesignSystem, STYLE_GUIDE_PAGE } from "./system";

/**
 * Icons a button can show are components of their own ("Icon / lucide:arrow-right"), so a Button
 * instance swaps them into its icon slots and stays linked to the Button component. They are
 * made on demand, a few at a time, and kept on the Design System page.
 */

/** Icons made with the design system (lucide names, mapped to the project's icon library). */
export const DEFAULT_ICONS = [
  "info",
  "circle-check",
  "circle-alert",
  "plus",
  "arrow-right",
  "arrow-left",
  "chevron-down",
  "chevron-right",
  "check",
  "x",
  "search",
  "download",
  "external-link",
  "mail",
  "play",
  "settings",
  "user",
  "trash-2",
  "pencil",
  "copy",
  "menu",
  "ellipsis",
  "heart",
  "star",
  "share-2",
];

/** What the Button component's icon slots show by default. */
export const SLOT_ICONS = { leading: "plus", trailing: "arrow-right", only: "plus" } as const;

export const iconComponentName = (icon: string) => `${ICON_COMPONENT_PREFIX}${icon}`;

export const defaultIcons = (ds: DesignSystem) => DEFAULT_ICONS.map((n) => iconName(ds, n));

export function iconsHtml(icons: string[]): string {
  return `<div class="flex w-[480px] flex-wrap gap-4 bg-background p-6 text-foreground" data-name="Icons">${icons
    .map(
      (i) =>
        `<div class="flex size-4 items-center justify-center" data-component="${iconComponentName(i)}"><iconify-icon icon="${i}" class="size-4"></iconify-icon></div>`,
    )
    .join("")}</div>`;
}

type Call = (name: CanvasToolName, input: unknown) => Promise<unknown>;

/**
 * Make sure these icons exist as components and return id → component id for them. Missing ones
 * are drawn below the last batch on the Design System page; the user stays on their page.
 */
export async function ensureIcons(
  projectId: string,
  icons: string[],
  call: Call,
  state?: DesignSystemState | null,
): Promise<Record<string, string>> {
  const ds = state ?? (await loadDesignSystem(projectId));
  if (!ds || !icons.length) return {};
  const known = ds.icons ?? {};
  const wanted = [...new Set(icons)].filter((i) => /^[a-z0-9-]+:[a-z0-9-]+$/.test(i));
  const ids = wanted.flatMap((i) => (known[i] ? [known[i]!] : []));
  const existing = ids.length
    ? new Set(((await call("nodes_exist", { ids })) as { existing: string[] }).existing)
    : new Set<string>();
  // Only icons that download become components: a placeholder component would stick in every button.
  const absent = wanted.filter((i) => !known[i] || !existing.has(known[i]!));
  const fetched = await Promise.all(absent.map(async (i) => [i, (await fetchIcon(i)).kind === "svg"] as const));
  const missing = fetched.filter(([, ok]) => ok).map(([i]) => i);
  if (missing.length) {
    const converted = await htmlToDsl({ html: iconsHtml(missing), width: 480, design: htmlDesign(ds.system) });
    const back = ((await call("use_page", {}).catch(() => null)) as { previous?: string } | null)?.previous;
    let rendered: RenderResult;
    try {
      const besideOk =
        ds.iconsId &&
        ((await call("nodes_exist", { ids: [ds.iconsId] })) as { existing: string[] }).existing.length > 0;
      rendered = (await call("render", {
        nodes: converted.nodes,
        page: STYLE_GUIDE_PAGE,
        ...(besideOk ? { beside: { id: ds.iconsId, side: "below" } } : {}),
      })) as RenderResult;
    } finally {
      if (back && back !== STYLE_GUIDE_PAGE) await call("use_page", { name: back }).catch(() => undefined);
    }
    const made = Object.fromEntries((rendered.components ?? []).map((c) => [c.name.replace(/^Icon \/ /, ""), c.id]));
    ds.icons = { ...known, ...made };
    ds.iconsId = rendered.rootId;
    await saveDesignSystem(projectId, ds);
  }
  const all = ds.icons ?? known;
  return Object.fromEntries(wanted.flatMap((i) => (all[i] ? [[i, all[i]!]] : [])));
}

/** Swap the icon references the converter left in instance properties for icon component ids. */
export async function resolveIconRefs(
  projectId: string,
  nodes: Record<string, unknown>[],
  call: Call,
): Promise<string[]> {
  const refs = new Set<string>();
  for (const n of nodes) {
    if (n.type !== "instance") continue;
    if (typeof n.componentId === "string" && n.componentId.startsWith(ICON_REF))
      refs.add(n.componentId.slice(ICON_REF.length));
    for (const v of Object.values((n.properties ?? {}) as Record<string, unknown>))
      if (typeof v === "string" && v.startsWith(ICON_REF)) refs.add(v.slice(ICON_REF.length));
  }
  if (!refs.size) return [];
  const ids = await ensureIcons(projectId, [...refs], call).catch(() => ({}) as Record<string, string>);
  const warnings: string[] = [];
  for (const n of nodes) {
    if (n.type !== "instance") continue;
    // An icon on its own: an instance of its icon component, or drawn as before when there is none.
    if (typeof n.componentId === "string" && n.componentId.startsWith(ICON_REF)) {
      const icon = n.componentId.slice(ICON_REF.length);
      if (ids[icon]) n.componentId = ids[icon];
      else {
        const scale = typeof n.scale === "number" ? n.scale : 1;
        delete n.componentId;
        delete n.scale;
        Object.assign(n, { type: "icon", icon, size: Math.round(ICON_COMPONENT_SIZE * scale * 100) / 100 });
      }
    }
    if (!n.properties) continue;
    const props = n.properties as Record<string, string | boolean>;
    for (const [k, v] of Object.entries(props)) {
      if (typeof v !== "string" || !v.startsWith(ICON_REF)) continue;
      const icon = v.slice(ICON_REF.length);
      if (ids[icon]) props[k] = ids[icon]!;
      else {
        // No component for it: hide the slot rather than show the wrong icon.
        delete props[k];
        const toggle = Object.keys(props).find((b) => b.split("#")[0] === `${k.split("#")[0]} icon`);
        if (toggle) props[toggle] = false;
        warnings.push(`Icon ${icon} could not be made a component; the button shows its default icon.`);
      }
    }
  }
  return warnings;
}
