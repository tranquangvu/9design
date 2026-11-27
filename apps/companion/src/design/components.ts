import type { CreatedComponent, DesignSystem } from "@9design/shared";
import type { InstanceInfo } from "../html/convert";
import { iconName } from "./system";

/**
 * The base components every project starts with, shaped like shadcn/ui's:
 * Button, Badge, Input, Checkbox, Switch, Avatar, Kbd, Separator and Alert.
 * They are drawn from the style's kit classes with render_html and become
 * real Figma component sets (variants + text properties). Afterwards kit
 * markup in any design (`<button class="ds-btn ds-btn-outline">Save</button>`)
 * becomes an instance of the matching variant instead of loose layers.
 */

export const BUTTON_VARIANTS = ["Default", "Secondary", "Outline", "Ghost", "Destructive", "Link"] as const;
export const BUTTON_SIZES = ["Sm", "Default", "Lg"] as const;
export const BADGE_VARIANTS = ["Default", "Secondary", "Outline", "Destructive"] as const;
export const ALERT_VARIANTS = ["Default", "Destructive"] as const;

const cls = (prefix: string, value: string) => (value === "Default" ? "" : `${prefix}-${value.toLowerCase()}`);

/** HTML of the component library (rendered once per apply, on the Design System page). */
export function componentsHtml(ds: DesignSystem, style: string): string {
  const icon = (name: string, c = "size-4") => `<iconify-icon icon="${iconName(ds, name)}" class="${c}"></iconify-icon>`;
  const section = (title: string, body: string) => `
  <section class="flex flex-col gap-4" data-name="${title}">
    <h2 class="text-lg font-semibold">${title}</h2>
    <div class="flex flex-wrap items-center gap-4">${body}</div>
  </section>`;
  const buttons = BUTTON_VARIANTS.flatMap((v) =>
    BUTTON_SIZES.map(
      (s) =>
        `<button class="ds-btn ${cls("ds-btn", v)} ${cls("ds-btn", s)}" data-component="Button" data-variant="Variant=${v}, Size=${s}"><span data-prop="Label">Button</span></button>`,
    ),
  ).join("");
  const badges = BADGE_VARIANTS.map(
    (v) => `<span class="ds-badge ${cls("ds-badge", v)}" data-component="Badge" data-variant="Variant=${v}"><span data-prop="Label">Badge</span></span>`,
  ).join("");
  const inputs = `
    <input class="ds-input w-64" placeholder="Placeholder" data-component="Input" data-variant="State=Placeholder">
    <input class="ds-input w-64" value="Value" data-component="Input" data-variant="State=Filled">`;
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
      ${icon("info", "size-4 mt-0.5")}
      <div class="flex flex-col gap-0.5">
        <span class="font-medium" data-prop="Title">${v === "Destructive" ? "Something went wrong" : "Heads up"}</span>
        <span class="${v === "Destructive" ? "" : "text-muted-foreground"}" data-prop="Description">${v === "Destructive" ? "Please try again in a moment." : "You can change this later in settings."}</span>
      </div>
    </div>`,
  ).join("");
  return `
<div class="flex w-[1200px] flex-col gap-10 bg-background p-12 text-foreground" data-name="Components · ${style}">
  <h1 class="text-3xl font-bold tracking-tight">Components</h1>
  ${section("Button", buttons)}
  ${section("Badge", badges)}
  ${section("Input", inputs)}
  ${section("Checkbox", checkboxes)}
  ${section("Switch", switches)}
  ${section("Avatar, Kbd, Separator", misc)}
  ${section("Alert", alerts)}
</div>`;
}

const variantOf = (classes: string[], prefix: string, values: readonly string[]) =>
  values.find((v) => v !== "Default" && classes.includes(`${prefix}-${v.toLowerCase()}`)) ?? "Default";
const textKey = (c: CreatedComponent, name: string) => Object.keys(c.properties).find((k) => k.split("#")[0] === name);
const hasOption = (c: CreatedComponent, prop: string, value: string) => c.properties[prop]?.options?.includes(value) ?? false;

/** Kit markup → instance of the project's components (null keeps it as drawn layers). */
export function instanceResolver(components: CreatedComponent[]) {
  const byName = new Map(components.map((c) => [c.name, c]));
  return ({ classes, text, field }: InstanceInfo): { componentId: string; properties: Record<string, string | boolean> } | null => {
    const has = (c: string) => classes.includes(c);
    const make = (name: string, props: Record<string, string>, texts: Record<string, string> = {}) => {
      const c = byName.get(name);
      if (!c) return null;
      for (const [k, v] of Object.entries(props)) if (!hasOption(c, k, v)) return null;
      const properties: Record<string, string | boolean> = { ...props };
      for (const [k, v] of Object.entries(texts)) {
        const key = textKey(c, k);
        if (!key) return null;
        properties[key] = v;
      }
      return { componentId: c.id, properties };
    };
    if (has("ds-btn")) {
      if (has("ds-btn-icon") || !text) return null;
      const size = has("ds-btn-sm") ? "Sm" : has("ds-btn-lg") ? "Lg" : "Default";
      return make("Button", { Variant: variantOf(classes, "ds-btn", BUTTON_VARIANTS), Size: size }, { Label: text });
    }
    if (has("ds-badge")) return text ? make("Badge", { Variant: variantOf(classes, "ds-badge", BADGE_VARIANTS) }, { Label: text }) : null;
    if (has("ds-input") && field && (field.type === "text" || field.type === "input" || field.type === "email" || field.type === "password" || field.type === "search")) {
      return make("Input", { State: field.placeholder || !field.text ? "Placeholder" : "Filled" }, field.text ? { Text: field.text } : {});
    }
    if (has("ds-checkbox")) return make("Checkbox", { Checked: has("ds-checkbox-checked") ? "True" : "False" });
    if (has("ds-switch")) return make("Switch", { Checked: has("ds-switch-on") ? "True" : "False" });
    if (has("ds-avatar")) return text && text.length <= 3 ? make("Avatar", {}, { Initials: text }) : null;
    if (has("ds-kbd")) return text ? make("Kbd", {}, { Keys: text }) : null;
    if (has("ds-separator")) return text === "" ? make("Separator", {}) : null;
    return null;
  };
}
