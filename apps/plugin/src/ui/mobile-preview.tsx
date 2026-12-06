import type { CSSProperties, ReactNode } from "react";
import {
  BatteryFullIcon,
  CheckIcon,
  ChevronRightIcon,
  HeartIcon,
  HouseIcon,
  MailIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  SignalIcon,
  PlayIcon,
  WifiIcon,
} from "lucide-react";
import { MOBILE_PLATFORMS, radiusPx, type DesignSystem, type MobilePlatform } from "@9design/shared/design";
import type { ThemeColors } from "@9design/shared/themes";
import { cn } from "./lib/utils";

/** Real screen sizes in points (iPhone 16, a Pixel-class Android), drawn at the same width. */
const SCREENS: Record<MobilePlatform, { width: number; height: number }> = {
  ios: { width: 393, height: 852 },
  android: { width: 412, height: 917 },
};
/** Drawn width of the phone screen in px. */
const DRAWN = 236;

const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** Points on the device → preview pixels. */
type Pt = (n: number) => string;

const flex = (gap: string, extra: CSSProperties = {}): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap,
  ...extra,
});

/**
 * A phone at its real proportions showing the system's app components (buttons, fields,
 * controls, chips, a card and a floating tab bar) in the theme's colors, fonts and radius, with
 * the platform's own metrics. The platform switch sits inside the preview.
 */
export function MobilePreview({
  ds,
  colors: c,
  platform,
  onPlatform,
  toolbar,
}: {
  ds: DesignSystem;
  colors: ThemeColors;
  platform: MobilePlatform;
  onPlatform: (p: MobilePlatform) => void;
  /** More switches beside the platform one (light / dark). */
  toolbar?: ReactNode;
}) {
  const screen = SCREENS[platform];
  const k = DRAWN / screen.width;
  const pt: Pt = (n) => `${Math.round(n * k * 100) / 100}px`;
  const ios = platform === "ios";
  // A bezel around the screen, which keeps the device's own corner radius.
  const bezel = 7;
  const corner = ios ? 55 : 40;

  return (
    <div className="flex w-full flex-col items-center gap-4 rounded-lg border bg-muted/40 px-4 pt-3 pb-5">
      <div className="flex items-center gap-2">
        <div className="inline-flex rounded-lg bg-muted p-[3px]">
          {MOBILE_PLATFORMS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={platform === p.id}
              onClick={() => onPlatform(p.id)}
              className={cn(
                "h-7 rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
                platform === p.id && "bg-background text-foreground shadow-sm",
              )}
            >
              {p.id === "ios" ? "iOS" : "Android"}
            </button>
          ))}
        </div>
        {toolbar}
      </div>
      <div
        className="shrink-0"
        style={{
          padding: `${bezel}px`,
          borderRadius: `calc(${pt(corner)} + ${bezel}px)`,
          background: "#0b0b0c",
          boxShadow: "0 0 0 1px rgba(255,255,255,.08), 0 18px 40px rgba(0,0,0,.35)",
        }}
      >
        <div
          className="relative flex flex-col overflow-hidden"
          style={{
            width: `${DRAWN}px`,
            height: pt(screen.height),
            borderRadius: pt(corner),
            background: c.background,
            color: c.foreground,
            fontFamily: `"${ds.font}", Inter, system-ui, sans-serif`,
          }}
        >
          <StatusBar pt={pt} ios={ios} />
          <Showcase ds={ds} c={c} pt={pt} ios={ios} />
          <TabBar c={c} pt={pt} />
          <span
            style={{
              position: "absolute",
              left: "50%",
              bottom: pt(8),
              width: pt(ios ? 134 : 108),
              height: pt(ios ? 5 : 4),
              transform: "translateX(-50%)",
              borderRadius: "999px",
              background: c.foreground,
              opacity: ios ? 1 : 0.4,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function StatusBar({ pt, ios }: { pt: Pt; ios: boolean }) {
  const icon = { width: pt(ios ? 17 : 15), height: pt(ios ? 17 : 15) };
  return (
    <div
      style={flex(pt(6), {
        height: pt(ios ? 54 : 36),
        padding: ios ? `${pt(6)} ${pt(30)} 0 ${pt(44)}` : `0 ${pt(20)}`,
        justifyContent: "space-between",
        fontSize: pt(ios ? 17 : 14),
        fontWeight: ios ? 600 : 500,
        flex: "none",
        position: "relative",
      })}
    >
      <span>9:41</span>
      {/* The Dynamic Island (iOS) or the punch-hole camera (Android). */}
      <span
        style={{
          position: "absolute",
          left: "50%",
          top: pt(ios ? 11 : 10),
          width: pt(ios ? 124 : 16),
          height: pt(ios ? 36 : 16),
          transform: "translateX(-50%)",
          borderRadius: "999px",
          background: "#000",
        }}
      />
      <span style={flex(pt(4))}>
        <SignalIcon style={icon} />
        <WifiIcon style={icon} />
        <BatteryFullIcon style={{ ...icon, width: pt(ios ? 24 : 18) }} />
      </span>
    </div>
  );
}

/** The components, grouped like a sticker sheet: buttons, fields, controls, chips, a card. */
function Showcase({ ds, c, pt, ios }: { ds: DesignSystem; c: ThemeColors; pt: Pt; ios: boolean }) {
  const r = (key: "md" | "lg" | "xl" | "2xl") => pt(radiusPx(key, ds.radius));
  const heading = `"${ds.headingFont ?? ds.font}", Inter, system-ui, sans-serif`;
  // iOS buttons are 50pt with the theme's xl corner; Material 3 buttons are 40pt pills.
  const btnHeight = ios ? 50 : 44;
  const btnRadius = ios ? r("xl") : "999px";
  const label = (text: string) => (
    <div
      style={{
        padding: `${pt(ios ? 14 : 18)} 0 ${pt(8)}`,
        fontSize: pt(12),
        fontWeight: 600,
        letterSpacing: "0.06em",
        color: c["muted-foreground"],
      }}
    >
      {text}
    </div>
  );
  const button = (content: ReactNode, look: "primary" | "tonal" | "outline", extra: CSSProperties = {}) => (
    <span
      style={flex(pt(6), {
        height: pt(btnHeight),
        padding: `0 ${pt(18)}`,
        justifyContent: "center",
        borderRadius: btnRadius,
        fontSize: pt(ios ? 17 : 15),
        fontWeight: 600,
        whiteSpace: "nowrap",
        background: look === "primary" ? c.primary : look === "tonal" ? tint(c.primary, 14) : "transparent",
        color: look === "primary" ? c["primary-foreground"] : look === "tonal" ? c.primary : c.foreground,
        border: look === "outline" ? `1px solid ${c.border}` : "none",
        ...extra,
      })}
    >
      {content}
    </span>
  );
  const field = (text: string, value: boolean, icon?: ReactNode) => (
    <span
      style={flex(pt(8), {
        height: pt(ios ? 44 : 52),
        padding: `0 ${pt(14)}`,
        borderRadius: ios ? r("lg") : r("md"),
        background: ios ? c.muted : "transparent",
        border: ios ? "none" : `1px solid ${value ? c.primary : c.input}`,
        boxShadow: !ios && value ? `inset 0 0 0 1px ${c.primary}` : "none",
        color: value ? c.foreground : c["muted-foreground"],
        fontSize: pt(ios ? 17 : 16),
        position: "relative",
      })}
    >
      {icon}
      {text}
      {!ios && value && (
        // Material's outlined field keeps its label on the border.
        <span
          style={{
            position: "absolute",
            left: pt(10),
            top: pt(-8),
            padding: `0 ${pt(4)}`,
            background: c.background,
            color: c.primary,
            fontSize: pt(12),
          }}
        >
          Email
        </span>
      )}
    </span>
  );
  const toggle = (on: boolean) => (
    <span
      style={flex("0", {
        width: pt(ios ? 51 : 52),
        height: pt(ios ? 31 : 32),
        padding: pt(ios ? 2 : on ? 4 : 6),
        flex: "none",
        justifyContent: on ? "flex-end" : "flex-start",
        borderRadius: "999px",
        background: on ? c.primary : ios ? tint(c["muted-foreground"], 25) : c.muted,
        border: !ios && !on ? `${pt(2)} solid ${c["muted-foreground"]}` : "none",
      })}
    >
      <span
        style={flex("0", {
          justifyContent: "center",
          width: pt(ios ? 27 : on ? 24 : 16),
          height: pt(ios ? 27 : on ? 24 : 16),
          borderRadius: "999px",
          background: ios ? "#fff" : on ? c["primary-foreground"] : c["muted-foreground"],
          color: c.primary,
          boxShadow: ios ? "0 2px 4px rgba(0,0,0,.2)" : "none",
        })}
      >
        {!ios && on && <CheckIcon style={{ width: pt(14), height: pt(14) }} />}
      </span>
    </span>
  );
  const box = (on: boolean, radio = false) => (
    <span
      style={flex("0", {
        justifyContent: "center",
        width: pt(22),
        height: pt(22),
        flex: "none",
        borderRadius: radio || ios ? "999px" : pt(4),
        border: on && !radio ? "none" : `${pt(2)} solid ${on ? c.primary : c["muted-foreground"]}`,
        background: on && !radio ? c.primary : "transparent",
        color: c["primary-foreground"],
        boxShadow: on && radio ? `inset 0 0 0 ${pt(3)} ${c.background}, inset 0 0 0 ${pt(9)} ${c.primary}` : "none",
      })}
    >
      {on && !radio && <CheckIcon style={{ width: pt(14), height: pt(14) }} strokeWidth={3} />}
    </span>
  );
  const chip = (text: string, on = false) => (
    <span
      style={flex(pt(6), {
        height: pt(32),
        padding: `0 ${pt(on ? 12 : 14)}`,
        flex: "none",
        borderRadius: ios ? "999px" : r("md"),
        border: `1px solid ${on ? "transparent" : c.border}`,
        background: on ? c.primary : "transparent",
        color: on ? c["primary-foreground"] : c.foreground,
        fontSize: pt(14),
        fontWeight: 500,
      })}
    >
      {on && <CheckIcon style={{ width: pt(15), height: pt(15) }} strokeWidth={2.5} />}
      {text}
    </span>
  );

  return (
    <div style={{ padding: `${pt(8)} ${pt(20)} 0`, display: "flex", flexDirection: "column" }}>
      <div style={{ fontFamily: heading, fontSize: pt(30), fontWeight: 700, lineHeight: 1.15 }}>Components</div>
      <div style={{ marginTop: pt(4), fontSize: pt(15), color: c["muted-foreground"] }}>
        Shared by every screen of the app
      </div>

      {label("BUTTONS")}
      <div className="flex flex-col" style={{ gap: pt(10) }}>
        {button(
          <>
            <PlusIcon style={{ width: pt(20), height: pt(20) }} />
            Get started
          </>,
          "primary",
        )}
        <div style={flex(pt(10))}>
          {button("Secondary", "tonal", { flex: 1 })}
          {button("Outline", "outline", { flex: 1 })}
          {button(<HeartIcon style={{ width: pt(20), height: pt(20) }} />, "tonal", {
            width: pt(btnHeight),
            padding: 0,
            flex: "none",
            borderRadius: "999px",
          })}
        </div>
      </div>

      {label("INPUTS")}
      <div className="flex flex-col" style={{ gap: pt(10) }}>
        {field("ben@example.com", true, ios ? <MailIcon style={{ width: pt(18), height: pt(18) }} /> : undefined)}
        {field("Search", false, <SearchIcon style={{ width: pt(18), height: pt(18) }} />)}
      </div>

      {label("CONTROLS")}
      <div style={flex(pt(14), { justifyContent: "space-between" })}>
        {toggle(true)}
        {toggle(false)}
        {box(true)}
        {box(false)}
        {box(true, true)}
        {box(false, true)}
      </div>

      {label("SLIDER")}
      <span style={{ position: "relative", height: pt(28), display: "flex", alignItems: "center" }}>
        <span style={{ flex: 1, height: pt(ios ? 4 : 16), borderRadius: "999px", background: c.muted }} />
        <span
          style={{
            position: "absolute",
            left: 0,
            width: "62%",
            height: pt(ios ? 4 : 16),
            borderRadius: "999px",
            background: c.primary,
          }}
        />
        <span
          style={{
            position: "absolute",
            left: `calc(62% - ${pt(ios ? 14 : 2)})`,
            width: pt(ios ? 28 : 4),
            height: pt(ios ? 28 : 44),
            borderRadius: "999px",
            background: ios ? "#fff" : c.primary,
            boxShadow: ios ? "0 2px 6px rgba(0,0,0,.2), 0 0 0 0.5px rgba(0,0,0,.05)" : `0 0 0 ${pt(4)} ${c.background}`,
          }}
        />
      </span>

      {label("CHIPS")}
      <div style={flex(pt(8), { overflow: "hidden" })}>
        {chip("Design", true)}
        {chip("Travel")}
        {chip("Food")}
        {chip("Music")}
      </div>

      {label("CARD")}
      <div
        style={{
          padding: pt(14),
          borderRadius: r("2xl"),
          background: c.card,
          color: c["card-foreground"],
          border: `1px solid ${c.border}`,
          display: "flex",
          flexDirection: "column",
          gap: pt(12),
        }}
      >
        <div style={flex(pt(12))}>
          <span
            style={flex("0", {
              justifyContent: "center",
              width: pt(44),
              height: pt(44),
              flex: "none",
              borderRadius: "999px",
              background: `linear-gradient(135deg, ${c.primary}, ${c["chart-2"]})`,
              color: c["primary-foreground"],
              fontSize: pt(16),
              fontWeight: 600,
            })}
          >
            BT
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span style={{ fontSize: pt(16), fontWeight: 600 }}>Ben Tran</span>
            <span style={{ fontSize: pt(13), color: c["muted-foreground"] }}>Profile 80% complete</span>
          </span>
          <span
            style={flex("0", {
              height: pt(22),
              padding: `0 ${pt(8)}`,
              borderRadius: "999px",
              background: tint(c.primary, 14),
              color: c.primary,
              fontSize: pt(12),
              fontWeight: 600,
            })}
          >
            Pro
          </span>
          <ChevronRightIcon style={{ width: pt(18), height: pt(18), color: c["muted-foreground"] }} />
        </div>
        <span style={{ height: pt(6), borderRadius: "999px", background: c.muted, overflow: "hidden" }}>
          <span
            style={{ display: "block", width: "80%", height: "100%", borderRadius: "999px", background: c.primary }}
          />
        </span>
      </div>
    </div>
  );
}

/**
 * A floating tab bar in the app's appearance: a pill above the home indicator, icons only, the
 * active tab in a soft highlight and the profile as an avatar with a ring in the brand color.
 */
function TabBar({ c, pt }: { c: ThemeColors; pt: Pt }) {
  const icon = { width: pt(26), height: pt(26) };
  const item = (glyph: ReactNode, on = false, badge = false) => (
    <span
      style={flex("0", {
        justifyContent: "center",
        width: pt(62),
        height: pt(48),
        borderRadius: "999px",
        background: on ? tint(c.foreground, 8) : "transparent",
        color: c.foreground,
        opacity: on ? 1 : 0.8,
        position: "relative",
      })}
    >
      {glyph}
      {badge && (
        <span
          style={{
            position: "absolute",
            top: pt(10),
            right: pt(16),
            width: pt(8),
            height: pt(8),
            borderRadius: "999px",
            background: c.destructive,
            boxShadow: `0 0 0 ${pt(2)} ${c.card}`,
          }}
        />
      )}
    </span>
  );
  return (
    <div
      style={flex("0", {
        position: "absolute",
        left: pt(16),
        right: pt(16),
        bottom: pt(26),
        height: pt(64),
        padding: `0 ${pt(8)}`,
        justifyContent: "space-between",
        borderRadius: "999px",
        // In the app's own appearance: a card-colored pill lifted by a soft shadow.
        background: tint(c.card, 92),
        backdropFilter: "blur(16px)",
        boxShadow: `0 ${pt(8)} ${pt(28)} rgba(0,0,0,.14), inset 0 0 0 1px ${c.border}`,
      })}
    >
      {item(<HouseIcon style={icon} />, true)}
      {item(<PlayIcon style={icon} />)}
      {item(<SendIcon style={icon} />, false, true)}
      {item(<SearchIcon style={icon} />)}
      <span style={flex("0", { justifyContent: "center", width: pt(62), height: pt(48) })}>
        <span
          style={flex("0", {
            justifyContent: "center",
            width: pt(34),
            height: pt(34),
            borderRadius: "999px",
            background: `linear-gradient(135deg, ${c.primary}, ${c["chart-2"]})`,
            boxShadow: `0 0 0 ${pt(2)} ${c.card}, 0 0 0 ${pt(4)} ${c.primary}`,
            color: c["primary-foreground"],
            fontSize: pt(15),
            fontWeight: 600,
          })}
        >
          B
        </span>
      </span>
    </div>
  );
}
