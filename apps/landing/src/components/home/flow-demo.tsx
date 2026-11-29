"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import { Check, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Frame } from "../frame";
import { Reveal } from "../reveal";

/* ---------- the flow on a Figma canvas (viewBox 560 × 400) ---------- */

const VB = { w: 560, h: 400 };
const FRAME = { w: 140, h: 96 };

const FRAMES = [
  { name: "Landing", x: 24, y: 70 },
  { name: "Pricing", x: 210, y: 70 },
  { name: "Sign up", x: 396, y: 70 },
  { name: "Onboarding", x: 24, y: 250 },
  { name: "Dashboard", x: 210, y: 250 },
  { name: "Settings", x: 396, y: 250 },
] as const;

/** Prototype connections: from the right edge of one frame to the next, as Figma draws them. */
const LINKS = [
  "M164 118 C 186 118, 188 118, 210 118",
  "M350 118 C 372 118, 374 118, 396 118",
  "M466 166 C 466 222, 94 194, 94 250",
  "M164 298 C 186 298, 188 298, 210 298",
  "M350 298 C 372 298, 374 298, 396 298",
];

/** One pass: frames appear, links draw, the prototype plays, then a rest before the next pass. */
const FRAME_STEP = 0.55;
const LINKS_AT = FRAMES.length * FRAME_STEP + 0.2;
const PLAY_AT = LINKS_AT + LINKS.length * 0.35 + 0.3;
const PLAY_EACH = 0.7;
const CYCLE_MS = (PLAY_AT + LINKS.length * PLAY_EACH + 2.4) * 1000;

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/**
 * A whole product as a flow on a Figma canvas: six desktop frames appear one by one inside a
 * section, the newest selected; prototype links draw between them, then a play dot runs the
 * journey like Present does. Restarts every pass while on screen; still under reduced motion.
 */
function FlowCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-80px" });
  const still = useReducedMotion();
  const [pass, setPass] = useState(0);

  useEffect(() => {
    if (still || !inView) return;
    const id = setInterval(() => setPass((n) => n + 1), CYCLE_MS);
    return () => clearInterval(id);
  }, [inView, still]);

  // Reduced motion, or not yet on screen: everything in its final place.
  const animate = inView && !still;
  const at = (delay: number) => (animate ? { delay } : { duration: 0 });

  return (
    <div
      ref={ref}
      className="flex h-full items-center overflow-hidden rounded-2xl border border-line bg-canvas"
      role="img"
      aria-label="A Figma canvas where six pages of a web app appear and are linked as a prototype"
    >
      <div className="relative aspect-[560/400] w-full">
        {/* Remounted on each pass, and when it comes on screen, so the build starts from the beginning. */}
        <div key={`${pass}-${animate}`} className="absolute inset-0">
          {/* The section the flow lives in, like a Figma section. */}
          <div
            className="absolute rounded-lg border border-dashed border-[#c9ccd3] bg-paper/50"
            style={{ left: pct(10, VB.w), top: pct(30, VB.h), right: pct(10, VB.w), bottom: pct(24, VB.h) }}
          >
            <span className="absolute -top-px left-3 -translate-y-full rounded-t-md bg-[#c9ccd3] px-2 py-0.5 text-[11px] font-medium text-ink">
              Web app
            </span>
          </div>

          {/* Prototype links. */}
          <svg viewBox={`0 0 ${VB.w} ${VB.h}`} className="absolute inset-0 size-full" aria-hidden="true">
            {LINKS.map((d, i) => (
              <g key={i}>
                <motion.path
                  d={d}
                  fill="none"
                  stroke="#0d99ff"
                  strokeWidth="1.6"
                  initial={{ pathLength: animate ? 0 : 1 }}
                  animate={{ pathLength: 1 }}
                  transition={{ ...at(LINKS_AT + i * 0.35), duration: animate ? 0.4 : 0 }}
                />
                <motion.circle
                  r="3.2"
                  fill="#0d99ff"
                  cx={d.split(" ")[0]!.slice(1)}
                  cy={d.split(" ")[1]}
                  initial={{ opacity: animate ? 0 : 1 }}
                  animate={{ opacity: 1 }}
                  transition={at(LINKS_AT + i * 0.35)}
                />
                {/* The play dot running this link during the prototype pass. */}
                {animate && (
                  <motion.circle
                    r="4.5"
                    fill="#155dfc"
                    stroke="#fff"
                    strokeWidth="1.5"
                    initial={{ offsetDistance: "0%", opacity: 0 }}
                    animate={{ offsetDistance: ["0%", "100%"], opacity: [0, 1, 1, 0] }}
                    transition={{ delay: PLAY_AT + i * PLAY_EACH, duration: PLAY_EACH, ease: "easeInOut" }}
                    style={{ offsetPath: `path("${d}")` }}
                  />
                )}
              </g>
            ))}
          </svg>

          {/* The frames. */}
          {FRAMES.map((f, i) => (
            <motion.div
              key={f.name}
              className="absolute"
              style={{ left: pct(f.x, VB.w), top: pct(f.y - 16, VB.h), width: pct(FRAME.w, VB.w) }}
              initial={{ opacity: animate ? 0 : 1, y: animate ? 8 : 0 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...at(i * FRAME_STEP), duration: animate ? 0.4 : 0 }}
            >
              <p className="mb-1 text-[11px] text-muted">{f.name}</p>
              <div className="relative aspect-[140/96] w-full overflow-hidden bg-paper ring-1 ring-line">
                <Page name={f.name} />
                {/* Selected while it is the newest frame. */}
                {animate && (
                  <motion.span
                    className="pointer-events-none absolute inset-0 outline outline-1 outline-[#0d99ff]"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 1, 1, 0] }}
                    transition={{ delay: i * FRAME_STEP, duration: FRAME_STEP + 0.3, times: [0, 0.1, 0.8, 1] }}
                  />
                )}
              </div>
            </motion.div>
          ))}

          {/* The Present badge, once the flow is linked. */}
          <motion.span
            className="absolute flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-[12px] font-medium text-white"
            style={{ right: pct(10, VB.w), bottom: pct(8, VB.h) }}
            initial={{ opacity: animate ? 0 : 1, y: animate ? 4 : 0 }}
            animate={{ opacity: 1, y: 0 }}
            transition={at(PLAY_AT - 0.2)}
          >
            <Play className="size-2.5 fill-current" /> Present · 6 pages linked
          </motion.span>
        </div>
      </div>
    </div>
  );
}

/* ---------- the six pages, as flat blocks ---------- */

const bar = (w: string, tone = "bg-line", h = "h-[3px]") => (
  <span className={`block ${h} rounded-full ${tone}`} style={{ width: w }} />
);

function Nav() {
  return (
    <div className="flex items-center gap-1 px-2 pt-1.5">
      <span className="size-1.5 rounded-sm bg-brand" />
      <span className="ml-auto h-[3px] w-4 rounded-full bg-line" />
      <span className="h-[5px] w-5 rounded-full bg-brand" />
    </div>
  );
}

function Page({ name }: { name: (typeof FRAMES)[number]["name"] }) {
  switch (name) {
    case "Landing":
      return (
        <>
          <Nav />
          <div className="flex flex-col items-center gap-1 pt-3">
            {bar("55%", "bg-brand", "h-[5px]")}
            {bar("38%")}
            <span className="mt-0.5 h-[6px] w-6 rounded-full bg-brand" />
          </div>
          <div className="mx-2 mt-2 h-6 rounded-sm bg-brand-soft" />
        </>
      );
    case "Pricing":
      return (
        <>
          <Nav />
          <div className="flex justify-center pt-2">{bar("40%", "bg-brand", "h-[4px]")}</div>
          <div className="grid grid-cols-3 gap-1 px-2 pt-2">
            {[0, 1, 2].map((k) => (
              <div
                key={k}
                className={`flex flex-col gap-0.5 rounded-sm border p-1 ${k === 1 ? "border-brand bg-brand-soft" : "border-line"}`}
              >
                {bar("60%", k === 1 ? "bg-brand" : "bg-brand", "h-[4px]")}
                {bar("90%")}
                {bar("70%")}
                <span className={`mt-1 h-[4px] rounded-full ${k === 1 ? "bg-brand" : "bg-line"}`} />
              </div>
            ))}
          </div>
        </>
      );
    case "Sign up":
      return (
        <div className="flex h-full">
          <div className="flex w-1/2 flex-col gap-1 p-2 pt-4">
            {bar("70%", "bg-brand", "h-[4px]")}
            <span className="mt-1 h-[7px] rounded-sm border border-line" />
            <span className="h-[7px] rounded-sm border border-line" />
            <span className="mt-0.5 h-[6px] rounded-full bg-brand" />
          </div>
          <div className="w-1/2 bg-brand-soft" />
        </div>
      );
    case "Dashboard":
      return (
        <div className="flex h-full">
          <div className="flex w-1/4 flex-col gap-1 border-r border-line p-1.5">
            <span className="size-1.5 rounded-sm bg-brand" />
            {bar("80%")}
            {bar("70%", "bg-brand")}
            {bar("60%")}
          </div>
          <div className="flex flex-1 flex-col gap-1 p-1.5">
            <div className="grid grid-cols-3 gap-1">
              {[0, 1, 2].map((k) => (
                <span key={k} className="h-3 rounded-sm border border-line" />
              ))}
            </div>
            <div className="flex flex-1 items-end gap-[3px] rounded-sm border border-line p-1">
              {[40, 65, 50, 80, 60, 90, 70].map((h, k) => (
                <span
                  key={k}
                  className={`flex-1 rounded-t-[1px] ${k === 5 ? "bg-brand" : "bg-brand-soft"}`}
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      );
    case "Onboarding":
      return (
        <div className="flex h-full flex-col items-center px-3 pt-3">
          {bar("45%", "bg-brand", "h-[4px]")}
          <div className="mt-1">{bar("60px")}</div>
          <div className="mt-2 grid w-full grid-cols-3 gap-1">
            {[0, 1, 2].map((k) => (
              <span
                key={k}
                className={`h-5 rounded-sm border ${k === 0 ? "border-brand bg-brand-soft" : "border-line"}`}
              />
            ))}
          </div>
          <div className="mt-2 flex gap-1">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`size-1 rounded-full ${k === 0 ? "bg-brand" : "bg-line"}`} />
            ))}
          </div>
          <span className="mt-1.5 h-[6px] w-10 rounded-full bg-brand" />
        </div>
      );
    default:
      return (
        <div className="flex h-full">
          <div className="flex w-1/4 flex-col gap-1 border-r border-line p-1.5">
            <span className="size-1.5 rounded-sm bg-brand" />
            {bar("80%")}
            {bar("60%")}
            {bar("70%", "bg-brand")}
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-2">
            {bar("40%", "bg-brand", "h-[4px]")}
            {[0, 1, 2].map((k) => (
              <div key={k} className="flex items-center gap-1 border-b border-line pb-1">
                {bar("50%")}
                <span className={`ml-auto h-[6px] w-[10px] rounded-full ${k < 2 ? "bg-brand" : "bg-line"}`} />
              </div>
            ))}
          </div>
        </div>
      );
  }
}

/* ---------- the section ---------- */

const POINTS = [
  "Plans the journey first: every page, what it holds and where it leads",
  "Builds each page in one design language, on your design system",
  "Links them as a prototype: press Present and click through",
];

/** Full flows: the animated flow on the left, the words on the right. */
export function FlowDemo() {
  return (
    <Frame id="apps" label="Full flows" meta="Web app flow">
      <div className="grid items-center gap-12 lg:grid-cols-[1.25fr_1fr] lg:items-stretch lg:gap-16">
        <Reveal className="min-w-0 lg:h-full">
          <FlowCanvas />
        </Reveal>
        <Reveal delay={0.1} className="lg:self-center">
          <p className="text-sm font-medium text-brand">Full flows</p>
          <h2 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            Ask for an app, get every screen
          </h2>
          <p className="mt-4 text-lg text-muted">
            Describe the product once. 9design works out the pages it needs and builds them all, not just the first
            screen.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-3 text-[15px] text-muted">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </Frame>
  );
}
