import type { CreatedComponent, DesignSystem, MobilePlatform } from "@9design/shared";
import { iconName } from "./system";

/**
 * Native-feeling app components for the project's theme: `ios-*` classes
 * follow Apple's Human Interface Guidelines (iOS 18 metrics), `md-*` classes
 * Material 3. They use the semantic theme colors, so a brand color becomes
 * the iOS tint or the Material primary, and the theme radius (rounded-lg is
 * iOS's 10pt list corner at the default 0.625rem, rounded-xl its 14pt button). With the platform switched on in the
 * design system, the reusable ones also become Figma components.
 */

const rule = (selector: string, classes: string) => `  ${selector} { @apply ${classes}; }`;

export function mobileKitCss(): string {
  return [
    "@layer components {",
    // ---------- iOS ----------
    rule(".ios-navbar", "relative flex h-11 w-full shrink-0 items-center justify-between px-4 text-[17px]"),
    rule(
      ".ios-navbar-title",
      "absolute inset-x-24 text-center text-[17px] font-semibold leading-[22px] text-foreground truncate",
    ),
    rule(".ios-navbar-action", "flex items-center gap-1 text-[17px] leading-[22px] text-primary"),
    rule(".ios-large-title", "px-4 pb-2 pt-1 text-[34px] font-bold leading-[41px] tracking-[0.01em] text-foreground"),
    rule(
      ".ios-tabbar",
      "fixed inset-x-0 bottom-0 flex border-t border-border/70 bg-background/90 pb-(--safe-bottom) backdrop-blur-xl",
    ),
    rule(
      ".ios-tab",
      "flex h-[49px] flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium leading-3 text-muted-foreground",
    ),
    rule(".ios-tab-active", "text-primary"),
    rule(".ios-section-header", "px-8 pb-1.5 pt-5 text-[13px] uppercase leading-[18px] text-muted-foreground"),
    rule(".ios-section-footer", "px-8 pt-1.5 text-[13px] leading-[18px] text-muted-foreground"),
    rule(".ios-list", "mx-4 flex flex-col overflow-hidden rounded-lg bg-card"),
    rule(
      ".ios-row",
      "flex min-h-11 w-full items-center gap-3 border-b border-border/60 py-2.5 pl-4 pr-4 text-[17px] leading-[22px] text-card-foreground last:border-b-0",
    ),
    rule(".ios-row-title", "flex-1 truncate"),
    rule(".ios-row-value", "text-[17px] text-muted-foreground"),
    rule(
      ".ios-btn",
      "inline-flex h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-[17px] font-semibold text-primary-foreground",
    ),
    rule(".ios-btn-tinted", "bg-primary/15 text-primary"),
    rule(".ios-btn-gray", "bg-muted-foreground/12 text-primary"),
    rule(".ios-btn-plain", "h-auto w-fit bg-transparent px-0 text-primary font-normal"),
    rule(
      ".ios-switch",
      "inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full bg-muted-foreground/25 p-0.5",
    ),
    rule(".ios-switch-on", "justify-end bg-[#34C759]"),
    rule(".ios-switch-thumb", "size-[27px] rounded-full bg-white shadow-md"),
    rule(".ios-segmented", "flex h-8 w-full items-center rounded-[9px] bg-muted-foreground/12 p-0.5"),
    rule(
      ".ios-segment",
      "flex h-7 flex-1 items-center justify-center rounded-[7px] text-[13px] font-medium text-foreground",
    ),
    rule(".ios-segment-active", "bg-background font-semibold shadow-sm"),
    rule(
      ".ios-search",
      "flex h-9 w-full items-center gap-1.5 rounded-[10px] bg-muted-foreground/12 px-2 text-[17px] text-muted-foreground",
    ),
    rule(".ios-sheet", "flex w-full flex-col rounded-t-lg bg-background pb-(--safe-bottom)"),
    rule(".ios-grabber", "mx-auto mt-[5px] h-[5px] w-9 rounded-full bg-muted-foreground/40"),
    rule(
      ".ios-badge",
      "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[12px] font-semibold text-white",
    ),
    // ---------- Material 3 ----------
    rule(".md-appbar", "flex h-16 w-full shrink-0 items-center gap-1 bg-background px-1 text-foreground"),
    rule(".md-appbar-title", "flex-1 truncate px-3 text-[22px] leading-7"),
    rule(".md-icon-btn", "inline-flex size-12 shrink-0 items-center justify-center rounded-full text-muted-foreground"),
    rule(".md-navbar", "fixed inset-x-0 bottom-0 flex h-20 bg-secondary pb-(--safe-bottom)"),
    rule(
      ".md-nav-item",
      "flex flex-1 flex-col items-center justify-center gap-1 text-[12px] font-medium leading-4 text-muted-foreground",
    ),
    rule(".md-nav-indicator", "flex h-8 w-16 items-center justify-center rounded-full"),
    rule(".md-nav-item-active", "text-foreground"),
    rule(".md-nav-item-active .md-nav-indicator", "bg-primary/15 text-primary"),
    rule(
      ".md-fab",
      "inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary shadow-md",
    ),
    rule(".md-fab-extended", "h-14 w-fit gap-3 px-4 text-[14px] font-medium"),
    rule(
      ".md-btn",
      "inline-flex h-10 w-fit shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-6 text-[14px] font-medium leading-5 text-primary-foreground",
    ),
    rule(".md-btn-tonal", "bg-secondary text-secondary-foreground"),
    rule(".md-btn-outlined", "border border-border bg-transparent text-primary"),
    rule(".md-btn-text", "bg-transparent px-3 text-primary"),
    rule(".md-btn-elevated", "bg-card text-primary shadow-sm"),
    rule(
      ".md-chip",
      "inline-flex h-8 w-fit shrink-0 items-center gap-2 rounded-lg border border-border px-4 text-[14px] font-medium text-foreground",
    ),
    rule(".md-chip-selected", "border-transparent bg-secondary text-secondary-foreground"),
    rule(".md-list-item", "flex min-h-14 w-full items-center gap-4 px-4 py-2 text-foreground"),
    rule(".md-list-headline", "text-[16px] leading-6 text-foreground"),
    rule(".md-list-supporting", "text-[14px] leading-5 text-muted-foreground"),
    rule(".md-card", "flex flex-col overflow-hidden rounded-xl bg-card text-card-foreground"),
    rule(".md-card-outlined", "border border-border"),
    rule(".md-card-elevated", "shadow-sm"),
    rule(
      ".md-switch",
      "inline-flex h-8 w-[52px] shrink-0 items-center rounded-full border-2 border-muted-foreground/60 bg-muted px-1",
    ),
    rule(".md-switch-on", "justify-end border-primary bg-primary px-0.5"),
    rule(".md-switch-thumb", "size-4 rounded-full bg-muted-foreground/70"),
    rule(".md-switch-on .md-switch-thumb", "size-6 bg-primary-foreground"),
    rule(
      ".md-textfield",
      "flex h-14 w-full flex-col justify-center rounded-t-sm border-b border-muted-foreground bg-muted px-4",
    ),
    rule(".md-textfield-outlined", "rounded-sm border border-muted-foreground bg-transparent"),
    rule(".md-textfield-label", "text-[12px] leading-4 text-primary"),
    rule(".md-textfield-text", "text-[16px] leading-6 text-foreground"),
    rule(".md-sheet", "flex w-full flex-col rounded-t-[28px] bg-card pb-(--safe-bottom)"),
    rule(".md-handle", "mx-auto my-4 h-1 w-8 rounded-full bg-muted-foreground/40"),
    "}",
  ].join("\n");
}

/** Markup reference for the system prompt (only the platforms the design system targets). */
export function mobileKitReference(ds: DesignSystem): string {
  const i = (name: string) => iconName(ds, name);
  const parts: string[] = [];
  if (ds.platforms?.includes("ios"))
    parts.push(`- iOS (Human Interface Guidelines; primary = the tint color):
  - Navigation bar: <div class="ios-navbar"><a class="ios-navbar-action"><iconify-icon icon="${i("chevron-left")}" class="size-6"></iconify-icon>Back</a><span class="ios-navbar-title">Title</span><a class="ios-navbar-action">Edit</a></div>; root screens: <h1 class="ios-large-title">Inbox</h1>
  - Tab bar (fixed, clears the home indicator): <nav class="ios-tabbar"><a class="ios-tab ios-tab-active" data-link="home"><iconify-icon icon="${i("house")}" class="size-7"></iconify-icon>Home</a>…</nav>
  - Grouped list: <div class="ios-section-header">Account</div><div class="ios-list"><div class="ios-row"><span class="ios-row-title">Name</span><span class="ios-row-value">Alex</span><iconify-icon icon="${i("chevron-right")}" class="size-4 text-muted-foreground"></iconify-icon></div>…</div> on a bg-muted screen
  - Buttons: <button class="ios-btn">Continue</button>; ios-btn-tinted | ios-btn-gray | ios-btn-plain
  - Controls: switch <span class="ios-switch ios-switch-on"><span class="ios-switch-thumb"></span></span>; segmented <div class="ios-segmented"><span class="ios-segment ios-segment-active">Day</span><span class="ios-segment">Week</span></div>; search <div class="ios-search"><iconify-icon icon="${i("search")}" class="size-4"></iconify-icon>Search</div>; badge <span class="ios-badge">3</span>
  - Sheet: <div class="ios-sheet"><div class="ios-grabber"></div>…</div>`);
  if (ds.platforms?.includes("android"))
    parts.push(`- Android (Material 3; primary = the Material primary):
  - Top app bar: <div class="md-appbar"><a class="md-icon-btn"><iconify-icon icon="${i("arrow-left")}" class="size-6"></iconify-icon></a><span class="md-appbar-title">Title</span><a class="md-icon-btn"><iconify-icon icon="${i("search")}" class="size-6"></iconify-icon></a></div>
  - Navigation bar (fixed): <nav class="md-navbar"><a class="md-nav-item md-nav-item-active" data-link="home"><span class="md-nav-indicator"><iconify-icon icon="${i("house")}" class="size-6"></iconify-icon></span>Home</a>…</nav>
  - Buttons: <button class="md-btn">Save</button>; md-btn-tonal | md-btn-outlined | md-btn-text | md-btn-elevated; FAB <button class="md-fab fixed right-4 bottom-28"><iconify-icon icon="${i("plus")}" class="size-6"></iconify-icon></button>, extended: md-fab md-fab-extended with a label
  - Lists: <div class="md-list-item"><span class="ds-avatar size-10">AB</span><div class="flex flex-1 flex-col"><span class="md-list-headline">Title</span><span class="md-list-supporting">Supporting text</span></div></div>
  - Controls: chip <span class="md-chip md-chip-selected">Filter</span>; switch <span class="md-switch md-switch-on"><span class="md-switch-thumb"></span></span>; text field <div class="md-textfield"><span class="md-textfield-label">Email</span><span class="md-textfield-text">you@example.com</span></div> (md-textfield-outlined)
  - Cards: md-card (md-card-outlined | md-card-elevated); sheet <div class="md-sheet"><div class="md-handle"></div>…</div>`);
  return parts.join("\n");
}

export const IOS_BUTTON_STYLES = ["Filled", "Tinted", "Gray", "Plain"] as const;
export const MD_BUTTON_STYLES = ["Filled", "Tonal", "Outlined", "Text", "Elevated"] as const;

/** The platform components drawn on the component sheet (names and variants are a contract with the resolver). */
export function mobileComponentsHtml(ds: DesignSystem, section: (title: string, body: string) => string): string {
  const out: string[] = [];
  const v = (name: string, variant?: string) =>
    `data-component="${name}"${variant ? ` data-variant="${variant}"` : ""}`;
  if (ds.platforms?.includes("ios")) {
    const buttons = IOS_BUTTON_STYLES.map(
      (s) =>
        `<button class="ios-btn ${s === "Filled" ? "" : `ios-btn-${s.toLowerCase()}`} ${s === "Plain" ? "" : "w-72"}" ${v("iOS Button", `Style=${s}`)}><span data-prop="Label">Continue</span></button>`,
    ).join("");
    const switches = [false, true]
      .map(
        (on) =>
          `<span class="ios-switch ${on ? "ios-switch-on" : ""}" ${v("iOS Switch", `On=${on ? "True" : "False"}`)}><span class="ios-switch-thumb"></span></span>`,
      )
      .join("");
    const row = `<div class="ios-list w-[361px] mx-0"><div class="ios-row" ${v("iOS List row")}><span class="ios-row-title" data-prop="Title">Title</span><span class="ios-row-value" data-prop="Value">Value</span><iconify-icon icon="${iconName(ds, "chevron-right")}" class="size-4 text-muted-foreground"></iconify-icon></div></div>`;
    out.push(section("iOS", `${buttons}${switches}${row}`));
  }
  if (ds.platforms?.includes("android")) {
    const buttons = MD_BUTTON_STYLES.map(
      (s) =>
        `<button class="md-btn ${s === "Filled" ? "" : `md-btn-${s.toLowerCase()}`}" ${v("M3 Button", `Style=${s}`)}><span data-prop="Label">Button</span></button>`,
    ).join("");
    const chips = [false, true]
      .map(
        (on) =>
          `<span class="md-chip ${on ? "md-chip-selected" : ""}" ${v("M3 Chip", `Selected=${on ? "True" : "False"}`)}><span data-prop="Label">Filter</span></span>`,
      )
      .join("");
    const switches = [false, true]
      .map(
        (on) =>
          `<span class="md-switch ${on ? "md-switch-on" : ""}" ${v("M3 Switch", `Selected=${on ? "True" : "False"}`)}><span class="md-switch-thumb"></span></span>`,
      )
      .join("");
    const fab = `<button class="md-fab" ${v("M3 FAB")}><iconify-icon icon="${iconName(ds, "plus")}" class="size-6"></iconify-icon></button>`;
    out.push(section("Material 3", `${buttons}${chips}${switches}${fab}`));
  }
  return out.join("");
}

type Resolved = { componentId: string; properties: Record<string, string | boolean> } | null;

/** Platform kit markup → instances of the platform components (null: not a platform component). */
export function resolveMobile(
  byName: Map<string, CreatedComponent>,
  has: (c: string) => boolean,
  text: string | null | undefined,
): Resolved | undefined {
  const textKey = (c: CreatedComponent, name: string) =>
    Object.keys(c.properties).find((k) => k.split("#")[0] === name);
  const make = (name: string, props: Record<string, string>, texts: Record<string, string> = {}): Resolved => {
    const c = byName.get(name);
    if (!c) return null;
    for (const [k, val] of Object.entries(props)) if (!c.properties[k]?.options?.includes(val)) return null;
    const properties: Record<string, string | boolean> = { ...props };
    for (const [k, val] of Object.entries(texts)) {
      const key = textKey(c, k);
      if (!key) return null;
      properties[key] = val;
    }
    return { componentId: c.id, properties };
  };
  const style = <T extends readonly string[]>(prefix: string, styles: T) =>
    styles.find((s) => s !== "Filled" && has(`${prefix}-${s.toLowerCase()}`)) ?? "Filled";
  if (has("ios-btn"))
    return text ? make("iOS Button", { Style: style("ios-btn", IOS_BUTTON_STYLES) }, { Label: text }) : null;
  if (has("ios-switch")) return make("iOS Switch", { On: has("ios-switch-on") ? "True" : "False" });
  if (has("md-btn"))
    return text ? make("M3 Button", { Style: style("md-btn", MD_BUTTON_STYLES) }, { Label: text }) : null;
  if (has("md-chip"))
    return text ? make("M3 Chip", { Selected: has("md-chip-selected") ? "True" : "False" }, { Label: text }) : null;
  if (has("md-switch")) return make("M3 Switch", { Selected: has("md-switch-on") ? "True" : "False" });
  if (has("md-fab") && !has("md-fab-extended") && !text) return make("M3 FAB", {});
  return undefined;
}

export type { MobilePlatform };
