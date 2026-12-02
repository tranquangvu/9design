import { homedir } from "node:os";

/**
 * The companion's face in a terminal: a welcome card when it starts (like Claude Code's), the
 * pairing code in a card of its own, and quiet log lines. Plain text when the output is not a
 * terminal (the login item's log file) or NO_COLOR is set.
 */

const env = process.env;
const forced = env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== "0" && env.FORCE_COLOR !== "false";
export const colors = forced || (!!process.stdout.isTTY && !env.NO_COLOR && env.TERM !== "dumb");
/** 24-bit color: announced by COLORTERM, or a terminal known to have it (macOS Terminal has only 256). */
const truecolor =
  /truecolor|24bit/i.test(env.COLORTERM ?? "") ||
  /^(iTerm\.app|vscode|WezTerm|ghostty|Hyper|Tabby|rio|WarpTerminal)$/i.test(env.TERM_PROGRAM ?? "");

type Rgb = readonly [number, number, number];

/** The nearest of the 256-color cube, for terminals without 24-bit color. */
const cube = ([r, g, b]: Rgb) =>
  16 + 36 * Math.round((r / 255) * 5) + 6 * Math.round((g / 255) * 5) + Math.round((b / 255) * 5);
const fgCode = (c: Rgb) => (truecolor ? `38;2;${c.join(";")}` : `38;5;${cube(c)}`);
const bgCode = (c: Rgb) => (truecolor ? `48;2;${c.join(";")}` : `48;5;${cube(c)}`);

const sgr = (open: string, close: string) => (text: string) => (colors ? `\x1b[${open}m${text}\x1b[${close}m` : text);
const rgb = (c: Rgb) => sgr(fgCode(c), "39");

/** The plugin logo's gradient, light to deep blue, and its white. */
const LIGHT: Rgb = [61, 139, 255];
const DEEP: Rgb = [31, 79, 224];
const WHITE: Rgb = [255, 255, 255];
export const brand = rgb(LIGHT);
export const brandDeep = rgb(DEEP);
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

/**
 * The logo (assets/brand/logo.svg) drawn with half blocks: its 128-unit geometry (a rounded square
 * in the blue gradient, a white ring, a white stem that hooks at the bottom) sampled onto a 20×20
 * grid, two pixels per character. Without color, only the white mark is drawn.
 */
const LOGO_SIZE = 20;

function logoPixels(): ("mark" | "tile" | null)[][] {
  const bezier = (t: number, a: number, b: number, c: number, d: number) =>
    (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  // The stem: M87 26 V84 C87 96 79 104 67 104, as a polyline.
  const stem: [number, number][] = [
    [87, 26],
    [87, 84],
  ];
  for (let i = 1; i <= 16; i++) stem.push([bezier(i / 16, 87, 87, 79, 67), bezier(i / 16, 84, 96, 104, 104)]);
  const toSegment = (x: number, y: number, [ax, ay]: [number, number], [bx, by]: [number, number]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
  const half = 6; // stroke width 12
  const mark = (x: number, y: number) =>
    Math.abs(Math.hypot(x - 61, y - 64) - 20) <= half ||
    stem.some((p, i) => i > 0 && toSegment(x, y, stem[i - 1]!, p) <= half);
  const tile = (x: number, y: number) => {
    const cx = Math.min(Math.max(x, 30), 98);
    const cy = Math.min(Math.max(y, 30), 98);
    return x >= 0 && x <= 128 && y >= 0 && y <= 128 && Math.hypot(x - cx, y - cy) <= 30;
  };

  const step = 128 / LOGO_SIZE;
  const samples = 6;
  return Array.from({ length: LOGO_SIZE }, (_, row) =>
    Array.from({ length: LOGO_SIZE }, (_, col) => {
      let white = 0;
      let blue = 0;
      for (let u = 0; u < samples; u++)
        for (let v = 0; v < samples; v++) {
          const x = (col + (u + 0.5) / samples) * step;
          const y = (row + (v + 0.5) / samples) * step;
          if (mark(x, y)) white++;
          else if (tile(x, y)) blue++;
        }
      const all = samples * samples;
      return white / all >= 0.45 ? "mark" : (white + blue) / all >= 0.5 ? "tile" : null;
    }),
  );
}

/** The gradient's color at a pixel (top left light, bottom right deep). */
const tileColor = (row: number, col: number): Rgb => {
  const t = (row + col) / (2 * (LOGO_SIZE - 1));
  return [0, 1, 2].map((i) => Math.round(LIGHT[i]! + (DEEP[i]! - LIGHT[i]!) * t)) as unknown as Rgb;
};

/** The logo as lines of LOGO_SIZE characters. */
export function logoLines(): string[] {
  const px = logoPixels();
  const color = (kind: "mark" | "tile" | null, row: number, col: number) =>
    kind === "mark" ? WHITE : kind === "tile" ? tileColor(row, col) : null;
  const lines: string[] = [];
  for (let row = 0; row < LOGO_SIZE; row += 2) {
    let line = "";
    for (let col = 0; col < LOGO_SIZE; col++) {
      const top = px[row]![col]!;
      const bottom = px[row + 1]![col]!;
      if (!colors) {
        // The white mark alone, in the terminal's own text color.
        line += top === "mark" ? (bottom === "mark" ? "█" : "▀") : bottom === "mark" ? "▄" : " ";
        continue;
      }
      const up = color(top, row, col);
      const down = color(bottom, row + 1, col);
      if (!up && !down) line += " ";
      else if (!down) line += `\x1b[${fgCode(up!)}m▀\x1b[39m`;
      else if (!up) line += `\x1b[${fgCode(down)}m▄\x1b[39m`;
      else line += `\x1b[${fgCode(up)};${bgCode(down)}m▀\x1b[39;49m`;
    }
    lines.push(line);
  }
  return lines;
}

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
  /** No browser yet: Chrome Headless Shell is being downloaded. */
  downloadingRenderer?: boolean;
  /** The companion shows pairing codes here (else the token is pasted). */
  pairing: "terminal" | "dialog" | "token";
}

/** The welcome card: logo, version, where it listens, models and the HTML renderer, then what to do next. */
export function banner(info: BannerInfo): string {
  // The text sits beside the logo's middle rows. Without color the logo is its white mark alone,
  // whose empty rows (the tile's top and bottom) are left out.
  const logo = logoLines();
  const first = Math.floor(logo.length / 2) - 2;
  const text = [
    `${bold("9design")} ${dim("companion")} ${dim(`v${info.version}`)}`,
    "AI design agent for Figma, on this computer",
    dim(shortPath(info.home)),
  ];
  const heading = logo
    .map((line, i) => ({ line, text: text[i - first] }))
    .filter(({ line, text }) => colors || text !== undefined || line.trim())
    .map(({ line, text }) => `${line}   ${text ?? ""}`.trimEnd());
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
    `${label("Renderer")} ${
      info.renderer
        ? `${green("●")} ${rendererName(info.renderer)}`
        : info.downloadingRenderer
          ? `${yellow("●")} Chrome Headless Shell ${dim("· downloading, first run only")}`
          : `${yellow("●")} none: run 9design browser install`
    }`,
  ];
  const next =
    info.pairing === "token"
      ? `Open 9design in Figma and paste the pairing token: ${bold("9design token")}`
      : `Open 9design in Figma: a ${bold("pairing code")} shows up here the first time.`;
  return `\n${box([...heading, "", ...rows], { tint: brandDeep })}\n  ${brand("›")} ${next}\n`;
}

/** The browser's name from its path ("Google Chrome", "chrome-headless-shell"). */
const rendererName = (path: string) => {
  const name = path.split(/[\\/]/).pop() ?? path;
  return /headless.shell/i.test(name) ? "Chrome Headless Shell" : name.replace(/\.exe$/i, "");
};

/** A download's progress: a bar, the percent and the megabytes. */
export function progressBar(done: number, total: number, width = 24): string {
  const share = total ? Math.min(1, done / total) : 0;
  const full = Math.round(share * width);
  const mb = (n: number) => (n / 1024 / 1024).toFixed(0);
  return `${brand("█".repeat(full))}${dim("░".repeat(width - full))} ${String(Math.floor(share * 100)).padStart(3)}%${
    total ? dim(` · ${mb(done)}/${mb(total)} MB`) : ""
  }`;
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
