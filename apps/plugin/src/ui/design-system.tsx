import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  InfoIcon,
  MonitorIcon,
  RotateCcwIcon,
  SearchIcon,
  SmartphoneIcon,
} from "lucide-react";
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
  type MobilePlatform,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { cn } from "./lib/utils";
import { MobilePreview } from "./mobile-preview";
import { Panel, Section } from "./panel";

/** What each app platform's kit brings (the Platform tiles). */
const PLATFORM_NOTES: Record<MobilePlatform, string> = {
  ios: "Apple's guidelines: large titles, grouped lists, tab bar, iOS switches.",
  android: "Material 3: top app bar, navigation bar, chips, FAB, tonal buttons.",
};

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
  const [target, setTarget] = useState<"web" | "mobile">("web");
  const platforms = ds.platforms ?? [];
  const [previewed, setPreviewed] = useState<MobilePlatform>(platforms[0] ?? "ios");
  // The previewed platform, unless it was switched off.
  const shown = platforms.length && !platforms.includes(previewed) ? platforms[0]! : previewed;
  const save = (apply: boolean, system: DesignSystem = ds) => {
    setSaving(true);
    send({ type: "set_design_system", system, apply });
  };

  const status = (
    <>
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
    </>
  );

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
      <div className="flex flex-col gap-3 empty:hidden">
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
      </div>

      <Tabs value={target} onValueChange={(v) => setTarget(v as typeof target)} className="gap-3">
        <TabsList className="w-full">
          <TabsTrigger value="web">
            <MonitorIcon />
            Web
          </TabsTrigger>
          <TabsTrigger value="mobile">
            <SmartphoneIcon />
            Mobile app
          </TabsTrigger>
        </TabsList>

        <TabsContent value="web" className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <Preview ds={ds} colors={colors[ds.mode]} />
            {status}
          </div>
          <Section
            title="Style"
            description="How web components look (shadcn/ui styles). App screens use their platform's components instead."
          >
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
        </TabsContent>

        <TabsContent value="mobile" className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            {platforms.length > 1 && (
              <Choices
                options={MOBILE_PLATFORMS.map((p) => [p.id, p.id === "ios" ? "iOS" : "Android"] as const)}
                value={shown}
                onChange={(v) => setPreviewed(v as MobilePlatform)}
              />
            )}
            <MobilePreview ds={ds} colors={colors[ds.mode]} platform={shown} />
            {!platforms.length && (
              <Alert>
                <InfoIcon />
                <AlertDescription>
                  No platform picked yet, so app screens would use the web components. Pick iOS, Android or both below.
                </AlertDescription>
              </Alert>
            )}
            {status}
          </div>
          <Section
            title="Platform"
            description="Native components for app screens (navigation and tab bars, lists, buttons, switches), drawn in the colors, fonts and radius below."
          >
            <div className="grid grid-cols-2 gap-2">
              {MOBILE_PLATFORMS.map((p) => {
                const on = platforms.includes(p.id);
                return (
                  <Choice
                    key={p.id}
                    on={on}
                    onClick={() => {
                      set("platforms", on ? platforms.filter((x) => x !== p.id) : [...platforms, p.id]);
                      if (!on) setPreviewed(p.id);
                    }}
                    className="flex-col items-start gap-0.5 p-2.5 text-left"
                  >
                    <span className="font-medium">{p.title}</span>
                    <span className="text-xs text-muted-foreground">{PLATFORM_NOTES[p.id]}</span>
                  </Choice>
                );
              })}
            </div>
          </Section>
        </TabsContent>
      </Tabs>

      <p className="-mb-3 text-xs text-muted-foreground">
        Shared by web and app screens, so both look like one product:
      </p>

      <Section
        title="Base color"
        description="The grays behind every design: page and card backgrounds, borders, dividers and secondary text. Pick a warm, cool or tinted gray to set the mood."
      >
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

      <Section
        title="Theme"
        description="Your brand color, on top of the grays: buttons, links, badges, switches, progress and charts. Base keeps them near-black (or white in dark mode)."
      >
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
          <Button variant="outline" size="xs" onClick={() => setShowAdvanced(!showAdvanced)}>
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

      <Section title="Fonts">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Body</Label>
            <FontSelect value={ds.font} onChange={(f) => set("font", f ?? ds.font)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Headings</Label>
            <FontSelect value={ds.headingFont} onChange={(f) => set("headingFont", f)} allowSame />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{FONTS.length} Google Fonts, all available in Figma.</p>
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
}: {
  value: string | null;
  onChange: (f: string | null) => void;
  allowSame?: boolean;
}) {
  return (
    <Select value={value ?? SAME} onValueChange={(v) => typeof v === "string" && onChange(v === SAME ? null : v)}>
      <SelectTrigger size="sm" className="w-full">
        <SelectValue>{(v: string) => (v === SAME ? "Same as body" : v)}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {allowSame && <SelectItem value={SAME}>Same as body</SelectItem>}
        {FONT_GROUPS.map(([kind, title]) => {
          const fonts = FONTS.filter((f) => f.kind === kind);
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

/**
 * A small live sample in the chosen style and colors: fields, buttons, a badge and a switch, then on
 * request tabs, a breadcrumb, search, checkboxes, a slider, a progress bar, an alert, badges and
 * pagination. Muted surfaces and gray text show the base color, the rest the theme.
 */
function Preview({ ds, colors: c }: { ds: DesignSystem; colors: ThemeColors }) {
  const preset = STYLE_PRESETS.find((s) => s.id === ds.style)!.preview as (typeof STYLE_PRESETS)[number]["preview"] & {
    upper?: boolean;
    filledInputs?: boolean;
    underlineInputs?: boolean;
    shadow?: string;
  };
  // Every component at the style's sm size (one step under its default control), so the sample
  // stays short; text keeps the style's own size, with one smaller step for labels and captions.
  const p = { ...preset, control: preset.control - 4, cardPadding: Math.round(preset.cardPadding * 0.75) };
  const fs = (step = 0) => `${Math.max(10, p.fontSize + step)}px`;
  const r = (key: Parameters<typeof radiusPx>[0], h = 0) => `${radiusPx(key, ds.radius, h)}px`;
  const font = `"${ds.font}", Inter, system-ui, sans-serif`;
  const heading = `"${ds.headingFont ?? ds.font}", Inter, system-ui, sans-serif`;
  const shadow =
    { xs: "0 1px 2px rgba(0,0,0,.05)", sm: "0 1px 3px rgba(0,0,0,.1)", md: "0 4px 12px rgba(0,0,0,.1)" }[
      p.shadow ?? ""
    ] ?? "none";
  // A short sample by default, so the settings below stay in view; the rest on request.
  const [more, setMore] = useState(false);
  const label = (t: string) => (p.upper ? t.toUpperCase() : t);
  const pad = p.cardPadding * 0.75;
  const button = (bg: string, fg: string, border = "transparent"): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    height: `${p.control}px`,
    padding: `0 ${p.upper ? 14 : 10}px`,
    borderRadius: r(p.controlRadius, p.control),
    background: bg,
    color: fg,
    border: `1px solid ${border}`,
    fontSize: fs(),
    fontWeight: p.upper ? 600 : 500,
    letterSpacing: p.upper ? "0.1em" : "normal",
    fontFamily: font,
    whiteSpace: "nowrap",
  });
  const card: CSSProperties = {
    background: c.card,
    color: c["card-foreground"],
    borderRadius: r(p.cardRadius),
    padding: `${pad}px`,
    boxShadow: shadow === "none" ? `0 0 0 1px ${c.border}` : `0 0 0 1px ${c.border}, ${shadow}`,
    display: "flex",
    flexDirection: "column",
    gap: `${Math.max(8, p.cardPadding / 2)}px`,
  };
  const title = (size = p.fontSize + 2): CSSProperties => ({
    fontFamily: heading,
    fontWeight: 600,
    fontSize: `${size}px`,
    textTransform: p.upper ? "uppercase" : "none",
    letterSpacing: p.upper ? "0.06em" : "normal",
  });
  const small = { color: c["muted-foreground"], fontSize: fs(-1) };
  const badge = (bg: string, fg: string, border = "transparent"): CSSProperties => ({
    background: bg,
    color: fg,
    border: `1px solid ${border}`,
    borderRadius: r(p.upper ? "none" : "4xl", 20),
    padding: "1px 8px",
    fontSize: fs(-2),
    fontWeight: 500,
    whiteSpace: "nowrap",
  });
  const round = p.controlRadius === "none" ? "0" : "999px";
  const box = (on: boolean, radio = false): CSSProperties => ({
    width: "14px",
    height: "14px",
    flex: "none",
    borderRadius: radio ? "999px" : p.controlRadius === "none" ? "0" : "4px",
    border: `1px solid ${on ? c.primary : c.input}`,
    background: on && !radio ? c.primary : "transparent",
    color: c["primary-foreground"],
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "10px",
    lineHeight: 1,
    boxShadow: on && radio ? `inset 0 0 0 3px ${c.card}, inset 0 0 0 7px ${c.primary}` : "none",
  });
  const field: CSSProperties = {
    height: `${p.control}px`,
    borderRadius: p.underlineInputs ? "0" : r(p.inputRadius, p.control),
    border: p.underlineInputs ? "none" : `1px solid ${p.filledInputs ? "transparent" : c.input}`,
    borderBottom: `1px solid ${p.filledInputs && !p.underlineInputs ? "transparent" : c.input}`,
    background: p.filledInputs ? c.muted : "transparent",
    padding: p.underlineInputs ? "0" : "0 10px",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    color: c["muted-foreground"],
    fontSize: fs(),
    minWidth: 0,
  };
  const fieldLabel: CSSProperties = {
    marginBottom: "4px",
    fontSize: fs(-1),
    fontWeight: p.upper ? 600 : 500,
    letterSpacing: p.upper ? "0.08em" : "normal",
  };
  const row = (gap = 8): CSSProperties => ({ display: "flex", alignItems: "center", gap: `${gap}px` });

  return (
    <div className="flex flex-col items-start gap-1">
      <div
        className="flex w-full flex-col gap-3 rounded-lg border p-4"
        style={{ background: c.background, color: c.foreground, fontFamily: font, fontSize: fs() }}
      >
        <div style={card}>
          <div style={{ ...row(), justifyContent: "space-between" }}>
            <div>
              <div style={title()}>Create project</div>
              <div style={{ color: c["muted-foreground"] }}>Deploy in one click.</div>
            </div>
            <span style={badge(c.primary, c["primary-foreground"])}>{label("New")}</span>
          </div>
          {/* Labelled fields, so an underlined (Sera) or borderless input still reads as one. */}
          <div style={{ ...row(), alignItems: "flex-end" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={fieldLabel}>{label("Project name")}</div>
              <div style={field}>my-first-app</div>
            </div>
            <div style={{ width: "40%" }}>
              <div style={fieldLabel}>{label("Environment")}</div>
              <div style={{ ...field, justifyContent: "space-between", color: c.foreground }}>
                Production <span style={{ color: c["muted-foreground"] }}>▾</span>
              </div>
            </div>
          </div>
          <div style={row()}>
            <span style={button(c.primary, c["primary-foreground"])}>{label("Deploy")}</span>
            <span style={button(c.background, c.foreground, c.border)}>{label("Cancel")}</span>
            <span style={{ flex: 1 }} />
            <span
              style={{
                width: "30px",
                height: "16px",
                borderRadius: round,
                background: c.primary,
                display: "flex",
                justifyContent: "flex-end",
                padding: "1px",
              }}
            >
              <span style={{ width: "14px", height: "14px", borderRadius: round, background: c.background }} />
            </span>
          </div>
          <div
            style={{
              ...small,
              margin: `0 -${pad}px -${pad}px`,
              padding: `8px ${pad}px`,
              borderTop: `1px solid ${c.border}`,
              background: c.muted,
              borderRadius: `0 0 ${r(p.cardRadius)} ${r(p.cardRadius)}`,
            }}
          >
            Last deployed 2 hours ago
          </div>
        </div>

        {more && (
          <div style={card}>
            <div
              style={{
                ...row(2),
                alignSelf: "flex-start",
                padding: "2px",
                background: c.muted,
                borderRadius: r(p.controlRadius, p.control),
              }}
            >
              {["Members", "Invites", "Billing"].map((t, i) => (
                <span
                  key={t}
                  style={{
                    padding: "3px 10px",
                    borderRadius: r(p.controlRadius, 22),
                    background: i === 0 ? c.background : "transparent",
                    color: i === 0 ? c.foreground : c["muted-foreground"],
                    boxShadow: i === 0 ? `0 1px 2px rgba(0,0,0,.08)` : "none",
                    fontWeight: 500,
                    fontSize: fs(-1),
                  }}
                >
                  {label(t)}
                </span>
              ))}
            </div>
            <div style={{ ...row(6), ...small }}>
              <span>Home</span>/<span>Projects</span>/
              <span style={{ color: c.foreground, fontWeight: 500 }}>Northstay</span>
            </div>
            <div style={{ ...field, gap: "8px" }}>
              <SearchIcon size={14} style={{ flex: "none" }} />
              <span style={{ flex: 1 }}>Search projects…</span>
              <span
                style={{
                  padding: "0 5px",
                  borderRadius: r("sm", 16),
                  border: `1px solid ${c.border}`,
                  background: c.muted,
                  fontSize: "10px",
                  lineHeight: "16px",
                }}
              >
                ⌘K
              </span>
            </div>
            <div style={{ ...row(16), flexWrap: "wrap" }}>
              <span style={row(6)}>
                <span style={box(true)}>✓</span>Email alerts
              </span>
              <span style={row(6)}>
                <span style={box(false)} />
                Weekly report
              </span>
              <span style={row(6)}>
                <span style={box(true, true)} />
                Monthly
              </span>
            </div>
            <div style={{ ...row(10), ...small }}>
              <span>Volume</span>
              <div style={{ flex: 1, position: "relative", height: "6px", borderRadius: round, background: c.muted }}>
                <div style={{ width: "40%", height: "100%", borderRadius: round, background: c.primary }} />
                <span
                  style={{
                    position: "absolute",
                    left: "40%",
                    top: "50%",
                    width: "14px",
                    height: "14px",
                    margin: "-7px 0 0 -7px",
                    borderRadius: "999px",
                    background: c.background,
                    border: `2px solid ${c.primary}`,
                  }}
                />
              </div>
            </div>
            <div>
              <div style={{ ...row(), justifyContent: "space-between", ...small, marginBottom: "4px" }}>
                <span>Storage</span>
                <span>72%</span>
              </div>
              <div style={{ height: "6px", borderRadius: round, background: c.muted, overflow: "hidden" }}>
                <div style={{ width: "72%", height: "100%", borderRadius: round, background: c.primary }} />
              </div>
            </div>
            <div
              style={{
                ...row(8),
                alignItems: "flex-start",
                padding: "8px 10px",
                border: `1px solid ${c.border}`,
                borderRadius: r(p.inputRadius),
              }}
            >
              <InfoIcon size={14} style={{ flex: "none", marginTop: "2px", color: c.primary }} />
              <div>
                <div style={{ fontWeight: 500 }}>Heads up</div>
                <div style={small}>Your trial ends in 3 days.</div>
              </div>
            </div>
            <div style={{ ...row(6), flexWrap: "wrap" }}>
              <span style={badge(c.primary, c["primary-foreground"])}>{label("Live")}</span>
              <span style={badge(c.secondary, c["secondary-foreground"])}>{label("Draft")}</span>
              <span style={badge("transparent", c.foreground, c.border)}>{label("Archived")}</span>
              <span style={badge(c.destructive, "#fff")}>{label("Failed")}</span>
            </div>
            <div style={row(4)}>
              {["‹", "1", "2", "3", "›"].map((t, i) => (
                <span
                  key={t}
                  style={{
                    width: `${p.control}px`,
                    height: `${p.control}px`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: r(p.controlRadius, p.control),
                    border: `1px solid ${i === 1 ? c.border : "transparent"}`,
                    color: i === 0 || i === 4 ? c["muted-foreground"] : c.foreground,
                    fontSize: fs(-1),
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
            <div style={{ ...row(), justifyContent: "flex-end" }}>
              <span style={button("transparent", c.foreground)}>{label("Skip")}</span>
              <span style={button(c.destructive, "#fff")}>{label("Delete")}</span>
              <span style={button(c.secondary, c["secondary-foreground"])}>{label("Invite")}</span>
            </div>
          </div>
        )}
      </div>
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setMore(!more)}>
        <ChevronDownIcon className={more ? "rotate-180" : undefined} />
        {more ? "Fewer components" : "More components"}
      </Button>
    </div>
  );
}
