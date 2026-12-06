import type { CSSProperties, ReactNode } from "react";
import {
  BellIcon,
  ChevronRightIcon,
  HouseIcon,
  InboxIcon,
  MenuIcon,
  PencilIcon,
  SearchIcon,
  UserIcon,
} from "lucide-react";
import { radiusPx, type DesignSystem, type MobilePlatform } from "@9design/shared/design";
import type { ThemeColors } from "@9design/shared/themes";

/** Points on the phone → preview pixels (a 393pt-wide iPhone drawn about 290px wide). */
const K = 0.74;
const pt = (n: number) => `${Math.round(n * K * 10) / 10}px`;
const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
const row = (gap = 0, extra: CSSProperties = {}): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: pt(gap),
  ...extra,
});

/**
 * A phone screen drawn with the app kit of a platform (the `ios-*` / `md-*` classes the agent
 * designs app screens with), in the theme's colors, fonts and radius.
 */
export function MobilePreview({
  ds,
  colors: c,
  platform,
}: {
  ds: DesignSystem;
  colors: ThemeColors;
  platform: MobilePlatform;
}) {
  const font = `"${ds.font}", Inter, system-ui, sans-serif`;
  const heading = `"${ds.headingFont ?? ds.font}", Inter, system-ui, sans-serif`;
  return (
    <div className="flex w-full justify-center rounded-lg border bg-muted/40 p-4">
      <div
        className="relative flex w-full flex-col overflow-hidden border"
        style={{
          maxWidth: pt(393),
          height: pt(560),
          borderRadius: pt(44),
          background: platform === "ios" ? c.muted : c.background,
          color: c.foreground,
          fontFamily: font,
        }}
      >
        <div style={row(0, { height: pt(44), padding: `0 ${pt(32)}`, fontSize: pt(15), fontWeight: 600 })}>9:41</div>
        {platform === "ios" ? <Ios ds={ds} c={c} heading={heading} /> : <Material ds={ds} c={c} heading={heading} />}
      </div>
    </div>
  );
}

function Ios({ ds, c, heading }: { ds: DesignSystem; c: ThemeColors; heading: string }) {
  const r = (key: "lg" | "xl") => pt(radiusPx(key, ds.radius));
  const list: CSSProperties = { margin: `0 ${pt(16)}`, borderRadius: r("lg"), background: c.card, overflow: "hidden" };
  const header: CSSProperties = {
    padding: `${pt(18)} ${pt(32)} ${pt(6)}`,
    fontSize: pt(13),
    color: c["muted-foreground"],
    textTransform: "uppercase",
  };
  const item = (title: ReactNode, end: ReactNode, last = false) => (
    <div
      style={row(12, {
        minHeight: pt(44),
        padding: `${pt(8)} ${pt(16)}`,
        fontSize: pt(17),
        color: c["card-foreground"],
        borderBottom: last ? "none" : `1px solid ${tint(c.border, 60)}`,
      })}
    >
      <span className="flex-1 truncate">{title}</span>
      {end}
    </div>
  );
  const value = (text: string) => (
    <span style={row(6, { color: c["muted-foreground"] })}>
      {text}
      <ChevronRightIcon style={{ width: pt(16), height: pt(16) }} />
    </span>
  );
  const tab = (icon: ReactNode, label: string, on = false) => (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: pt(2),
        fontSize: pt(10),
        fontWeight: 500,
        color: on ? c.primary : c["muted-foreground"],
      }}
    >
      {icon}
      {label}
    </div>
  );
  const icon = { width: pt(26), height: pt(26) };

  return (
    <>
      <div style={row(0, { height: pt(44), padding: `0 ${pt(16)}`, justifyContent: "flex-end" })}>
        <span style={{ fontSize: pt(17), color: c.primary }}>Edit</span>
      </div>
      <div style={{ padding: `${pt(2)} ${pt(16)} ${pt(8)}`, fontFamily: heading, fontSize: pt(34), fontWeight: 700 }}>
        Account
      </div>
      <div
        style={row(6, {
          margin: `0 ${pt(16)}`,
          height: pt(36),
          padding: `0 ${pt(8)}`,
          borderRadius: pt(10),
          background: tint(c["muted-foreground"], 12),
          color: c["muted-foreground"],
          fontSize: pt(17),
        })}
      >
        <SearchIcon style={{ width: pt(16), height: pt(16) }} />
        Search
      </div>
      <div style={{ ...list, marginTop: pt(20) }}>
        {item(
          <span style={row(12)}>
            <span
              style={{
                ...row(0, { justifyContent: "center" }),
                width: pt(44),
                height: pt(44),
                flex: "none",
                borderRadius: "999px",
                background: tint(c.primary, 15),
                color: c.primary,
                fontSize: pt(16),
                fontWeight: 600,
              }}
            >
              AM
            </span>
            <span className="flex min-w-0 flex-col">
              <span>Alex Morgan</span>
              <span style={{ fontSize: pt(13), color: c["muted-foreground"] }}>Plan, payment, devices</span>
            </span>
          </span>,
          <ChevronRightIcon style={{ width: pt(16), height: pt(16), color: c["muted-foreground"] }} />,
          true,
        )}
      </div>
      <div style={header}>Preferences</div>
      <div style={list}>
        {item(
          "Notifications",
          <span
            style={row(0, {
              width: pt(51),
              height: pt(31),
              padding: pt(2),
              justifyContent: "flex-end",
              borderRadius: "999px",
              background: "#34C759",
            })}
          >
            <span
              style={{
                width: pt(27),
                height: pt(27),
                borderRadius: "999px",
                background: "#fff",
                boxShadow: "0 2px 4px rgba(0,0,0,.2)",
              }}
            />
          </span>,
        )}
        {item("Appearance", value(ds.mode === "dark" ? "Dark" : "Light"), true)}
      </div>
      <div
        style={{
          ...row(0, { justifyContent: "center" }),
          margin: `${pt(24)} ${pt(16)} 0`,
          height: pt(50),
          borderRadius: r("xl"),
          background: c.primary,
          color: c["primary-foreground"],
          fontSize: pt(17),
          fontWeight: 600,
        }}
      >
        Upgrade to Pro
      </div>
      <div
        style={row(0, {
          position: "absolute",
          insetInline: 0,
          bottom: 0,
          height: pt(64),
          paddingBottom: pt(14),
          borderTop: `1px solid ${tint(c.border, 70)}`,
          background: c.background,
        })}
      >
        {tab(<HouseIcon style={icon} />, "Home")}
        {tab(<SearchIcon style={icon} />, "Search")}
        {tab(<BellIcon style={icon} />, "Activity")}
        {tab(<UserIcon style={icon} />, "Account", true)}
      </div>
    </>
  );
}

function Material({ ds, c, heading }: { ds: DesignSystem; c: ThemeColors; heading: string }) {
  const r = (key: "lg" | "xl" | "2xl") => pt(radiusPx(key, ds.radius));
  const icon = { width: pt(24), height: pt(24) };
  const chip = (label: string, on = false) => (
    <span
      style={row(0, {
        height: pt(32),
        padding: `0 ${pt(16)}`,
        borderRadius: r("lg"),
        border: `1px solid ${on ? "transparent" : c.border}`,
        background: on ? c.secondary : "transparent",
        color: on ? c["secondary-foreground"] : c.foreground,
        fontSize: pt(14),
        fontWeight: 500,
      })}
    >
      {label}
    </span>
  );
  const mail = (initials: string, name: string, text: string, time: string) => (
    <div style={row(16, { minHeight: pt(72), padding: `${pt(8)} ${pt(16)}` })}>
      <span
        style={{
          ...row(0, { justifyContent: "center" }),
          width: pt(40),
          height: pt(40),
          flex: "none",
          borderRadius: "999px",
          background: tint(c.primary, 15),
          color: c.primary,
          fontSize: pt(15),
          fontWeight: 500,
        }}
      >
        {initials}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span style={{ fontSize: pt(16), lineHeight: pt(24) }}>{name}</span>
        <span className="truncate" style={{ fontSize: pt(14), lineHeight: pt(20), color: c["muted-foreground"] }}>
          {text}
        </span>
      </span>
      <span style={{ alignSelf: "flex-start", fontSize: pt(12), color: c["muted-foreground"] }}>{time}</span>
    </div>
  );
  const nav = (glyph: ReactNode, label: string, on = false) => (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: pt(4),
        fontSize: pt(12),
        fontWeight: 500,
        color: on ? c.foreground : c["muted-foreground"],
      }}
    >
      <span
        style={{
          ...row(0, { justifyContent: "center" }),
          width: pt(64),
          height: pt(32),
          borderRadius: "999px",
          background: on ? tint(c.primary, 15) : "transparent",
          color: on ? c.primary : undefined,
        }}
      >
        {glyph}
      </span>
      {label}
    </div>
  );

  return (
    <>
      <div style={row(4, { height: pt(64), padding: `0 ${pt(4)}` })}>
        <span style={{ ...row(0, { justifyContent: "center" }), width: pt(48), height: pt(48) }}>
          <MenuIcon style={icon} />
        </span>
        <span style={{ flex: 1, padding: `0 ${pt(4)}`, fontFamily: heading, fontSize: pt(22) }}>Inbox</span>
        <span
          style={{
            ...row(0, { justifyContent: "center" }),
            width: pt(48),
            height: pt(48),
            color: c["muted-foreground"],
          }}
        >
          <SearchIcon style={icon} />
        </span>
      </div>
      <div style={row(8, { padding: `${pt(4)} ${pt(16)} ${pt(8)}` })}>
        {chip("All", true)}
        {chip("Unread")}
        {chip("Starred")}
      </div>
      {mail("JL", "Jordan Lee", "Lunch on Friday? I found a new place near…", "10:42")}
      {mail("SK", "Sam Kim", "The design review moved to 3 pm", "9:15")}
      {mail("RP", "Riley Park", "Your order is on the way", "Mon")}
      <div
        style={row(12, {
          position: "absolute",
          right: pt(16),
          bottom: pt(96),
          height: pt(56),
          padding: `0 ${pt(16)}`,
          borderRadius: r("2xl"),
          background: tint(c.primary, 15),
          color: c.primary,
          fontSize: pt(14),
          fontWeight: 500,
          boxShadow: "0 3px 8px rgba(0,0,0,.15)",
        })}
      >
        <PencilIcon style={icon} />
        Compose
      </div>
      <div
        style={row(0, {
          position: "absolute",
          insetInline: 0,
          bottom: 0,
          height: pt(80),
          background: c.secondary,
        })}
      >
        {nav(<InboxIcon style={icon} />, "Inbox", true)}
        {nav(<SearchIcon style={icon} />, "Search")}
        {nav(<BellIcon style={icon} />, "Updates")}
        {nav(<UserIcon style={icon} />, "Profile")}
      </div>
    </>
  );
}
