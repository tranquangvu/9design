import { useEffect, useState } from "preact/hooks";
import {
  ACCENT_COLORS,
  ACCENT_IDS,
  BASE_COLORS,
  BASE_COLOR_IDS,
  DEFAULT_DESIGN_SYSTEM,
  FONTS,
  ICON_LIBRARIES,
  RADII,
  STYLE_PRESETS,
  contrastIssues,
  isHex,
  isHex6,
  radiusPx,
  resolveColors,
  type ClientMessage,
  type DesignSystem,
  type DesignSystemState,
  type ThemeColors,
  type ThemeToken,
} from "@9design/shared";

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
 * write it into the file (variables, text styles, a style guide page).
 */
export function DesignSystemPanel({
  state,
  send,
  error,
  onClose,
}: {
  state: DesignSystemState | null;
  send: (msg: ClientMessage) => void;
  error: string;
  onClose: () => void;
}) {
  const [ds, setDs] = useState<DesignSystem>(state?.system ?? DEFAULT_DESIGN_SYSTEM);
  const [saving, setSaving] = useState(false);
  useEffect(() => setSaving(false), [state, error]);
  const set = <K extends keyof DesignSystem>(key: K, value: DesignSystem[K]) => setDs((d) => ({ ...d, [key]: value }));
  const colors = resolveColors(ds);
  const issues = contrastIssues(colors[ds.mode]);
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
  const save = (apply: boolean) => {
    setSaving(true);
    send({ type: "set_design_system", system: ds, apply });
  };

  return (
    <div class="panel">
      <header>
        <strong class="grow">Design system</strong>
        <button class="ghost" onClick={onClose}>
          Done
        </button>
      </header>
      <div class="panel-body ds">
        <Preview ds={ds} />
        {issues.length > 0 && (
          <p class="warn small">
            Low contrast ({ds.mode}): {issues.join("; ")}. Text may be hard to read.
          </p>
        )}
        {error && <p class="error small">{error}</p>}
        <p class="muted small">
          {state?.appliedAt
            ? `Applied ${new Date(state.appliedAt).toLocaleString()}. Changes update the same variables and styles.`
            : "The agent designs with these choices. Applying writes Theme variables (Light/Dark), text styles and a style guide page into this file."}
        </p>

        <Group title="Style">
          <div class="ds-styles">
            {STYLE_PRESETS.map((s) => (
              <button class={`ds-option ${ds.style === s.id ? "on" : ""}`} onClick={() => set("style", s.id)}>
                <strong>{s.title}</strong>
                <span class="muted small">{s.description}</span>
              </button>
            ))}
          </div>
        </Group>

        <Group title="Base color">
          <div class="ds-swatches">
            {BASE_COLOR_IDS.map((id) => (
              <Swatch
                label={BASE_COLORS[id].title}
                color={BASE_COLORS[id][ds.mode]["muted-foreground"]}
                on={ds.baseColor === id}
                onClick={() => set("baseColor", id)}
              />
            ))}
          </div>
        </Group>

        <Group title="Theme">
          <div class="ds-swatches">
            <Swatch label="Base" color={BASE_COLORS[ds.baseColor][ds.mode].primary} on={ds.accent === null && !custom} onClick={() => chooseAccent(null)} />
            {ACCENT_IDS.map((id) => (
              <Swatch
                label={ACCENT_COLORS[id].title}
                color={(ACCENT_COLORS[id][ds.mode] as { primary?: string }).primary ?? colors[ds.mode].primary}
                on={ds.accent === id && !custom}
                onClick={() => chooseAccent(id)}
              />
            ))}
            <label class={`ds-swatch ds-custom ${custom ? "on" : ""}`} title="Pick your own brand color">
              <span style={{ background: custom ? ds.brandColor! : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }} />
              <span class="small">Custom</span>
              <input
                type="color"
                value={ds.brandColor ?? colors.light.primary.slice(0, 7)}
                onInput={(e) => chooseBrand((e.target as HTMLInputElement).value)}
              />
            </label>
          </div>
          {custom && (
            <div class="ds-brand">
              <span class="muted small">Brand color</span>
              <HexInput value={ds.brandColor!} onChange={(v) => isHex6(v) && chooseBrand(v)} sixOnly />
              <span class="muted small">Primary, charts, ring and sidebar are generated from it for light and dark.</span>
            </div>
          )}
        </Group>

        <Group title="Colors">
          <button class="ghost ds-advanced" onClick={() => setShowAdvanced(!showAdvanced)}>
            {showAdvanced ? "Hide" : "Edit"} individual colors ({ds.mode})
          </button>
          {showAdvanced && (
            <div class="ds-tokens">
              {EDITABLE.map((token) => {
                const own = ds.overrides?.[ds.mode]?.[token];
                const value = colors[ds.mode][token];
                return (
                  <div class={`ds-token ${own ? "edited" : ""}`}>
                    <label class="ds-token-swatch" style={{ background: value }}>
                      <input type="color" value={value.slice(0, 7)} onInput={(e) => setOverride(token, (e.target as HTMLInputElement).value)} />
                    </label>
                    <span class="grow small">{token}</span>
                    <HexInput value={value} onChange={(v) => isHex(v) && setOverride(token, v)} />
                    <button class="ghost icon" title="Reset to theme" disabled={!own} onClick={() => setOverride(token, null)}>
                      ↺
                    </button>
                  </div>
                );
              })}
              <p class="muted small">Edits apply to the {ds.mode} appearance; switch Appearance below to edit the other one. #RRGGBBAA adds transparency.</p>
            </div>
          )}
        </Group>

        <div class="ds-row">
          <Group title="Font">
            <FontSelect value={ds.font} onChange={(f) => set("font", f ?? ds.font)} />
          </Group>
          <Group title="Headings">
            <FontSelect value={ds.headingFont} onChange={(f) => set("headingFont", f)} allowSame />
          </Group>
        </div>

        <Group title="Radius">
          <div class="ds-chips">
            {RADII.map((r) => (
              <button class={`ds-chip ${ds.radius === r ? "on" : ""}`} onClick={() => set("radius", r)}>
                {r}
              </button>
            ))}
          </div>
        </Group>

        <Group title="Icons">
          <div class="ds-chips">
            {ICON_LIBRARIES.map((i) => (
              <button class={`ds-chip ${ds.icons === i.id ? "on" : ""}`} onClick={() => set("icons", i.id)}>
                {i.title}
              </button>
            ))}
          </div>
        </Group>

        <Group title="Appearance">
          <div class="ds-chips">
            {(["light", "dark"] as const).map((m) => (
              <button class={`ds-chip ${ds.mode === m ? "on" : ""}`} onClick={() => set("mode", m)}>
                {m === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
        </Group>
      </div>
      <footer class="ds-actions">
        <button class="ghost" disabled={saving} onClick={() => save(false)}>
          Save only
        </button>
        <button disabled={saving} onClick={() => save(true)}>
          {saving ? "Applying…" : state?.appliedAt ? "Save & update file" : "Save & apply to file"}
        </button>
      </footer>
    </div>
  );
}

function Group({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <section class="ds-group">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

function Swatch({ label, color, on, onClick }: { label: string; color: string; on: boolean; onClick: () => void }) {
  return (
    <button class={`ds-swatch ${on ? "on" : ""}`} title={label} onClick={onClick}>
      <span style={{ background: color }} />
      <span class="small">{label}</span>
    </button>
  );
}

/** Hex text field that commits on blur or Enter, so typing a partial value never breaks the theme. */
function HexInput({ value, onChange, sixOnly }: { value: string; onChange: (v: string) => void; sixOnly?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = (draft.startsWith("#") ? draft : `#${draft}`).trim().toUpperCase();
    if (sixOnly ? isHex6(v) : isHex(v)) onChange(v);
    else setDraft(value);
  };
  return (
    <input
      class="ds-hex"
      value={draft}
      maxLength={9}
      spellcheck={false}
      onInput={(e) => setDraft((e.target as HTMLInputElement).value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}

function FontSelect({ value, onChange, allowSame }: { value: string | null; onChange: (f: string | null) => void; allowSame?: boolean }) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange((e.target as HTMLSelectElement).value || null)}>
      {allowSame && <option value="">Same as font</option>}
      {(["sans", "serif", "mono"] as const).map((kind) => (
        <optgroup label={kind === "sans" ? "Sans" : kind === "serif" ? "Serif" : "Mono"}>
          {FONTS.filter((f) => f.kind === kind).map((f) => (
            <option value={f.family}>{f.family}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** A small live sample: card, field, buttons, badge and switch in the chosen style and colors. */
function Preview({ ds }: { ds: DesignSystem }) {
  const c = resolveColors(ds)[ds.mode];
  const p = STYLE_PRESETS.find((s) => s.id === ds.style)!.preview as (typeof STYLE_PRESETS)[number]["preview"] & {
    upper?: boolean;
    filledInputs?: boolean;
    underlineInputs?: boolean;
    shadow?: string;
  };
  const r = (key: Parameters<typeof radiusPx>[0], h = 0) => `${radiusPx(key, ds.radius, h)}px`;
  const font = `"${ds.font}", Inter, system-ui, sans-serif`;
  const heading = `"${ds.headingFont ?? ds.font}", Inter, system-ui, sans-serif`;
  const shadow = { xs: "0 1px 2px rgba(0,0,0,.05)", sm: "0 1px 3px rgba(0,0,0,.1)", md: "0 4px 12px rgba(0,0,0,.1)" }[p.shadow ?? ""] ?? "none";
  const label = (t: string) => (p.upper ? t.toUpperCase() : t);
  const button = (bg: string, fg: string, border = "transparent") => ({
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
    whiteSpace: "nowrap" as const,
  });
  return (
    <div class="ds-preview" style={{ background: c.background, color: c.foreground, fontFamily: font }}>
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
            <div style={{ fontFamily: heading, fontWeight: 600, fontSize: `${p.fontSize + 2}px`, textTransform: p.upper ? "uppercase" : "none", letterSpacing: p.upper ? "0.06em" : "normal" }}>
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
          <button style={button(c.primary, c["primary-foreground"])}>{label("Deploy")}</button>
          <button style={button(c.background, c.foreground, c.border)}>{label("Cancel")}</button>
          <span style={{ flex: 1 }} />
          <span
            style={{ width: "32px", height: "18px", borderRadius: p.controlRadius === "none" ? "0" : "999px", background: c.primary, display: "flex", justifyContent: "flex-end", padding: "1px" }}
          >
            <span style={{ width: "16px", height: "16px", borderRadius: p.controlRadius === "none" ? "0" : "999px", background: c.background }} />
          </span>
        </div>
      </div>
    </div>
  );
}
