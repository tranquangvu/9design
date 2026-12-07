import type { StyleId } from "@9design/shared";

/**
 * Component kit: `ds-*` classes (buttons, badges, cards, inputs, tabs, …) for
 * render_html, written with Tailwind @apply against the semantic theme colors.
 * Each style preset sets its own metrics. They follow the look of shadcn/ui's
 * presets (control heights, radius, card spacing, shadows, type), measured
 * from its registry styles. Radius classes scale with the project's radius.
 */

interface Kit {
  /** Shared by every button (radius, type). */
  button: string;
  sizes: { sm: string; md: string; lg: string; icon: string };
  outline: string;
  input: string;
  card: string;
  /** Card padding and gap, in spacing units. */
  cardSpace: number;
  cardHeader: string;
  cardTitle: string;
  cardDescription: string;
  badge: string;
  tabs: string;
  tab: string;
  checkbox: string;
  switch: string;
  alert: string;
  label: string;
  /** How to design in this style (for the system prompt). */
  notes: string;
}

export const KITS: Record<StyleId, Kit> = {
  vega: {
    button: "rounded-md text-sm font-medium",
    sizes: { sm: "h-8 gap-1 px-2.5", md: "h-9 gap-1.5 px-2.5", lg: "h-10 gap-1.5 px-2.5", icon: "size-9" },
    outline: "shadow-xs",
    input: "h-9 rounded-md border border-input bg-transparent px-2.5 text-sm shadow-xs",
    card: "rounded-xl ring-1 ring-foreground/10 shadow-xs text-sm",
    cardSpace: 6,
    cardHeader: "gap-1",
    cardTitle: "text-base leading-normal font-medium",
    cardDescription: "text-sm text-muted-foreground",
    badge: "h-5 rounded-4xl px-2 text-xs font-medium",
    tabs: "rounded-lg p-[3px]",
    tab: "rounded-md px-2 py-1 text-sm font-medium",
    checkbox: "rounded-[4px] border border-input shadow-xs",
    switch: "rounded-full shadow-xs",
    alert: "rounded-lg border px-4 py-3 text-sm",
    label: "text-sm font-medium",
    notes:
      "Classic, balanced product UI: medium density (gap-4/6, p-6 cards), subtle shadow-xs on controls and cards, thin borders.",
  },
  nova: {
    button: "rounded-lg text-sm font-medium",
    sizes: { sm: "h-7 gap-1 px-2.5 text-[0.8rem]", md: "h-8 gap-1.5 px-2.5", lg: "h-9 gap-1.5 px-2.5", icon: "size-8" },
    outline: "",
    input: "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm",
    card: "rounded-xl ring-1 ring-foreground/10 text-sm",
    cardSpace: 4,
    cardHeader: "gap-1",
    cardTitle: "text-base leading-snug font-medium",
    cardDescription: "text-sm text-muted-foreground",
    badge: "h-5 rounded-4xl px-2 text-xs font-medium",
    tabs: "rounded-lg p-[3px]",
    tab: "rounded-md px-1.5 py-0.5 text-sm font-medium",
    checkbox: "rounded-[4px] border border-input",
    switch: "rounded-full",
    alert: "rounded-lg border px-2.5 py-2 text-sm",
    label: "text-sm font-medium",
    notes: "Tighter than Vega: reduced padding and margins (gap-3/4, p-4 cards), flat controls without shadows.",
  },
  maia: {
    button: "rounded-4xl text-sm font-medium",
    sizes: { sm: "h-8 gap-1 px-3", md: "h-9 gap-1.5 px-3", lg: "h-10 gap-1.5 px-4", icon: "size-9" },
    outline: "bg-input/30",
    input: "h-9 rounded-4xl border border-input bg-input/30 px-3 text-sm",
    card: "rounded-2xl ring-1 ring-foreground/10 text-sm",
    cardSpace: 6,
    cardHeader: "gap-2",
    cardTitle: "text-base font-medium",
    cardDescription: "text-sm text-muted-foreground",
    badge: "h-5 rounded-4xl px-2 text-xs font-medium",
    tabs: "rounded-4xl p-[3px]",
    tab: "rounded-xl px-2 py-1 text-sm font-medium",
    checkbox: "rounded-[6px] border border-input",
    switch: "rounded-full",
    alert: "rounded-lg border px-4 py-3 text-sm",
    label: "text-sm font-medium",
    notes:
      "Soft and friendly: pill buttons and inputs, large card radius, generous spacing (gap-6, p-6), tinted input fills.",
  },
  lyra: {
    button: "rounded-none text-xs font-medium",
    sizes: { sm: "h-7 gap-1 px-2.5", md: "h-8 gap-1.5 px-2.5", lg: "h-9 gap-1.5 px-2.5", icon: "size-8" },
    outline: "",
    input: "h-8 rounded-none border border-input bg-transparent px-2.5 text-xs",
    card: "rounded-none ring-1 ring-foreground/10 text-xs/relaxed",
    cardSpace: 4,
    cardHeader: "gap-1",
    cardTitle: "text-sm font-medium",
    cardDescription: "text-xs/relaxed text-muted-foreground",
    badge: "h-5 rounded-none px-2 text-xs font-medium",
    tabs: "rounded-none p-[3px]",
    tab: "rounded-none px-1.5 py-0.5 text-xs font-medium",
    checkbox: "rounded-none border border-input",
    switch: "rounded-full",
    alert: "rounded-none border px-2.5 py-2 text-xs",
    label: "text-xs font-medium",
    notes:
      "Boxy and sharp: no rounding anywhere (rounded-none), small type (text-xs), 1px rings and borders, dense grids. Pairs with mono fonts.",
  },
  mira: {
    button: "rounded-md text-xs/relaxed font-medium",
    sizes: { sm: "h-6 gap-1 px-2", md: "h-7 gap-1 px-2", lg: "h-8 gap-1 px-2.5", icon: "size-7" },
    outline: "",
    input: "h-7 rounded-md border border-input bg-input/20 px-2 text-sm",
    card: "rounded-lg ring-1 ring-foreground/10 text-xs/relaxed",
    cardSpace: 4,
    cardHeader: "gap-1",
    cardTitle: "text-sm font-medium",
    cardDescription: "text-xs/relaxed text-muted-foreground",
    badge: "h-5 rounded-full px-2 text-[0.625rem] font-medium",
    tabs: "rounded-lg p-[3px]",
    tab: "rounded-md px-1.5 py-0.5 text-xs font-medium",
    checkbox: "rounded-[4px] border border-input",
    switch: "rounded-full",
    alert: "rounded-lg border px-2 py-1.5 text-xs/relaxed",
    label: "text-xs font-medium",
    notes:
      "Compact, information-dense interfaces (dashboards, tools): small controls (h-7), text-xs/sm, tight gaps (gap-2/3), p-4 cards.",
  },
  luma: {
    button: "rounded-4xl text-sm font-medium",
    sizes: { sm: "h-8 gap-1 px-3", md: "h-9 gap-1.5 px-3", lg: "h-10 gap-1.5 px-4", icon: "size-9" },
    outline: "",
    input: "h-9 rounded-3xl border border-transparent bg-input/50 px-3 text-sm",
    card: "rounded-4xl ring-1 ring-foreground/5 shadow-md text-sm",
    cardSpace: 6,
    cardHeader: "gap-1.5",
    cardTitle: "text-base font-medium",
    cardDescription: "text-sm text-muted-foreground",
    badge: "h-5 rounded-3xl px-2 text-xs font-medium",
    tabs: "rounded-full p-1",
    tab: "rounded-full px-3 py-1 text-sm font-medium",
    checkbox: "rounded-[5px] border border-transparent bg-input/90",
    switch: "rounded-full border-2 border-transparent",
    alert: "rounded-2xl border px-4 py-3 text-sm",
    label: "text-sm font-medium",
    notes:
      "Fluid, luminous and soft: very round shapes, borderless filled inputs, floating cards with shadow-md and faint rings, airy spacing.",
  },
  sera: {
    button: "rounded-none text-xs font-semibold uppercase tracking-widest",
    sizes: { sm: "h-9 gap-1 px-4", md: "h-10 gap-1.5 px-6", lg: "h-11 gap-1.5 px-8", icon: "size-10" },
    outline: "bg-transparent",
    input: "h-10 rounded-none border-0 border-b border-input bg-transparent px-0 text-sm",
    card: "rounded-none ring-1 ring-foreground/5 shadow-sm text-sm",
    cardSpace: 8,
    cardHeader: "gap-1.5",
    cardTitle: "text-lg font-semibold uppercase tracking-wider",
    cardDescription: "text-sm leading-relaxed text-muted-foreground",
    badge:
      "rounded-none border-0 bg-transparent! px-0 text-[0.625rem] font-semibold uppercase tracking-widest text-foreground!",
    tabs: "p-1",
    tab: "px-4 py-1.5 text-xs font-semibold uppercase tracking-wider",
    checkbox: "rounded-none border border-input",
    switch: "rounded-none",
    alert: "rounded-none border bg-background px-4 py-3 text-sm",
    label: "text-xs font-semibold uppercase tracking-wider",
    notes:
      "Editorial and typographic: uppercase, widely tracked labels and buttons, underlined inputs, no rounding, big whitespace (p-8, gap-8+), strong type hierarchy. Serif headings suit it.",
  },
  rhea: {
    button: "rounded-2xl text-sm font-medium",
    sizes: { sm: "h-7 gap-1 px-3", md: "h-8 gap-1.5 px-3", lg: "h-9 gap-1.5 px-4", icon: "size-8" },
    outline: "",
    input: "h-8 rounded-2xl border border-transparent bg-input/50 px-2.5 text-sm",
    card: "rounded-[min(var(--radius-4xl),24px)] ring-1 ring-foreground/5 shadow-sm text-sm",
    cardSpace: 5,
    cardHeader: "gap-1.5",
    cardTitle: "text-base font-medium",
    cardDescription: "text-sm text-muted-foreground",
    badge: "h-5 rounded-2xl px-2 text-xs font-medium",
    tabs: "rounded-2xl p-[3px]",
    tab: "rounded-2xl px-1.5 py-0.5 text-sm font-medium",
    checkbox: "rounded-[5px] border border-transparent bg-input/90",
    switch: "rounded-2xl border-2 border-transparent",
    alert: "rounded-2xl border px-4 py-3 text-sm",
    label: "text-sm font-medium",
    notes:
      "Like Luma but compact: soft rounded shapes and filled inputs at smaller sizes (h-8 controls, p-5 cards, gap-3/4).",
  },
};

/**
 * What each style looks like, for the model choosing one (set_design_system, a plan's designSystem):
 * the ids alone say nothing, and a style's shapes win over the radius (Sera and Lyra stay square).
 */
export const STYLE_CHOICES = `The kit's look: ${Object.entries(KITS)
  .map(([id, k]) => `${id}: ${k.notes}`)
  .join(" ")} Pick the style whose shapes match the radius you choose.`;

/** The kit as CSS (Tailwind input). Variants come after the base class so they win. */
export function kitCss(style: StyleId): string {
  const k = KITS[style];
  const sp = k.cardSpace;
  const rule = (selector: string, classes: string) =>
    classes.trim() ? `  ${selector} { @apply ${classes.trim()}; }` : "";
  return [
    "@layer components {",
    rule(
      ".ds-btn",
      `inline-flex shrink-0 items-center justify-center whitespace-nowrap border border-transparent bg-primary text-primary-foreground ${k.button} ${k.sizes.md}`,
    ),
    rule(".ds-btn-sm", k.sizes.sm),
    rule(".ds-btn-lg", k.sizes.lg),
    rule(".ds-btn-icon", `${k.sizes.icon} px-0`),
    rule(".ds-btn-secondary", "bg-secondary text-secondary-foreground"),
    rule(".ds-btn-outline", `border-border bg-background text-foreground ${k.outline}`),
    rule(".ds-btn-ghost", "bg-transparent text-foreground"),
    rule(".ds-btn-destructive", "bg-destructive/10 text-destructive"),
    rule(".ds-btn-link", "h-auto bg-transparent px-0 text-primary underline underline-offset-4"),
    rule(
      ".ds-badge",
      `inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap border border-transparent bg-primary text-primary-foreground ${k.badge}`,
    ),
    rule(".ds-badge-secondary", "bg-secondary text-secondary-foreground"),
    rule(".ds-badge-outline", "border-border bg-transparent text-foreground"),
    rule(".ds-badge-destructive", "bg-destructive/10 text-destructive"),
    rule(".ds-card", `flex flex-col overflow-hidden bg-card text-card-foreground gap-${sp} py-${sp} ${k.card}`),
    rule(".ds-card-header", `flex flex-col px-${sp} ${k.cardHeader}`),
    rule(".ds-card-title", k.cardTitle),
    rule(".ds-card-description", k.cardDescription),
    rule(".ds-card-content", `px-${sp}`),
    rule(".ds-card-footer", `flex items-center gap-2 px-${sp}`),
    rule(".ds-label", `flex items-center gap-2 leading-none text-foreground ${k.label}`),
    rule(".ds-input", `flex w-full min-w-0 items-center gap-2 text-foreground ${k.input}`),
    rule(".ds-input::placeholder", "text-muted-foreground"),
    rule(".ds-select", "justify-between"),
    rule(".ds-textarea", `flex min-h-16 w-full text-foreground ${k.input} h-auto py-2`),
    rule(".ds-textarea::placeholder", "text-muted-foreground"),
    rule(
      ".ds-checkbox",
      `inline-flex size-4 shrink-0 items-center justify-center text-primary-foreground ${k.checkbox}`,
    ),
    rule(".ds-checkbox-checked", "border-primary bg-primary"),
    rule(".ds-switch", `inline-flex h-[1.15rem] w-8 shrink-0 items-center bg-input p-px ${k.switch}`),
    rule(".ds-switch-on", "justify-end bg-primary"),
    rule(".ds-switch-thumb", "size-4 rounded-full bg-background shadow-sm"),
    rule(".ds-tabs", `inline-flex w-fit items-center bg-muted text-muted-foreground ${k.tabs}`),
    rule(
      ".ds-tab",
      `inline-flex items-center justify-center gap-1.5 whitespace-nowrap border border-transparent ${k.tab}`,
    ),
    rule(".ds-tab-active", "bg-background text-foreground shadow-sm"),
    rule(".ds-alert", `flex w-full items-start gap-2.5 bg-card text-card-foreground ${k.alert}`),
    rule(".ds-alert-destructive", "text-destructive"),
    rule(
      ".ds-avatar",
      "inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-medium text-muted-foreground",
    ),
    rule(".ds-separator", "h-px w-full shrink-0 bg-border"),
    rule(
      ".ds-kbd",
      "inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-muted px-1 font-mono text-xs text-muted-foreground",
    ),
    // Interaction states (component variants State=Hover|Pressed|Focus|Disabled, or for drawing a state).
    rule(".ds-btn.ds-state-hover", "bg-primary/90"),
    rule(".ds-btn-secondary.ds-state-hover", "bg-secondary/80"),
    rule(".ds-btn-outline.ds-state-hover", "bg-accent text-accent-foreground"),
    rule(".ds-btn-ghost.ds-state-hover", "bg-accent text-accent-foreground"),
    rule(".ds-btn-destructive.ds-state-hover", "bg-destructive/20"),
    rule(".ds-btn-link.ds-state-hover", "bg-transparent text-primary/80"),
    rule(".ds-btn.ds-state-pressed", "bg-primary/80"),
    rule(".ds-btn-secondary.ds-state-pressed", "bg-secondary/70"),
    rule(".ds-btn-outline.ds-state-pressed", "bg-muted text-foreground"),
    rule(".ds-btn-ghost.ds-state-pressed", "bg-muted text-foreground"),
    rule(".ds-btn-destructive.ds-state-pressed", "bg-destructive/25"),
    rule(".ds-btn-link.ds-state-pressed", "bg-transparent text-primary/70"),
    rule(".ds-state-focus", "border-ring ring-[3px] ring-ring/50"),
    rule(".ds-state-disabled", "opacity-50"),
    // More components.
    rule(
      ".ds-radio",
      `inline-flex size-4 shrink-0 items-center justify-center rounded-full ${k.checkbox.replace(/rounded-\S+/, "")}`,
    ),
    rule(".ds-radio-checked", "border-primary"),
    rule(".ds-radio-dot", "size-2 rounded-full bg-primary"),
    rule(
      ".ds-chip",
      `inline-flex h-8 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap border border-border bg-background px-3 text-foreground ${k.tab.replace(/p[xy]-\S+/g, "")} rounded-full`,
    ),
    rule(".ds-chip-selected", "border-primary bg-primary text-primary-foreground"),
    rule(
      ".ds-nav-item",
      `flex h-9 w-full items-center gap-2 px-2 text-muted-foreground ${k.tab.replace(/p[xy]-\S+/g, "")}`,
    ),
    rule(".ds-nav-item-active", "bg-accent text-accent-foreground"),
    rule(
      ".ds-menu",
      "flex min-w-48 flex-col rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
    ),
    rule(".ds-menu-item", "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm"),
    rule(".ds-menu-item-hover", "bg-accent text-accent-foreground"),
    rule(".ds-menu-item-disabled", "opacity-50"),
    rule(".ds-menu-label", "px-2 py-1.5 text-xs font-medium text-muted-foreground"),
    rule(".ds-menu-separator", "-mx-1 my-1 h-px bg-border"),
    rule(".ds-tooltip", "inline-flex w-fit items-center rounded-md bg-foreground px-3 py-1.5 text-xs text-background"),
    rule(
      ".ds-toast",
      "flex w-[356px] items-start gap-3 rounded-lg border border-border bg-popover p-4 text-sm text-popover-foreground shadow-lg",
    ),
    rule(".ds-toast-success", "text-foreground"),
    rule(".ds-toast-destructive", "border-destructive/30 text-destructive"),
    rule(
      ".ds-dialog",
      "flex w-[440px] flex-col gap-4 rounded-lg border border-border bg-background p-6 text-foreground shadow-lg",
    ),
    rule(".ds-dialog-title", "text-lg font-semibold leading-none"),
    rule(".ds-dialog-description", "text-sm text-muted-foreground"),
    rule(".ds-dialog-footer", "flex justify-end gap-2"),
    rule(".ds-progress", "h-2 w-full overflow-hidden rounded-full bg-primary/20"),
    rule(".ds-progress-bar", "h-full rounded-full bg-primary"),
    rule(".ds-skeleton", "rounded-md bg-accent"),
    rule(
      ".ds-pagination-item",
      `inline-flex ${k.sizes.icon} items-center justify-center border border-transparent text-foreground ${k.button}`,
    ),
    rule(".ds-pagination-item-active", `border-border bg-background ${k.outline}`),
    rule(".ds-breadcrumb", "flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"),
    rule(".ds-breadcrumb-item", "text-sm text-muted-foreground"),
    rule(".ds-breadcrumb-current", "text-sm font-medium text-foreground"),
    // Slider: a filled range, the thumb, then the rest of the track (the range's width is the value).
    rule(".ds-slider", "flex w-full items-center"),
    rule(".ds-slider-range", "h-1.5 rounded-full bg-primary"),
    rule(".ds-slider-track", "h-1.5 flex-1 rounded-full bg-primary/20"),
    rule(".ds-slider-thumb", "size-4 shrink-0 rounded-full border-2 border-primary bg-background shadow-sm"),
    // Accordion: rows separated by a border, each a trigger and (when open) its answer.
    rule(".ds-accordion", "flex w-full flex-col"),
    rule(".ds-accordion-item", "flex flex-col gap-2 border-b border-border py-4"),
    rule(
      ".ds-accordion-trigger",
      `flex w-full items-center justify-between gap-4 text-left text-foreground ${k.label}`,
    ),
    rule(".ds-accordion-content", k.cardDescription),
    // Sidebar: the app shell's left column, on the sidebar tokens (ds-nav-item rows go inside it).
    rule(
      ".ds-sidebar",
      "flex h-full w-64 shrink-0 flex-col gap-4 border-r border-sidebar-border bg-sidebar p-3 text-sidebar-foreground",
    ),
    rule(".ds-sidebar-header", "flex items-center gap-2 px-2 py-1"),
    rule(".ds-sidebar-group", "flex flex-col gap-1"),
    rule(".ds-sidebar-group-label", "px-2 py-1 text-xs font-medium text-muted-foreground"),
    rule(".ds-sidebar-footer", "flex items-center gap-2 border-t border-sidebar-border px-2 pt-3"),
    rule(".ds-table", "w-full caption-bottom text-sm"),
    rule(".ds-th", "h-10 border-b border-border px-2 text-left align-middle font-medium text-muted-foreground"),
    rule(".ds-td", "border-b border-border p-2 align-middle"),
    rule(
      ".ds-empty",
      "flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border p-12 text-center",
    ),
    "}",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Short reference of the kit's markup for the system prompt. */
export const KIT_REFERENCE = `- Button: <button class="ds-btn">Save</button>; variants ds-btn-secondary | ds-btn-outline | ds-btn-ghost | ds-btn-destructive | ds-btn-link; sizes ds-btn-sm | ds-btn-lg | ds-btn-icon (icon only). With icons: <button class="ds-btn"><iconify-icon icon="ICON(plus)"></iconify-icon>New</button>, <button class="ds-btn ds-btn-outline">Next<iconify-icon icon="ICON(arrow-right)"></iconify-icon></button>, <button class="ds-btn ds-btn-ghost ds-btn-icon"><iconify-icon icon="ICON(x)"></iconify-icon></button> (one icon before and/or after the label, nothing else inside)
- Badge: <span class="ds-badge">New</span>; ds-badge-secondary | ds-badge-outline | ds-badge-destructive
- Card: <div class="ds-card"><div class="ds-card-header"><div class="ds-card-title">…</div><div class="ds-card-description">…</div></div><div class="ds-card-content">…</div><div class="ds-card-footer">…</div></div>
- Field: <label class="ds-label">Email</label> <input class="ds-input" placeholder="you@example.com">; <textarea class="ds-textarea">; select: <div class="ds-input ds-select">Option<iconify-icon icon="ICON(chevron-down)"></iconify-icon></div>
- Checkbox: <span class="ds-checkbox ds-checkbox-checked"><iconify-icon icon="ICON(check)" class="size-3.5"></iconify-icon></span> (unchecked: ds-checkbox only)
- Switch: <span class="ds-switch ds-switch-on"><span class="ds-switch-thumb"></span></span> (off: without ds-switch-on)
- Tabs: <div class="ds-tabs"><span class="ds-tab ds-tab-active">Overview</span><span class="ds-tab">Activity</span></div>
- Alert: <div class="ds-alert"><iconify-icon icon="ICON(info)" class="size-4"></iconify-icon><div>…</div></div>; ds-alert-destructive
- States: add ds-state-hover | ds-state-pressed | ds-state-focus | ds-state-disabled to a button (or any control) to draw that state
- Radio: <span class="ds-radio ds-radio-checked"><span class="ds-radio-dot"></span></span> (unchecked: ds-radio only); Chip (filters): <span class="ds-chip">All</span>, selected: ds-chip ds-chip-selected
- Navigation: sidebar shell <aside class="ds-sidebar"><div class="ds-sidebar-header">…</div><div class="ds-sidebar-group"><div class="ds-sidebar-group-label">Workspace</div><a class="ds-nav-item ds-nav-item-active"><iconify-icon icon="ICON(house)" class="size-4"></iconify-icon>Home</a></div><div class="ds-sidebar-footer">…</div></aside>; breadcrumb <nav class="ds-breadcrumb"><a class="ds-breadcrumb-item">Projects</a><iconify-icon icon="ICON(chevron-right)" class="size-3.5"></iconify-icon><span class="ds-breadcrumb-current">Quill</span></nav>; pagination <a class="ds-pagination-item ds-pagination-item-active">1</a><a class="ds-pagination-item">2</a>
- Menu: <div class="ds-menu"><div class="ds-menu-label">Account</div><div class="ds-menu-item">Profile</div><div class="ds-menu-separator"></div><div class="ds-menu-item ds-menu-item-disabled">Billing</div></div>
- Overlays: tooltip <div class="ds-tooltip">Copy link</div>; toast <div class="ds-toast">…</div> (ds-toast-success | ds-toast-destructive); dialog <div class="ds-dialog"><div class="ds-dialog-title">…</div><div class="ds-dialog-description">…</div><div class="ds-dialog-footer"><button class="ds-btn ds-btn-outline">Cancel</button><button class="ds-btn">Continue</button></div></div>
- Feedback: progress <div class="ds-progress"><div class="ds-progress-bar w-[60%]"></div></div>; skeleton <div class="ds-skeleton h-4 w-40"></div>; empty state <div class="ds-empty">…</div>
- Slider: <div class="ds-slider"><div class="ds-slider-range w-[40%]"></div><span class="ds-slider-thumb"></span><div class="ds-slider-track"></div></div> (the range's width is the value)
- Accordion: <div class="ds-accordion"><div class="ds-accordion-item"><div class="ds-accordion-trigger">How do I cancel?<iconify-icon icon="ICON(chevron-up)" class="size-4"></iconify-icon></div><div class="ds-accordion-content">Any time, from billing.</div></div><div class="ds-accordion-item"><div class="ds-accordion-trigger">Is there a free plan?<iconify-icon icon="ICON(chevron-down)" class="size-4"></iconify-icon></div></div></div> (chevron-up on the open row, chevron-down on the closed ones, which have no ds-accordion-content)
- Table: <table class="ds-table"><thead><tr><th class="ds-th">Name</th></tr></thead><tbody><tr><td class="ds-td">…</td></tr></tbody></table>
- Avatar: <span class="ds-avatar"><img src="…" class="size-full object-cover"></span> or initials; Separator: <div class="ds-separator"></div>; Kbd: <kbd class="ds-kbd">⌘K</kbd>`;
