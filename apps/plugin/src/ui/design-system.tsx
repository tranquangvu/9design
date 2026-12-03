import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangleIcon, InfoIcon, RotateCcwIcon } from "lucide-react";
import {
  ACCENT_IDS,
  BASE_COLOR_IDS,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  ICON_LIBRARIES,
  MOBILE_PLATFORMS,
  RADII,
  STYLE_PRESETS,
  contrastIssues,
  radiusPx,
  resolveColors,
  type DesignSystem,
  type DesignSystemState,
} from "@9design/shared/design";
import { ACCENT_COLORS, BASE_COLORS, type ThemeColors, type ThemeToken } from "@9design/shared/themes";
import { isHex, isHex6 } from "@9design/shared/oklch";
import type { ClientMessage } from "@9design/shared/protocol";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select";
import { cn } from "./lib/utils";
import { Panel, Section } from "./panel";

/** Tokens offered for hand-editing (the rest follow from them or rarely matter). */
const EDITABLE: ThemeToken[] = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
];

/**
 * Design-system setup, in the spirit of shadcn/ui's project builder: pick a
 * style, colors, fonts, radius, icons and appearance, preview it live, then
 * write it into the file (variables, text styles, components, a style guide page).
 */
export function DesignSystemPanel({
  state,
  send,
  error,
  onClose,
  firstRun,
  onSkip,
  fileSystem,
  learned,
}: {
  state: DesignSystemState | null;
  /** Learned from the file's existing designs: what a project without a system starts from. */
  learned?: DesignSystem | null;
  /** The project designs with the file's own design system. */
  fileSystem?: boolean;
  send: (msg: ClientMessage) => void;
  error: string;
  onClose?: () => void;
  /** A new project: this step comes before designing pages. */
  firstRun?: boolean;
  /** Leave the step (the file already has its own styles or a team library). */
  onSkip?: () => void;
}) {
  const [ds, setDs] = useState<DesignSystem>(state?.system ?? learned ?? DEFAULT_DESIGN_SYSTEM);
  const [saving, setSaving] = useState(false);
  useEffect(() => setSaving(false), [state, error]);
  const set = <K extends keyof DesignSystem>(key: K, value: DesignSystem[K]) => setDs((d) => ({ ...d, [key]: value }));
  // Resolving a brand color runs OKLCH gamut mapping; the color inputs change `ds` many times a second.
  const colors = useMemo(() => resolveColors(ds), [ds]);
  const issues = useMemo(() => contrastIssues(colors[ds.mode]), [colors, ds.mode]);
  const [showAdvanced, setShowAdvanced] = useState(!!(ds.overrides?.light || ds.overrides?.dark));
  const [vietnamese, setVietnamese] = useState(false);
  const custom = !!ds.brandColor;
  const chooseAccent = (accent: DesignSystem["accent"]) => setDs((d) => ({ ...d, accent, brandColor: null }));
  const chooseBrand = (hex: string) => setDs((d) => ({ ...d, accent: null, brandColor: hex.toUpperCase() }));
  const setOverride = (token: ThemeToken, value: string | null) =>
    setDs((d) => {
      const mode = { ...(d.overrides?.[d.mode] ?? {}) } as Partial<ThemeColors>;
      if (value) mode[token] = value.toUpperCase();
      else delete mode[token];
      const overrides = { ...(d.overrides ?? {}), [d.mode]: mode };
      if (!Object.keys(mode).length) delete overrides[d.mode];
      return { ...d, overrides };
    });
  const save = (apply: boolean, system: DesignSystem = ds) => {
    setSaving(true);
    send({ type: "set_design_system", system, apply });
  };

  return (
    <Panel
      title={firstRun ? "Start with the design system" : "Design system"}
      onClose={firstRun ? undefined : onClose}
      footer={
        <>
          {firstRun ? (
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto"
              disabled={saving}
              title="Apply the defaults (Vega, neutral, Inter); change them any time"
              onClick={() => save(true, DEFAULT_DESIGN_SYSTEM)}
            >
              Quick start
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={saving} onClick={() => save(false)}>
              Save only
            </Button>
          )}
          <Button size="sm" disabled={saving} onClick={() => save(true)}>
            {saving ? "Applying…" : state?.appliedAt ? "Save & update file" : "Save & apply to file"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {firstRun && (
          <div className="flex flex-col gap-1.5 text-sm">
            <p>
              Pick the style, colors, fonts and radius first. Applying draws the Design System page (tokens, text
              styles, components), and every page you design afterwards uses it, so the screens look like one product.
            </p>
            <p className="text-xs text-muted-foreground">
              Matching an existing brand? Use Quick start, then type{" "}
              <code className="rounded bg-muted px-1">/brand https://…</code> to take its colors and fonts.{" "}
              {onSkip && (
                <button className="underline underline-offset-2 hover:text-foreground" onClick={onSkip}>
                  This file already has its own styles
                </button>
              )}
            </p>
          </div>
        )}
        {learned && !state && !fileSystem && (
          <Alert>
            <InfoIcon />
            <AlertDescription>
              Learned from the designs already in this file: their fonts, colors, radius and density. Adjust anything,
              then apply it so new screens match the old ones.
            </AlertDescription>
          </Alert>
        )}
        {fileSystem && !state?.appliedAt && (
          <Alert>
            <InfoIcon />
            <AlertDescription>
              The agent designs with this file&apos;s own design system: its variables, styles and components. Applying
              one here adds 9design&apos;s next to it instead (never over styles of the same name).
            </AlertDescription>
          </Alert>
        )}
        <Preview ds={ds} colors={colors[ds.mode]} />
        {issues.length > 0 && (
          <Alert variant="warning">
            <AlertTriangleIcon />
            <AlertDescription className="text-warning">
              Low contrast ({ds.mode}): {issues.join("; ")}. Text may be hard to read.
            </AlertDescription>
          </Alert>
        )}
        {error && <p className="text-sm text-destructive-foreground">{error}</p>}
        <p className="text-xs text-muted-foreground">
          {state?.appliedAt
            ? `Applied ${new Date(state.appliedAt).toLocaleString()}. Changes update the same variables, styles and components.`
            : "The agent designs with these choices. Applying writes Tailwind-named variables (Light/Dark), text and effect styles, base components and a style guide page into this file."}
        </p>
      </div>

      <Section title="Style">
        <div className="grid grid-cols-2 gap-2">
          {STYLE_PRESETS.map((s) => (
            <Choice
              key={s.id}
              on={ds.style === s.id}
              onClick={() => set("style", s.id)}
              className="flex-col items-start gap-0.5 p-2.5 text-left"
            >
              <span className="font-medium">{s.title}</span>
              <span className="text-xs text-muted-foreground">{s.description}</span>
            </Choice>
          ))}
        </div>
      </Section>

      <Section title="Base color">
        <div className="grid grid-cols-6 gap-1">
          {BASE_COLOR_IDS.map((id) => (
            <Swatch
              key={id}
              label={BASE_COLORS[id].title}
              color={BASE_COLORS[id][ds.mode]["muted-foreground"]}
              on={ds.baseColor === id}
              onClick={() => set("baseColor", id)}
            />
          ))}
        </div>
      </Section>

      <Section title="Theme">
        <div className="grid grid-cols-6 gap-1">
          <Swatch
            label="Base"
            color={BASE_COLORS[ds.baseColor][ds.mode].primary}
            on={ds.accent === null && !custom}
            onClick={() => chooseAccent(null)}
          />
          {ACCENT_IDS.map((id) => (
            <Swatch
              key={id}
              label={ACCENT_COLORS[id].title}
              color={(ACCENT_COLORS[id][ds.mode] as { primary?: string }).primary ?? colors[ds.mode].primary}
              on={ds.accent === id && !custom}
              onClick={() => chooseAccent(id)}
            />
          ))}
          <label
            title="Pick your own brand color"
            className={cn(
              "relative flex cursor-pointer flex-col items-center gap-1 rounded-md border border-transparent py-1 hover:bg-accent",
              custom && "border-ring",
            )}
          >
            <span
              className="size-6 rounded-full shadow-[inset_0_0_0_1px_var(--swatch-edge)]"
              style={{
                background: custom ? ds.brandColor! : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
              }}
            />
            <span className="text-[10px]">Custom</span>
            <input
              type="color"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              value={ds.brandColor ?? colors.light.primary.slice(0, 7)}
              onChange={(e) => chooseBrand(e.target.value)}
            />
          </label>
        </div>
        {custom && (
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-xs text-muted-foreground">Brand color</Label>
            <HexInput value={ds.brandColor!} onCommit={(v) => isHex6(v) && chooseBrand(v)} sixOnly />
            <span className="text-xs text-muted-foreground">
              Primary, charts, ring and sidebar are generated from it for light and dark.
            </span>
          </div>
        )}
      </Section>

      <Section
        title="Colors"
        action={
          <Button variant="ghost" size="xs" onClick={() => setShowAdvanced(!showAdvanced)}>
            {showAdvanced ? "Hide" : "Edit"} individual colors ({ds.mode})
          </Button>
        }
      >
        {showAdvanced && (
          <div className="flex flex-col gap-1">
            {EDITABLE.map((token) => {
              const own = ds.overrides?.[ds.mode]?.[token];
              const value = colors[ds.mode][token];
              return (
                <div key={token} className="flex items-center gap-2">
                  <label
                    className="relative size-6 shrink-0 cursor-pointer rounded-md shadow-[inset_0_0_0_1px_var(--swatch-edge)]"
                    style={{ background: value }}
                  >
                    <input
                      type="color"
                      className="absolute inset-0 size-full cursor-pointer opacity-0"
                      value={value.slice(0, 7)}
                      onChange={(e) => setOverride(token, e.target.value)}
                    />
                  </label>
                  <span className={cn("flex-1 text-sm", own && "font-semibold")}>{token}</span>
                  <HexInput value={value} onCommit={(v) => isHex(v) && setOverride(token, v)} />
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title="Reset to theme"
                    disabled={!own}
                    onClick={() => setOverride(token, null)}
                  >
                    <RotateCcwIcon />
                  </Button>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground">
              Edits apply to the {ds.mode} appearance; switch Appearance below to edit the other one. #RRGGBBAA adds
              transparency.
            </p>
          </div>
        )}
      </Section>

      <Section
        title="Fonts"
        action={
          <Choice on={vietnamese} onClick={() => setVietnamese(!vietnamese)} className="h-6 px-2 text-xs">
            Vietnamese only
          </Choice>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Body</Label>
            <FontSelect value={ds.font} onChange={(f) => set("font", f ?? ds.font)} vietnamese={vietnamese} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Headings</Label>
            <FontSelect
              value={ds.headingFont}
              onChange={(f) => set("headingFont", f)}
              allowSame
              vietnamese={vietnamese}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {FONTS.length} Google Fonts, all available in Figma. <span className="font-medium">VI</span> = includes
          Vietnamese.
        </p>
      </Section>

      <Section title="Radius">
        <Choices
          options={RADII.map((r) => [String(r), String(r)] as const)}
          value={String(ds.radius)}
          onChange={(v) => set("radius", Number(v))}
        />
      </Section>

      <Section title="Icons">
        <Choices
          options={ICON_LIBRARIES.map((i) => [i.id, i.title] as const)}
          value={ds.icons}
          onChange={(v) => set("icons", v as DesignSystem["icons"])}
        />
      </Section>

      <Section title="App platforms">
        <div className="flex flex-wrap gap-1.5">
          {MOBILE_PLATFORMS.map((p) => {
            const on = ds.platforms?.includes(p.id) ?? false;
            return (
              <Choice
                key={p.id}
                on={on}
                onClick={() =>
                  set(
                    "platforms",
                    on ? (ds.platforms ?? []).filter((x) => x !== p.id) : [...(ds.platforms ?? []), p.id],
                  )
                }
                className="h-8 px-3"
              >
                {p.title}
              </Choice>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Adds native components (navigation and tab bars, lists, buttons, switches) in your colors for app screens.
        </p>
      </Section>

      <Section title="Appearance">
        <Choices
          options={[
            ["light", "Light"],
            ["dark", "Dark"],
          ]}
          value={ds.mode}
          onChange={(v) => set("mode", v as DesignSystem["mode"])}
        />
      </Section>
    </Panel>
  );
}

/** A selectable tile (style presets, chips). */
function Choice({
  on,
  onClick,
  className,
  children,
}: {
  on: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center rounded-md border bg-background text-sm transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
        on && "border-ring ring-1 ring-ring",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Choices({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [string, string])[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([id, label]) => (
        <Choice key={id} on={value === id} onClick={() => onChange(id)} className="h-8 px-3">
          {label}
        </Choice>
      ))}
    </div>
  );
}

function Swatch({ label, color, on, onClick }: { label: string; color: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-1 rounded-md border border-transparent py-1 outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50",
        on && "border-ring",
      )}
    >
      <span className="size-6 rounded-full shadow-[inset_0_0_0_1px_var(--swatch-edge)]" style={{ background: color }} />
      <span className="max-w-full truncate text-[10px]">{label}</span>
    </button>
  );
}

/** Hex text field that commits on blur or Enter, so typing a partial value never breaks the theme. */
function HexInput({ value, onCommit, sixOnly }: { value: string; onCommit: (v: string) => void; sixOnly?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = (draft.startsWith("#") ? draft : `#${draft}`).trim().toUpperCase();
    if (sixOnly ? isHex6(v) : isHex(v)) onCommit(v);
    else setDraft(value);
  };
  return (
    <Input
      className="h-7 w-24 px-2 font-mono text-xs"
      value={draft}
      maxLength={9}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}

const SAME = "__same__";

const FONT_GROUPS = [
  ["sans", "Sans"],
  ["serif", "Serif"],
  ["display", "Display"],
  ["mono", "Mono"],
] as const;

function FontSelect({
  value,
  onChange,
  allowSame,
  vietnamese,
}: {
  value: string | null;
  onChange: (f: string | null) => void;
  allowSame?: boolean;
  vietnamese?: boolean;
}) {
  // The current choice stays listed even when the filter would hide it.
  const shown = FONTS.filter((f) => !vietnamese || f.vietnamese || f.family === value);
  return (
    <Select value={value ?? SAME} onValueChange={(v) => typeof v === "string" && onChange(v === SAME ? null : v)}>
      <SelectTrigger size="sm" className="w-full">
        <SelectValue>{(v: string) => (v === SAME ? "Same as body" : v)}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {allowSame && <SelectItem value={SAME}>Same as body</SelectItem>}
        {FONT_GROUPS.map(([kind, title]) => {
          const fonts = shown.filter((f) => f.kind === kind);
          if (!fonts.length) return null;
          return (
            <SelectGroup key={kind}>
              <SelectLabel>{title}</SelectLabel>
              {fonts.map((f) => (
                <SelectItem key={f.family} value={f.family}>
                  <span
                    style={{
                      fontFamily: `"${f.family}", ${kind === "mono" ? "monospace" : kind === "serif" ? "serif" : "sans-serif"}`,
                    }}
                  >
                    {f.family}
                  </span>
                  {f.vietnamese && <span className="text-[10px] font-medium text-muted-foreground">VI</span>}
                  {f.weights[0] === f.weights[1] && <span className="text-[10px] text-muted-foreground">1 weight</span>}
                </SelectItem>
              ))}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}

/** A small live sample: card, field, buttons, badge and switch in the chosen style and colors. */
function Preview({ ds, colors: c }: { ds: DesignSystem; colors: ThemeColors }) {
  const p = STYLE_PRESETS.find((s) => s.id === ds.style)!.preview as (typeof STYLE_PRESETS)[number]["preview"] & {
    upper?: boolean;
    filledInputs?: boolean;
    underlineInputs?: boolean;
    shadow?: string;
  };
  const r = (key: Parameters<typeof radiusPx>[0], h = 0) => `${radiusPx(key, ds.radius, h)}px`;
  const font = `"${ds.font}", Inter, system-ui, sans-serif`;
  const heading = `"${ds.headingFont ?? ds.font}", Inter, system-ui, sans-serif`;
  const shadow =
    { xs: "0 1px 2px rgba(0,0,0,.05)", sm: "0 1px 3px rgba(0,0,0,.1)", md: "0 4px 12px rgba(0,0,0,.1)" }[
      p.shadow ?? ""
    ] ?? "none";
  const label = (t: string) => (p.upper ? t.toUpperCase() : t);
  const button = (bg: string, fg: string, border = "transparent"): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    height: `${p.control}px`,
    padding: `0 ${p.upper ? 20 : 12}px`,
    borderRadius: r(p.controlRadius, p.control),
    background: bg,
    color: fg,
    border: `1px solid ${border}`,
    fontSize: `${p.fontSize}px`,
    fontWeight: p.upper ? 600 : 500,
    letterSpacing: p.upper ? "0.1em" : "normal",
    fontFamily: font,
    whiteSpace: "nowrap",
  });
  return (
    <div className="rounded-lg border p-4" style={{ background: c.background, color: c.foreground, fontFamily: font }}>
      <div
        style={{
          background: c.card,
          color: c["card-foreground"],
          borderRadius: r(p.cardRadius),
          padding: `${p.cardPadding * 0.75}px`,
          boxShadow: shadow === "none" ? `0 0 0 1px ${c.border}` : `0 0 0 1px ${c.border}, ${shadow}`,
          display: "flex",
          flexDirection: "column",
          gap: `${Math.max(8, p.cardPadding / 2)}px`,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div>
            <div
              style={{
                fontFamily: heading,
                fontWeight: 600,
                fontSize: `${p.fontSize + 2}px`,
                textTransform: p.upper ? "uppercase" : "none",
                letterSpacing: p.upper ? "0.06em" : "normal",
              }}
            >
              Create project
            </div>
            <div style={{ color: c["muted-foreground"], fontSize: `${p.fontSize}px` }}>Deploy in one click.</div>
          </div>
          <span
            style={{
              background: c.primary,
              color: c["primary-foreground"],
              borderRadius: r(p.upper ? "none" : "4xl", 20),
              padding: "2px 8px",
              fontSize: "11px",
              fontWeight: 500,
            }}
          >
            {label("New")}
          </span>
        </div>
        <div
          style={{
            height: `${p.control}px`,
            borderRadius: p.underlineInputs ? "0" : r(p.inputRadius, p.control),
            border: p.underlineInputs ? "none" : `1px solid ${p.filledInputs ? "transparent" : c.input}`,
            borderBottom: `1px solid ${p.filledInputs && !p.underlineInputs ? "transparent" : c.input}`,
            background: p.filledInputs ? c.muted : "transparent",
            padding: p.underlineInputs ? "0" : "0 10px",
            display: "flex",
            alignItems: "center",
            color: c["muted-foreground"],
            fontSize: `${p.fontSize}px`,
          }}
        >
          my-first-app
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <span style={button(c.primary, c["primary-foreground"])}>{label("Deploy")}</span>
          <span style={button(c.background, c.foreground, c.border)}>{label("Cancel")}</span>
          <span style={{ flex: 1 }} />
          <span
            style={{
              width: "32px",
              height: "18px",
              borderRadius: p.controlRadius === "none" ? "0" : "999px",
              background: c.primary,
              display: "flex",
              justifyContent: "flex-end",
              padding: "1px",
            }}
          >
            <span
              style={{
                width: "16px",
                height: "16px",
                borderRadius: p.controlRadius === "none" ? "0" : "999px",
                background: c.background,
              }}
            />
          </span>
        </div>
      </div>
    </div>
  );
}
