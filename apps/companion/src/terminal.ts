import { homedir } from "node:os";

/**
 * The companion's face in a terminal: a welcome card when it starts (like Claude Code's), the
 * pairing code in a card of its own, and quiet log lines. Plain text when the output is not a
 * terminal (the login item's log file) or NO_COLOR is set.
 */

const env = process.env;
export const colors = !!process.stdout.isTTY && !env.NO_COLOR && env.TERM !== "dumb";
const truecolor = /truecolor|24bit/i.test(env.COLORTERM ?? "");

const sgr = (open: string, close: string) => (text: string) => (colors ? `\x1b[${open}m${text}\x1b[${close}m` : text);
const rgb = (r: number, g: number, b: number, fallback: string) =>
  sgr(truecolor ? `38;2;${r};${g};${b}` : fallback, "39");

/** The plugin logo's gradient, light to deep blue. */
export const brand = rgb(61, 139, 255, "94");
export const brandDeep = rgb(31, 79, 224, "34");
export const bold = sgr("1", "22");
export const dim = sgr("2", "22");
export const green = sgr("32", "39");
export const yellow = sgr("33", "39");
export const red = sgr("31", "39");

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
export const visibleLength = (text: string) => [...text.replace(ANSI, "")].length;
const pad = (text: string, width: number) => text + " ".repeat(Math.max(0, width - visibleLength(text)));

/** A rounded box around lines (with an optional title in the top border), like Claude Code's cards. */
export function box(lines: string[], opts: { title?: string; width?: number; tint?: (s: string) => string } = {}) {
  const tint = opts.tint ?? dim;
  const inner = Math.max(
    opts.width ?? 0,
    visibleLength(opts.title ?? "") + 4,
    ...lines.map((l) => visibleLength(l) + 2),
  );
  const title = opts.title ? ` ${opts.title} ` : "";
  const top =
    tint("╭─") + (title ? bold(title) : "") + tint("─".repeat(Math.max(0, inner - 1 - visibleLength(title))) + "╮");
  const body = lines.map((l) => tint("│") + " " + pad(l, inner - 1) + tint("│"));
  return [top, ...body, tint("╰" + "─".repeat(inner) + "╯")].join("\n");
}

/** A pixel "9", the logo's shape, in its two blues. */
const LOGO = [" ▄▄▄ ", "█   █", " ▀▀▀█", " ▄▄▄▀"];
const logo = (row: number) => (row < 2 ? brand : brandDeep)(LOGO[row] ?? "     ");

export const tilde = (path: string) => (path.startsWith(homedir()) ? "~" + path.slice(homedir().length) : path);

/** A path short enough for the card: the home folder as ~, a long middle as …. */
const shortPath = (path: string, max = 48) => {
  const p = tilde(path);
  return p.length <= max ? p : `${p.slice(0, 12)}…${p.slice(-(max - 13))}`;
};

export interface BannerInfo {
  version: string;
  port: number;
  home: string;
  providers: { label: string; ready: boolean; status: string }[];
  renderer: string | null;
  /** The companion shows pairing codes here (else the token is pasted). */
  pairing: "terminal" | "dialog" | "token";
}

/** The welcome card: logo, version, where it listens, models and the HTML renderer, then what to do next. */
export function banner(info: BannerInfo): string {
  const heading = [
    `${logo(0)}   ${bold("9design")} ${dim("companion")} ${dim(`v${info.version}`)}`,
    `${logo(1)}   AI design agent for Figma, on this computer`,
    `${logo(2)}   ${dim(shortPath(info.home))}`,
    `${logo(3)}`,
  ];
  const label = (text: string) => dim(text.padEnd(9));
  const dot = (ready: boolean) => (ready ? green("●") : dim("○"));
  const ready = info.providers.filter((p) => p.ready);
  const models = (ready.length ? ready : info.providers.slice(0, 3))
    .map((p) => `${dot(p.ready)} ${p.label}${p.ready ? "" : dim(` · ${p.status}`)}`)
    .slice(0, 4);
  const rows = [
    `${label("Plugin")} ws://localhost:${info.port}`,
    `${label("MCP")} http://localhost:${info.port}/mcp ${dim("(Claude Code: 9design claude-code)")}`,
    `${label("Models")} ${models[0] ?? dim("none yet: add a key in the plugin")}`,
    ...models.slice(1).map((m) => `${label("")} ${m}`),
    `${label("Renderer")} ${info.renderer ? `${green("●")} ${tilde(info.renderer).split("/").slice(-1)[0]}` : `${yellow("●")} none: run 9design browser install`}`,
  ];
  const next =
    info.pairing === "token"
      ? `Open 9design in Figma and paste the pairing token: ${bold("9design token")}`
      : `Open 9design in Figma: a ${bold("pairing code")} shows up here the first time.`;
  return `\n${box([...heading, "", ...rows], { tint: brandDeep })}\n  ${brand("›")} ${next}\n`;
}

/** The pairing code card: big, spaced digits to type into the plugin. */
export function codeCard(code: string, expiresInMs: number): string {
  const spaced = code.split("").join(" ");
  const digits = `${spaced.slice(0, 5)}   ${spaced.slice(6)}`;
  const minutes = Math.round(expiresInMs / 60_000);
  return `\n${box(
    [
      "Type this code into the 9design plugin in Figma:",
      "",
      `      ${bold(brand(digits))}`,
      "",
      dim(`Expires in ${minutes} minute${minutes === 1 ? "" : "s"}. Only enter it if you just opened the plugin.`),
    ],
    { title: "Pair with Figma", tint: brand },
  )}\n`;
}

/** One log line: the time, quiet, then the message. */
export function logLine(message: string): string {
  const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return colors ? `  ${dim(time)}  ${message}` : `[9design ${time}] ${message}`;
}
