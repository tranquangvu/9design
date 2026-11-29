/**
 * Device screens for app designs: the frame size, the safe areas and the system bars
 * (status bar, home indicator / gesture handle) drawn as fixed layers on top of the screen.
 * The safe areas are CSS variables, so the model writes pt-(--safe-top) / pb-(--safe-bottom).
 */

export type Os = "ios" | "ipados" | "android";

export interface Device {
  label: string;
  width: number;
  height: number;
  os: Os;
  /** Safe area at the top (status bar, Dynamic Island) and the bottom (home indicator, gesture bar). */
  top: number;
  bottom: number;
}

export const DEVICES = {
  iphone: { label: "iPhone 16", width: 393, height: 852, os: "ios", top: 59, bottom: 34 },
  "iphone-pro-max": { label: "iPhone 16 Pro Max", width: 440, height: 956, os: "ios", top: 62, bottom: 34 },
  "iphone-se": { label: "iPhone SE", width: 375, height: 667, os: "ios", top: 20, bottom: 0 },
  android: { label: "Android (Pixel)", width: 412, height: 917, os: "android", top: 40, bottom: 24 },
  "android-compact": { label: "Android compact", width: 360, height: 800, os: "android", top: 32, bottom: 24 },
  ipad: { label: "iPad", width: 820, height: 1180, os: "ipados", top: 24, bottom: 20 },
} as const satisfies Record<string, Device>;

export type DeviceId = keyof typeof DEVICES;
export const DEVICE_IDS = Object.keys(DEVICES) as [DeviceId, ...DeviceId[]];

export type SystemBars = "dark" | "light" | "none";

const ICONS: Record<Os, string[]> = {
  ios: ["ion:cellular", "ion:wifi", "ion:battery-full"],
  ipados: ["ion:wifi", "ion:battery-full"],
  android: ["material-symbols:wifi", "material-symbols:signal-cellular-4-bar", "material-symbols:battery-full"],
};

/** The status bar and the home indicator as fixed HTML layers, plus the safe-area variables. */
export function deviceChrome(device: Device, bars: SystemBars): string {
  const vars = `<style>:root{--safe-top:${device.top}px;--safe-bottom:${device.bottom}px;--screen-height:${device.height}px}</style>`;
  if (bars === "none") return vars;
  const color = bars === "light" ? "#FFFFFF" : "#000000";
  const android = device.os === "android";
  const statusH = device.os === "ios" && device.top > 40 ? 54 : device.top;
  const font = "font-family:var(--font-sans, Inter), Inter, sans-serif";
  const time = android
    ? `<span style="${font};font-size:14px;line-height:20px;font-weight:500">9:41</span>`
    : `<span style="${font};font-size:${device.os === "ipados" ? 13 : 17}px;line-height:22px;font-weight:600">9:41</span>`;
  const iconSize = android ? 16 : device.os === "ipados" ? 14 : 17;
  const icons = ICONS[device.os]
    .map(
      (i) =>
        `<iconify-icon icon="${i}" style="width:${iconSize}px;height:${iconSize}px;color:${color}"></iconify-icon>`,
    )
    .join("");
  const pad = android
    ? "0 16px 0 20px"
    : device.os === "ipados"
      ? "0 20px"
      : device.top > 40
        ? "0 28px 0 48px"
        : "0 16px";
  const status =
    `<div data-name="Status bar" style="position:fixed;top:0;left:0;width:${device.width}px;height:${statusH}px;display:flex;align-items:center;justify-content:space-between;padding:${pad};color:${color};z-index:2147483646">` +
    `${time}<div data-name="Indicators" style="display:flex;align-items:center;gap:${android ? 4 : 6}px">${icons}</div></div>`;
  // iOS: the home indicator; Android: the gesture handle. Phones with a home button have neither.
  const handleW = android ? 108 : device.os === "ipados" ? 320 : 134;
  const handleH = android ? 4 : 5;
  const handle = device.bottom
    ? `<div data-name="${android ? "Gesture handle" : "Home indicator"}" style="position:fixed;left:${Math.round((device.width - handleW) / 2)}px;top:${device.height - (android ? 12 : 8) - handleH}px;width:${handleW}px;height:${handleH}px;border-radius:100px;background:${color};z-index:2147483647"></div>`
    : "";
  return vars + status + handle;
}

/** Put the device layers into the page (before </body> of a full document, else at the end). */
export function withDeviceChrome(html: string, device: Device, bars: SystemBars): string {
  const chrome = deviceChrome(device, bars);
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${chrome}</body>`) : html + chrome;
}

/** "Desktop" / "Tablet" / "Mobile" for a breakpoint width. */
export function viewportLabel(width: number): string {
  return width >= 1024 ? "Desktop" : width >= 600 ? "Tablet" : "Mobile";
}

/** The navigation feel of a flow's prototype. */
export function flowPlatform(flow: { device?: string }): "ios" | "android" | "web" {
  const device = flow.device && flow.device in DEVICES ? DEVICES[flow.device as DeviceId] : undefined;
  return !device ? "web" : device.os === "android" ? "android" : "ios";
}
