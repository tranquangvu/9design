import { z } from "zod";

/**
 * Data charts as SVG for render_html: bar, stacked bar, line, area, donut and
 * pie with "nice" axis ticks, gridlines and a legend. The model embeds the
 * returned HTML in its design (a dashboard card), so charts are accurate to
 * the data instead of hand-drawn shapes.
 */

export const ChartInput = z.object({
  type: z.enum(["bar", "stacked-bar", "horizontal-bar", "line", "area", "donut", "pie"]),
  labels: z.array(z.string().max(30)).min(1).max(40).describe("Categories or x values (months, days, segments)"),
  series: z
    .array(z.object({ name: z.string().max(40), values: z.array(z.number()).min(1).max(40) }))
    .min(1)
    .max(6)
    .describe("Donut and pie use the first series"),
  width: z.number().int().min(160).max(1600).default(560),
  height: z.number().int().min(120).max(1000).default(280),
  colors: z
    .array(z.string().regex(/^#[0-9a-fA-F]{6}$/))
    .max(6)
    .optional()
    .describe("Default: the design system's chart colors"),
  valuePrefix: z.string().max(4).optional().describe("e.g. $"),
  valueSuffix: z.string().max(4).optional().describe("e.g. %"),
  legend: z.boolean().default(true),
});
export type ChartInput = z.infer<typeof ChartInput>;

const FALLBACK = ["#2563EB", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#06B6D4"];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r1 = (n: number) => Math.round(n * 10) / 10;

/** fill="#RRGGBB" (+ fill-opacity for #RRGGBBAA, which SVG importers may not read). */
function paint(attr: "fill" | "stroke", hex: string): string {
  if (/^#[0-9a-fA-F]{8}$/.test(hex))
    return `${attr}="${hex.slice(0, 7)}" ${attr}-opacity="${r1(parseInt(hex.slice(7), 16) / 255)}"`;
  return `${attr}="${hex}"`;
}

/** Round axis bounds and a tick step of 1, 2, 2.5 or 5 × 10^n. */
export function niceScale(min: number, max: number, ticks = 5): { min: number; max: number; step: number } {
  if (min === max) max = min + 1;
  const span = max - min;
  const raw = span / ticks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}

function format(n: number, input: ChartInput): string {
  const abs = Math.abs(n);
  const v =
    abs >= 1e9
      ? `${r1(n / 1e9)}B`
      : abs >= 1e6
        ? `${r1(n / 1e6)}M`
        : abs >= 1e4
          ? `${r1(n / 1e3)}k`
          : `${Math.round(n * 100) / 100}`;
  return `${input.valuePrefix ?? ""}${v}${input.valueSuffix ?? ""}`;
}

export function chartHtml(
  input: ChartInput,
  theme: { colors?: string[]; muted?: string; grid?: string; text?: string } = {},
): string {
  const colors = input.colors?.length ? input.colors : theme.colors?.length ? theme.colors : FALLBACK;
  const muted = theme.muted ?? "#71717A";
  const grid = theme.grid ?? "#E4E4E7";
  const { width: W, height: H } = input;
  let svg: string;

  if (input.type === "donut" || input.type === "pie") {
    const values = input.series[0]!.values.map((v) => Math.max(0, v));
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const cx = W / 2,
      cy = H / 2,
      R = Math.min(W, H) / 2 - 4,
      inner = input.type === "donut" ? R * 0.62 : 0;
    let a0 = -Math.PI / 2;
    const arcs = values.map((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (r: number, a: number) => `${r1(cx + r * Math.cos(a))},${r1(cy + r * Math.sin(a))}`;
      const d = inner
        ? `M${p(R, a0)} A${r1(R)},${r1(R)} 0 ${large} 1 ${p(R, a1 - 1e-4)} L${p(inner, a1 - 1e-4)} A${r1(inner)},${r1(inner)} 0 ${large} 0 ${p(inner, a0)} Z`
        : `M${cx},${cy} L${p(R, a0)} A${r1(R)},${r1(R)} 0 ${large} 1 ${p(R, a1 - 1e-4)} Z`;
      a0 = a1;
      return `<path d="${d}" fill="${colors[i % colors.length]}"/>`;
    });
    svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-name="Chart">${arcs.join("")}</svg>`;
  } else {
    const horizontal = input.type === "horizontal-bar";
    const stacked = input.type === "stacked-bar";
    const n = input.labels.length;
    const sums = input.labels.map((_, i) => input.series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
    const all = input.series.flatMap((s) => s.values);
    const scale = niceScale(Math.min(0, ...all), stacked ? Math.max(...sums) : Math.max(...all));
    const left = horizontal ? 96 : 44,
      bottom = horizontal ? 24 : 28,
      top = 8,
      right = 8;
    const pw = W - left - right,
      ph = H - top - bottom;
    const val = (v: number) => (v - scale.min) / (scale.max - scale.min);
    const parts: string[] = [];
    for (let t = scale.min; t <= scale.max + 1e-9; t += scale.step) {
      const k = val(t);
      if (horizontal) {
        const x = r1(left + k * pw);
        parts.push(
          `<line x1="${x}" y1="${top}" x2="${x}" y2="${top + ph}" ${paint("stroke", grid)} stroke-width="1"/>`,
          `<text x="${x}" y="${H - 6}" font-size="11" ${paint("fill", muted)} text-anchor="middle">${esc(format(t, input))}</text>`,
        );
      } else {
        const y = r1(top + ph - k * ph);
        parts.push(
          `<line x1="${left}" y1="${y}" x2="${W - right}" y2="${y}" ${paint("stroke", grid)} stroke-width="1"/>`,
          `<text x="${left - 8}" y="${y + 4}" font-size="11" ${paint("fill", muted)} text-anchor="end">${esc(format(t, input))}</text>`,
        );
      }
    }
    const band = (horizontal ? ph : pw) / n;
    const every = Math.max(1, Math.ceil(n / Math.floor((horizontal ? ph : pw) / 48)));
    input.labels.forEach((label, i) => {
      if (i % every) return;
      const c = (horizontal ? top : left) + band * (i + 0.5);
      parts.push(
        horizontal
          ? `<text x="${left - 8}" y="${r1(c + 4)}" font-size="11" ${paint("fill", muted)} text-anchor="end">${esc(label)}</text>`
          : `<text x="${r1(c)}" y="${H - 8}" font-size="11" ${paint("fill", muted)} text-anchor="middle">${esc(label)}</text>`,
      );
    });
    if (input.type === "line" || input.type === "area") {
      input.series.forEach((s, si) => {
        const pts = s.values
          .slice(0, n)
          .map((v, i) => [r1(left + band * (i + 0.5)), r1(top + ph - val(v) * ph)] as const);
        const color = colors[si % colors.length];
        if (input.type === "area") {
          const base = r1(top + ph - val(Math.max(0, scale.min)) * ph);
          parts.push(
            `<path d="M${pts[0]![0]},${base} ${pts.map(([x, y]) => `L${x},${y}`).join(" ")} L${pts[pts.length - 1]![0]},${base} Z" fill="${color}" fill-opacity="0.15"/>`,
          );
        }
        parts.push(
          `<path d="${pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
        );
      });
    } else {
      const groups = stacked ? 1 : input.series.length;
      const inner = band * 0.7;
      const barW = inner / groups;
      input.labels.forEach((_, i) => {
        let acc = 0;
        input.series.forEach((s, si) => {
          const v = s.values[i] ?? 0;
          const color = colors[si % colors.length];
          const start = stacked ? val(acc) : val(Math.max(0, scale.min));
          const end = stacked ? val(acc + Math.max(0, v)) : val(v);
          acc += Math.max(0, v);
          const offset = (horizontal ? top : left) + band * i + (band - inner) / 2 + (stacked ? 0 : si * barW);
          const thick = r1((stacked ? inner : barW) - (groups > 1 ? 2 : 0));
          const radius = Math.min(4, thick / 2);
          parts.push(
            horizontal
              ? `<rect x="${r1(left + Math.min(start, end) * pw)}" y="${r1(offset)}" width="${r1(Math.abs(end - start) * pw)}" height="${thick}" rx="${radius}" fill="${color}"/>`
              : `<rect x="${r1(offset)}" y="${r1(top + ph - Math.max(start, end) * ph)}" width="${thick}" height="${r1(Math.abs(end - start) * ph)}" rx="${radius}" fill="${color}"/>`,
          );
        });
      });
    }
    svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-name="Chart">${parts.join("")}</svg>`;
  }

  const legendItems = input.type === "donut" || input.type === "pie" ? input.labels : input.series.map((s) => s.name);
  const legend =
    input.legend && legendItems.length > 1
      ? `\n  <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" data-name="Legend">${legendItems
          .map(
            (l, i) =>
              `<span class="flex items-center gap-1.5"><span class="size-2.5 rounded-full" style="background:${colors[i % colors.length]}"></span>${esc(l)}</span>`,
          )
          .join("")}</div>`
      : "";
  return `<div class="flex flex-col gap-3" data-name="${input.type} chart">\n  ${svg}${legend}\n</div>`;
}
