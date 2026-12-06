import type { CreatedComponent, DesignSystem } from "@9design/shared";
import type { InstanceInfo } from "../html/convert";
import { mobileComponentsHtml, resolveMobile } from "./mobile-kit";
import { iconName } from "./system";

/**
 * The base components every project starts with, shaped like shadcn/ui's: the controls
 * (Button, Badge, Input, Textarea, Select, Slider, Checkbox, Radio, Switch), the navigation
 * (Tab, Nav item, Menu item, Breadcrumb item, Pagination item, Accordion row) and the feedback
 * (Alert, Toast, Tooltip, Progress, Skeleton, Dialog), plus Avatar, Kbd and Separator.
 * They are drawn from the style's kit classes with render_html and become
 * real Figma component sets (variants + text properties). Afterwards kit
 * markup in any design (`<button class="ds-btn ds-btn-outline">Save</button>`)
 * becomes an instance of the matching variant instead of loose layers.
 */

export const BUTTON_VARIANTS = ["Default", "Secondary", "Outline", "Ghost", "Destructive", "Link"] as const;
export const BUTTON_SIZES = ["Sm", "Default", "Lg"] as const;
export const BADGE_VARIANTS = ["Default", "Secondary", "Outline", "Destructive"] as const;
export const ALERT_VARIANTS = ["Default", "Destructive"] as const;
/** Interaction states of buttons; hover and pressed are wired as interactive-component reactions. */
export const BUTTON_STATES = ["Default", "Hover", "Pressed", "Focus", "Disabled"] as const;
export const TOAST_VARIANTS = ["Default", "Success", "Destructive"] as const;
/** Fields that show either their placeholder or a value (Input, Textarea, Select). */
export const FIELD_STATES = ["Placeholder", "Filled"] as const;
export const ACCORDION_STATES = ["Collapsed", "Expanded"] as const;
export const BREADCRUMB_STATES = ["Link", "Current"] as const;
/** Component sets whose State=Default variants get hover/press reactions to their Hover/Pressed siblings. */
export const INTERACTIVE_SETS = ["Button", "Menu item", "Chip", "Nav item", "Tab", "Pagination item"];

const cls = (prefix: string, value: string) => (value === "Default" ? "" : `${prefix}-${value.toLowerCase()}`);

/** Icon components for the Button's slots (leading, trailing, icon-only). Without them buttons have no icon slots. */
export interface ButtonSlots {
  leading: string;
  trailing: string;
  only: string;
  /** Icon component id by lucide name, for the icon slots of alerts and toasts. */
  icon?: (name: string) => string | undefined;
}

/** HTML of the component library (rendered once per apply, on the Design System page). */
export function componentsHtml(ds: DesignSystem, style: string, slots?: ButtonSlots): string {
  const icon = (name: string, c = "size-4") =>
    `<iconify-icon icon="${iconName(ds, name)}" class="${c}"></iconify-icon>`;
  // An icon slot: a nested icon instance others can be swapped in for, shown by a boolean (hidden by default).
  const slot = (componentId: string | undefined, swap: string, toggle?: string) =>
    componentId
      ? `<figma-instance component="${componentId}" class="size-4 shrink-0" data-name="${swap} icon" data-swap="${swap}"${toggle ? ` data-toggle="${toggle}" data-hidden` : ""}></figma-instance>`
      : "";
  const section = (title: string, body: string) => `
  <section class="flex flex-col gap-4" data-name="${title}">
    <h2 class="text-lg font-semibold">${title}</h2>
    <div class="flex flex-wrap items-center gap-4">${body}</div>
  </section>`;
  // Alerts and toasts: the variant's icon in a swappable slot (or drawn when there are no icon components).
  const slotOr = (name: string) => {
    const id = slots?.icon?.(name);
    return id
      ? `<figma-instance component="${id}" class="mt-0.5 size-4 shrink-0" data-name="Icon" data-swap="Icon"></figma-instance>`
      : icon(name, "size-4 mt-0.5");
  };
  const buttons = BUTTON_VARIANTS.flatMap((v) =>
    BUTTON_SIZES.map(
      (s) =>
        `<div class="flex items-center gap-2">${BUTTON_STATES.map(
          (st) =>
            `<button class="ds-btn ${cls("ds-btn", v)} ${cls("ds-btn", s)} ${cls("ds-state", st)}" data-component="Button" data-variant="Variant=${v}, Size=${s}, State=${st}">${slot(slots?.leading, "Leading", "Leading icon")}<span data-prop="Label">Button</span>${slot(slots?.trailing, "Trailing", "Trailing icon")}</button>`,
        ).join("")}</div>`,
    ),
  ).join("");
  // Icon-only buttons are the Size=Icon variants (square, one swappable icon).
  const iconButtons = slots
    ? BUTTON_VARIANTS.map(
        (v) =>
          `<div class="flex items-center gap-2">${BUTTON_STATES.map(
            (st) =>
              `<button class="ds-btn ds-btn-icon ${cls("ds-btn", v)} ${cls("ds-state", st)}" data-component="Button" data-variant="Variant=${v}, Size=Icon, State=${st}">${slot(slots.only, "Icon")}</button>`,
          ).join("")}</div>`,
      ).join("")
    : "";
  const badges = BADGE_VARIANTS.map(
    (v) =>
      `<span class="ds-badge ${cls("ds-badge", v)}" data-component="Badge" data-variant="Variant=${v}"><span data-prop="Label">Badge</span></span>`,
  ).join("");
  const inputs = `
    <input class="ds-input w-64" placeholder="Placeholder" data-component="Input" data-variant="State=Placeholder">
    <input class="ds-input w-64" value="Value" data-component="Input" data-variant="State=Filled">`;
  // Textarea and select: the other two leaf fields, so a form is instances all the way through.
  const textareas = `
    <textarea class="ds-textarea w-64" placeholder="Placeholder" data-component="Textarea" data-variant="State=Placeholder"></textarea>
    <textarea class="ds-textarea w-64" data-component="Textarea" data-variant="State=Filled">Value</textarea>`;
  const selects = FIELD_STATES.map(
    (st) =>
      `<div class="ds-input ds-select w-64" data-component="Select" data-variant="State=${st}"><span class="${st === "Placeholder" ? "text-muted-foreground" : ""}" data-prop="Label">${st === "Placeholder" ? "Select an option" : "Option"}</span>${icon("chevron-down")}</div>`,
  ).join("");
  const slider = `
    <div class="ds-slider w-64" data-component="Slider"><div class="ds-slider-range w-[40%]"></div><span class="ds-slider-thumb"></span><div class="ds-slider-track"></div></div>`;
  const accordion = `<div class="ds-accordion w-[28rem]">${ACCORDION_STATES.map(
    (st) => `
    <div class="ds-accordion-item" data-component="Accordion row" data-variant="State=${st}">
      <div class="ds-accordion-trigger"><span data-prop="Label">Can I change plans later?</span>${icon(st === "Expanded" ? "chevron-up" : "chevron-down")}</div>
      ${st === "Expanded" ? `<span class="ds-accordion-content" data-prop="Answer">Yes — switch or cancel any time from billing.</span>` : ""}
    </div>`,
  ).join("")}</div>`;
  const breadcrumb = `<nav class="ds-breadcrumb">${BREADCRUMB_STATES.map(
    (st) =>
      `<span class="ds-breadcrumb-${st === "Current" ? "current" : "item"}" data-component="Breadcrumb item" data-variant="State=${st}"><span data-prop="Label">${st === "Current" ? "Quill" : "Projects"}</span></span>`,
  ).join(icon("chevron-right", "size-3.5"))}</nav>`;
  const checkboxes = `
    <span class="ds-checkbox" data-component="Checkbox" data-variant="Checked=False"></span>
    <span class="ds-checkbox ds-checkbox-checked" data-component="Checkbox" data-variant="Checked=True">${icon("check", "size-3.5")}</span>`;
  const switches = `
    <span class="ds-switch" data-component="Switch" data-variant="Checked=False"><span class="ds-switch-thumb"></span></span>
    <span class="ds-switch ds-switch-on" data-component="Switch" data-variant="Checked=True"><span class="ds-switch-thumb"></span></span>`;
  const misc = `
    <span class="ds-avatar" data-component="Avatar"><span data-prop="Initials">AB</span></span>
    <kbd class="ds-kbd" data-component="Kbd"><span data-prop="Keys">⌘K</span></kbd>
    <div class="ds-separator w-48" data-component="Separator"></div>`;
  const alerts = ALERT_VARIANTS.map(
    (v) => `
    <div class="ds-alert ${cls("ds-alert", v)} w-96" data-component="Alert" data-variant="Variant=${v}">
      ${slotOr(v === "Destructive" ? "circle-alert" : "info")}
      <div class="flex flex-col gap-0.5">
        <span class="font-medium" data-prop="Title">${v === "Destructive" ? "Something went wrong" : "Heads up"}</span>
        <span class="${v === "Destructive" ? "" : "text-muted-foreground"}" data-prop="Description">${v === "Destructive" ? "Please try again in a moment." : "You can change this later in settings."}</span>
      </div>
    </div>`,
  ).join("");
  const pair = (name: string, prop: string, a: string, b: string, make: (on: boolean) => string) =>
    [false, true]
      .map((on) => make(on).replace("<COMPONENT>", `data-component="${name}" data-variant="${prop}=${on ? b : a}"`))
      .join("");
  const radios = pair(
    "Radio",
    "Checked",
    "False",
    "True",
    (on) =>
      `<span class="ds-radio ${on ? "ds-radio-checked" : ""}" <COMPONENT>>${on ? `<span class="ds-radio-dot"></span>` : ""}</span>`,
  );
  const states = (name: string, base: string, list: string[], body: string, extra = (_st: string) => "") =>
    list
      .map(
        (st) =>
          `<${base.startsWith("button") ? "button" : "div"} class="${base.replace(/^button /, "")} ${extra(st)}" data-component="${name}" data-variant="State=${st}">${body}</${base.startsWith("button") ? "button" : "div"}>`,
      )
      .join("");
  const chips = ["Default", "Hover", "Selected"]
    .map(
      (st) =>
        `<span class="ds-chip ${st === "Selected" ? "ds-chip-selected" : st === "Hover" ? "bg-accent" : ""}" data-component="Chip" data-variant="State=${st}"><span data-prop="Label">Label</span></span>`,
    )
    .join("");
  const tabs = `<div class="ds-tabs">${["Default", "Hover", "Active"]
    .map(
      (st) =>
        `<span class="ds-tab ${st === "Active" ? "ds-tab-active" : st === "Hover" ? "text-foreground" : ""}" data-component="Tab" data-variant="State=${st}"><span data-prop="Label">Tab</span></span>`,
    )
    .join("")}</div>`;
  // Nav and menu items: their icon is a swappable slot too (a nav item shows one by default, a menu item does not).
  const itemIcon = (fallback: string, toggleHidden: boolean) =>
    slots
      ? slot(slots.leading, "Icon").replace(
          "<figma-instance ",
          `<figma-instance data-toggle="Show icon"${toggleHidden ? " data-hidden" : ""} `,
        )
      : icon(fallback);
  const navItems = `<div class="flex w-60 flex-col gap-1">${states(
    "Nav item",
    "ds-nav-item",
    ["Default", "Hover", "Active"],
    `${itemIcon("house", false)}<span data-prop="Label">Item</span>`,
    (st) => (st === "Active" ? "ds-nav-item-active" : st === "Hover" ? "bg-accent/60 text-foreground" : ""),
  )}</div>`;
  const menuItems = `<div class="ds-menu w-56">${states(
    "Menu item",
    "ds-menu-item",
    ["Default", "Hover", "Disabled"],
    `${itemIcon("user", true)}<span data-prop="Label">Menu item</span>`,
    (st) => (st === "Hover" ? "ds-menu-item-hover" : st === "Disabled" ? "ds-menu-item-disabled" : ""),
  )}</div>`;
  const pagination = ["Default", "Hover", "Active"]
    .map(
      (st) =>
        `<a class="ds-pagination-item ${st === "Active" ? "ds-pagination-item-active" : st === "Hover" ? "bg-accent" : ""}" data-component="Pagination item" data-variant="State=${st}"><span data-prop="Label">1</span></a>`,
    )
    .join("");
  const feedback = `
    <div class="ds-tooltip" data-component="Tooltip"><span data-prop="Label">Tooltip</span></div>
    <div class="ds-progress w-48" data-component="Progress"><div class="ds-progress-bar w-[60%]"></div></div>
    ${["Line", "Circle", "Block"].map((sh) => `<div class="ds-skeleton ${sh === "Line" ? "h-4 w-40" : sh === "Circle" ? "size-10 rounded-full" : "h-24 w-40"}" data-component="Skeleton" data-variant="Shape=${sh}"></div>`).join("")}`;
  const toasts = TOAST_VARIANTS.map(
    (v) => `
    <div class="ds-toast ${cls("ds-toast", v)}" data-component="Toast" data-variant="Variant=${v}">
      ${slotOr(v === "Success" ? "circle-check" : v === "Destructive" ? "circle-alert" : "info")}
      <div class="flex flex-1 flex-col gap-0.5">
        <span class="font-medium" data-prop="Title">${v === "Destructive" ? "Could not save" : v === "Success" ? "Saved" : "Update available"}</span>
        <span class="text-muted-foreground" data-prop="Description">${v === "Destructive" ? "Check your connection and try again." : v === "Success" ? "Your changes are live." : "Restart to get the latest version."}</span>
      </div>
    </div>`,
  ).join("");
  const dialog = `
    <div class="ds-dialog" data-component="Dialog">
      <div class="flex flex-col gap-2">
        <span class="ds-dialog-title" data-prop="Title">Delete project?</span>
        <span class="ds-dialog-description" data-prop="Description">This removes the project and its files. You cannot undo this.</span>
      </div>
      <div class="ds-dialog-footer"><button class="ds-btn ds-btn-outline">Cancel</button><button class="ds-btn ds-btn-destructive">Delete</button></div>
    </div>`;
  return `
<div class="flex w-[1200px] flex-col gap-10 bg-background p-12 text-foreground" data-name="Components · ${style}">
  <h1 class="text-3xl font-bold tracking-tight">Components</h1>
  ${section("Button", buttons + iconButtons)}
  ${section("Badge", badges)}
  ${section("Input", inputs)}
  ${section("Textarea", textareas)}
  ${section("Select", selects)}
  ${section("Slider", slider)}
  ${section("Checkbox", checkboxes)}
  ${section("Switch", switches)}
  ${section("Avatar, Kbd, Separator", misc)}
  ${section("Alert", alerts)}
  ${section("Radio", radios)}
  ${section("Chip", chips)}
  ${section("Tab", tabs)}
  ${section("Nav item", navItems)}
  ${section("Menu item", menuItems)}
  ${section("Breadcrumb item", breadcrumb)}
  ${section("Pagination item", pagination)}
  ${section("Accordion row", accordion)}
  ${section("Tooltip, Progress, Skeleton", feedback)}
  ${section("Toast", toasts)}
  ${section("Dialog", dialog)}
  ${mobileComponentsHtml(ds, section)}
</div>`;
}

/**
 * Kit classes for a <button> (or a filled <a>) drawn with plain utilities, judged by its fill and border tokens
 * and height; null when it does not look like one of the Button's variants (a custom color stays drawn).
 */
function buttonLook(look: NonNullable<InstanceInfo["look"]>): string[] | null {
  const tag = look.tag.toLowerCase();
  if (tag !== "button" && !(tag === "a" && look.fill)) return null;
  // Outside the kit's sizes (inline icon buttons, oversized hero CTAs) the component would change the layout.
  if (look.height < 28 || look.height > 52) return null;
  const variant =
    look.fill === "$primary"
      ? ""
      : look.fill === "$secondary"
        ? "ds-btn-secondary"
        : look.fill === "$destructive"
          ? "ds-btn-destructive"
          : !look.fill && (look.stroke === "$border" || look.stroke === "$input")
            ? "ds-btn-outline"
            : !look.fill && !look.stroke && tag === "button"
              ? "ds-btn-ghost"
              : null;
  if (variant === null) return null;
  const size = look.height <= 34 ? "ds-btn-sm" : look.height >= 42 ? "ds-btn-lg" : "";
  return ["ds-btn", ...(variant ? [variant] : []), ...(size ? [size] : [])];
}

/** A component property value the converter leaves for icons that are not components yet (resolved by design/icons.ts). */
export const ICON_REF = "icon:";
/** Icon components are drawn at this size; instances are scaled from it. */
export const ICON_COMPONENT_SIZE = 16;

const variantOf = (classes: string[], prefix: string, values: readonly string[]) =>
  values.find((v) => v !== "Default" && classes.includes(`${prefix}-${v.toLowerCase()}`)) ?? "Default";
const textKey = (c: CreatedComponent, name: string) => Object.keys(c.properties).find((k) => k.split("#")[0] === name);
const hasOption = (c: CreatedComponent, prop: string, value: string) =>
  c.properties[prop]?.options?.includes(value) ?? false;

/** Kit markup → instance of the project's components (null keeps it as drawn layers). */
export function instanceResolver(components: CreatedComponent[], { app = false }: { app?: boolean } = {}) {
  const byName = new Map(components.map((c) => [c.name, c]));
  return ({
    classes,
    text,
    field,
    icons,
    look,
    texts,
    iconIds,
  }: InstanceInfo): {
    componentId: string;
    properties: Record<string, string | boolean>;
    fixedHeight?: boolean;
    name?: string;
  } | null => {
    // A button drawn without kit classes but in the kit's colors is the kit's Button (a designer would use the component).
    // Not on app screens: their buttons are the app's own design, never the web kit's.
    const asKit =
      !app && !classes.some((c) => c.startsWith("ds-") || c.startsWith("ios-") || c.startsWith("md-")) && look
        ? buttonLook(look)
        : null;
    if (asKit) classes = [...classes, ...asKit];
    const has = (c: string) => classes.includes(c);
    const mobile = resolveMobile(byName, has, text);
    if (mobile !== undefined) return mobile;
    /** `optional` props are set only when the component has them (sets made before they existed). */
    const make = (
      name: string,
      props: Record<string, string>,
      texts: Record<string, string> = {},
      optional: Record<string, string> = {},
    ) => {
      const c = byName.get(name);
      if (!c) return null;
      for (const [k, v] of Object.entries(props)) if (!hasOption(c, k, v)) return null;
      const properties: Record<string, string | boolean> = { ...props };
      for (const [k, v] of Object.entries(optional)) if (hasOption(c, k, v)) properties[k] = v;
      for (const [k, v] of Object.entries(texts)) {
        const key = textKey(c, k);
        if (!key) return null;
        properties[key] = v;
      }
      return { componentId: c.id, properties, name };
    };
    if (has("ds-btn")) {
      const state = has("ds-state-hover")
        ? "Hover"
        : has("ds-state-pressed")
          ? "Pressed"
          : has("ds-state-focus")
            ? "Focus"
            : has("ds-state-disabled")
              ? "Disabled"
              : "Default";
      const variant = variantOf(classes, "ds-btn", BUTTON_VARIANTS);
      // Icons go into the Button's icon slots (instance swaps of icon components, resolved after conversion).
      const swap = (inst: ReturnType<typeof make>, slots: Record<string, string | undefined>) => {
        if (!inst) return null;
        const c = byName.get("Button")!;
        for (const [name, icon] of Object.entries(slots)) {
          if (!icon) continue;
          const key = textKey(c, name);
          if (!key || c.properties[key]?.type !== "INSTANCE_SWAP") return null; // a Button made before icon slots existed
          inst.properties[key] = `${ICON_REF}${icon}`;
          const toggle = textKey(c, `${name} icon`);
          if (name !== "Icon") {
            if (!toggle) return null;
            inst.properties[toggle] = true;
          }
        }
        return inst;
      };
      if (icons?.only)
        return swap(make("Button", { Variant: variant, Size: "Icon" }, {}, { State: state }), { Icon: icons.only });
      if (has("ds-btn-icon")) return null;
      const label = text ?? icons?.text;
      if (!label) return null;
      const size = has("ds-btn-sm") ? "Sm" : has("ds-btn-lg") ? "Lg" : "Default";
      const inst = make("Button", { Variant: variant, Size: size }, { Label: label }, { State: state });
      return text !== null ? inst : swap(inst, { Leading: icons?.leading, Trailing: icons?.trailing });
    }
    if (has("ds-nav-item") || has("ds-menu-item")) {
      const nav = has("ds-nav-item");
      const label = text ?? icons?.text;
      if (!label || icons?.trailing || icons?.only) return null;
      const st = nav
        ? has("ds-nav-item-active")
          ? "Active"
          : "Default"
        : has("ds-menu-item-disabled")
          ? "Disabled"
          : has("ds-menu-item-hover")
            ? "Hover"
            : "Default";
      const inst = make(nav ? "Nav item" : "Menu item", { State: st }, { Label: label });
      if (!inst) return null;
      const c = byName.get(nav ? "Nav item" : "Menu item")!;
      const swapKey = textKey(c, "Icon");
      const showKey = textKey(c, "Show icon");
      // A set made before icon slots shows a fixed icon: keep these items drawn until the system is applied again.
      if (!swapKey || !showKey) return null;
      inst.properties[showKey] = !!icons?.leading;
      if (icons?.leading) inst.properties[swapKey] = `${ICON_REF}${icons.leading}`;
      return inst;
    }
    if (has("ds-alert") || has("ds-toast")) {
      // Title and description only (the variant's own icon); anything richer stays drawn.
      if (!texts || texts.length !== 2) return null;
      const alert = has("ds-alert");
      const variant = alert
        ? has("ds-alert-destructive")
          ? "Destructive"
          : "Default"
        : has("ds-toast-success")
          ? "Success"
          : has("ds-toast-destructive")
            ? "Destructive"
            : "Default";
      const inst = make(alert ? "Alert" : "Toast", { Variant: variant }, { Title: texts[0]!, Description: texts[1]! });
      // Its own icon goes into the Icon slot (a set made before slots keeps the variant's icon).
      const iconKey = inst && iconIds?.[0] ? textKey(byName.get(alert ? "Alert" : "Toast")!, "Icon") : undefined;
      if (inst && iconKey) inst.properties[iconKey] = `${ICON_REF}${iconIds![0]}`;
      return inst;
    }
    if (has("ds-skeleton")) {
      const shape = has("rounded-full") ? "Circle" : (look?.height ?? 0) <= 24 ? "Line" : "Block";
      const inst = make("Skeleton", { Shape: shape });
      return inst ? { ...inst, fixedHeight: true } : null;
    }
    if (has("ds-badge"))
      return text ? make("Badge", { Variant: variantOf(classes, "ds-badge", BADGE_VARIANTS) }, { Label: text }) : null;
    // Select: the kit draws it as a div with the chosen option and a chevron, but a real <select> works too.
    if (has("ds-select")) {
      const label = field ? field.text : (text ?? icons?.text);
      if (!label) return null;
      return make("Select", { State: field?.placeholder ? "Placeholder" : "Filled" }, { Label: label });
    }
    if (has("ds-textarea") && field?.type === "textarea") {
      const inst = make(
        "Textarea",
        { State: field.placeholder || !field.text ? "Placeholder" : "Filled" },
        field.text ? { Text: field.text } : {},
      );
      // A textarea is as tall as the design made it, not as tall as the component.
      return inst ? { ...inst, fixedHeight: true } : null;
    }
    if (
      has("ds-input") &&
      field &&
      (field.type === "text" ||
        field.type === "input" ||
        field.type === "email" ||
        field.type === "password" ||
        field.type === "search")
    ) {
      return make(
        "Input",
        { State: field.placeholder || !field.text ? "Placeholder" : "Filled" },
        field.text ? { Text: field.text } : {},
      );
    }
    if (has("ds-checkbox")) return make("Checkbox", { Checked: has("ds-checkbox-checked") ? "True" : "False" });
    if (has("ds-switch")) return make("Switch", { Checked: has("ds-switch-on") ? "True" : "False" });
    if (has("ds-avatar")) return text && text.length <= 3 ? make("Avatar", {}, { Initials: text }) : null;
    if (has("ds-kbd")) return text ? make("Kbd", {}, { Keys: text }) : null;
    if (has("ds-separator")) return text === "" ? make("Separator", {}) : null;
    if (has("ds-radio")) return make("Radio", { Checked: has("ds-radio-checked") ? "True" : "False" });
    if (has("ds-chip"))
      return text ? make("Chip", { State: has("ds-chip-selected") ? "Selected" : "Default" }, { Label: text }) : null;
    if (has("ds-tab"))
      return text ? make("Tab", { State: has("ds-tab-active") ? "Active" : "Default" }, { Label: text }) : null;
    if (has("ds-pagination-item"))
      return text
        ? make("Pagination item", { State: has("ds-pagination-item-active") ? "Active" : "Default" }, { Label: text })
        : null;
    if (has("ds-breadcrumb-item") || has("ds-breadcrumb-current"))
      return text
        ? make("Breadcrumb item", { State: has("ds-breadcrumb-current") ? "Current" : "Link" }, { Label: text })
        : null;
    if (has("ds-accordion-item")) {
      // The question, and the answer when the row is open; a row holding anything richer stays drawn.
      const label = texts?.[0];
      if (!label || (texts?.length ?? 0) > 2) return null;
      const answer = texts?.[1];
      return answer
        ? make("Accordion row", { State: "Expanded" }, { Label: label, Answer: answer })
        : make("Accordion row", { State: "Collapsed" }, { Label: label });
    }
    if (has("ds-tooltip")) return text ? make("Tooltip", {}, { Label: text }) : null;
    return null;
  };
}
