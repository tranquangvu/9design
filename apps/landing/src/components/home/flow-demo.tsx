"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import { Check, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DOTS } from "@/lib/dots";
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
      style={DOTS}
      role="img"
      aria-label="A Figma canvas where six pages of a web app appear and are linked as a prototype"
    >
      <div className="relative aspect-[560/400] w-full">
        {/* Remounted on each pass, and when it comes on screen, so the build starts from the beginning. */}
        <div key={`${pass}-${animate}`} className="absolute inset-0">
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
            <div
              key={f.name}
              className="absolute"
              style={{ left: pct(f.x, VB.w), top: pct(f.y - 16, VB.h), width: pct(FRAME.w, VB.w) }}
            >
              {/*
               * A page that has not been drawn yet holds its place as a skeleton, so the flow keeps
               * its shape through the whole pass instead of growing into it. It mirrors the real
               * frame's markup — a line for the name, then the same aspect box — so the two line up
               * to the pixel while they cross-fade.
               */}
              {animate && (
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-0"
                  initial={{ opacity: 1 }}
                  animate={{ opacity: 0 }}
                  transition={{ ...at(i * FRAME_STEP), duration: 0.4 }}
                >
                  <p className="mb-1 text-[11px]">
                    <span className="inline-block h-[6px] w-10 rounded-full bg-line align-middle" />
                  </p>
                  {/* A filled skeleton with the rough shape of a page: a bar, a heading, a block, two lines. */}
                  <div className="flex aspect-[140/96] w-full animate-pulse flex-col gap-1.5 rounded-lg bg-soft p-3 ring-1 ring-line">
                    <span className="h-1.5 w-1/4 rounded-full bg-line" />
                    <span className="mt-1 h-2 w-1/2 rounded-full bg-line" />
                    <span className="flex-1 rounded-md bg-line/70" />
                    <span className="h-1.5 w-3/4 rounded-full bg-line" />
                    <span className="h-1.5 w-1/2 rounded-full bg-line" />
                  </div>
                </motion.div>
              )}

              <motion.div
                initial={{ opacity: animate ? 0 : 1, y: animate ? 8 : 0 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...at(i * FRAME_STEP), duration: animate ? 0.4 : 0 }}
              >
                <p className="mb-1 text-[11px] text-muted">{f.name}</p>
                <div className="relative aspect-[140/96] w-full overflow-hidden rounded-lg bg-paper ring-1 ring-line">
                  <Page name={f.name} />
                  {/* Selected while it is the newest frame. */}
                  {animate && (
                    <motion.span
                      className="pointer-events-none absolute inset-0 rounded-lg outline outline-1 outline-[#0d99ff]"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: [0, 1, 1, 0] }}
                      transition={{ delay: i * FRAME_STEP, duration: FRAME_STEP + 0.3, times: [0, 0.1, 0.8, 1] }}
                    />
                  )}
                </div>
              </motion.div>
            </div>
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

/* ---------- the six pages, as flat wireframes ---------- */

/*
 * Four tones keep the six pages one design language in both themes: ink for headings, a faint
 * grey for body text, the brand for actions, and soft surfaces for cards. Every page fills its
 * frame top to bottom, so none reads as a half-empty box.
 */
const HEAD = "bg-ink/75";
const TEXT = "bg-faint/35";
const CARD = "rounded-md bg-soft ring-1 ring-line";

const bar = (w: string, tone = TEXT, h = "h-[3px]") => (
  <span className={`block shrink-0 ${h} rounded-full ${tone}`} style={{ width: w }} />
);

const pill = (w: string, filled = true, h = "h-[7px]") => (
  <span
    className={`block shrink-0 ${h} rounded-full ${filled ? "bg-brand" : "ring-1 ring-line ring-inset"}`}
    style={{ width: w }}
  />
);

function Nav() {
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-1.5">
      <span className="size-2 rounded-[3px] bg-brand" />
      <span className="ml-auto flex gap-1">
        {bar("10px")}
        {bar("10px")}
        {bar("10px")}
      </span>
      {pill("16px", true, "h-[6px]")}
    </div>
  );
}

/** The app sidebar shared by Dashboard and Settings, with the open page marked. */
function Sidebar({ active }: { active: number }) {
  return (
    <div className="flex w-[26%] shrink-0 flex-col gap-1 border-r border-line bg-soft p-1.5">
      <span className="mb-0.5 size-2 rounded-[3px] bg-brand" />
      {[0, 1, 2, 3].map((k) => (
        <span
          key={k}
          className={`flex items-center gap-1 rounded-[3px] px-1 py-[2px] ${k === active ? "bg-brand-soft" : ""}`}
        >
          <span className={`size-[5px] shrink-0 rounded-full ${k === active ? "bg-brand" : "bg-faint/40"}`} />
          {bar(k === active ? "60%" : "50%", k === active ? "bg-brand" : TEXT, "h-[2.5px]")}
        </span>
      ))}
    </div>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span className={`relative ml-auto h-[7px] w-3 shrink-0 rounded-full ${on ? "bg-brand" : "bg-faint/30"}`}>
      <span className={`absolute top-px size-[5px] rounded-full bg-paper ${on ? "right-px" : "left-px"}`} />
    </span>
  );
}

function Page({ name }: { name: (typeof FRAMES)[number]["name"] }) {
  switch (name) {
    case "Landing":
      return (
        <div className="flex h-full flex-col">
          <Nav />
          <div className="flex flex-col items-center gap-[3px] pt-2">
            {bar("58%", HEAD, "h-[4px]")}
            {bar("42%", HEAD, "h-[4px]")}
            {bar("50%", TEXT, "h-[2.5px]")}
            <span className="mt-0.5 flex gap-1">
              {pill("22px")}
              {pill("22px", false)}
            </span>
          </div>
          {/* The product shot, cut off by the fold. */}
          <div className={`mx-3 mt-2 -mb-1 flex flex-1 flex-col gap-1 p-1.5 ${CARD}`}>
            <span className="flex gap-[3px]">
              {[0, 1, 2].map((k) => (
                <span key={k} className="size-[3px] rounded-full bg-faint/40" />
              ))}
            </span>
            <span className="flex flex-1 gap-1">
              <span className="w-1/4 rounded-[3px] bg-faint/15" />
              <span className="flex-1 rounded-[3px] bg-brand-soft" />
            </span>
          </div>
        </div>
      );

    case "Pricing":
      return (
        <div className="flex h-full flex-col">
          <Nav />
          <div className="flex justify-center pt-1.5">{bar("40%", HEAD, "h-[4px]")}</div>
          <div className="grid min-h-0 flex-1 grid-cols-3 items-end gap-1 p-1.5">
            {[0, 1, 2].map((k) => {
              const featured = k === 1;
              return (
                <div
                  key={k}
                  className={`flex flex-col gap-[3px] rounded-md p-1 ${
                    featured ? "h-full bg-brand-soft ring-1 ring-brand" : `h-[88%] ${CARD}`
                  }`}
                >
                  {bar("50%", featured ? "bg-brand" : TEXT, "h-[2.5px]")}
                  {bar("70%", HEAD, "h-[4px]")}
                  {[0, 1].map((r) => (
                    <span key={r} className="flex items-center gap-[3px]">
                      <span className={`size-[3px] shrink-0 rounded-full ${featured ? "bg-brand" : "bg-faint/50"}`} />
                      {bar(r === 1 ? "60%" : "75%", TEXT, "h-[2px]")}
                    </span>
                  ))}
                  <span className="mt-auto">{pill("100%", featured, "h-[5px]")}</span>
                </div>
              );
            })}
          </div>
        </div>
      );

    case "Sign up":
      return (
        <div className="flex h-full">
          <div className="flex w-[55%] flex-col gap-[3px] p-2">
            <span className="size-2 rounded-[3px] bg-brand" />
            <span className="mt-1">{bar("75%", HEAD, "h-[4px]")}</span>
            {bar("55%", TEXT, "h-[2.5px]")}
            <span className="mt-1 h-[8px] shrink-0 rounded-[3px] bg-soft ring-1 ring-line" />
            <span className="h-[8px] shrink-0 rounded-[3px] bg-soft ring-1 ring-line" />
            <span className="mt-0.5">{pill("100%", true, "h-[7px]")}</span>
            <span className="mt-auto flex items-center gap-1">
              {bar("30%", TEXT, "h-[2px]")}
              {bar("20%", "bg-brand", "h-[2px]")}
            </span>
          </div>
          {/* The brand side: a testimonial card on the soft brand colour. */}
          <div className="flex flex-1 items-center justify-center bg-brand-soft p-2">
            <div className="flex w-full flex-col gap-1 rounded-md bg-paper p-1.5 ring-1 ring-line">
              {bar("90%", TEXT, "h-[2.5px]")}
              {bar("70%", TEXT, "h-[2.5px]")}
              <span className="mt-0.5 flex items-center gap-1">
                <span className="size-2.5 rounded-full bg-brand/60" />
                {bar("40%", HEAD, "h-[2.5px]")}
              </span>
            </div>
          </div>
        </div>
      );

    case "Onboarding":
      return (
        <div className="flex h-full flex-col p-2">
          {/* Step one of three. */}
          <div className="flex gap-1">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`h-[3px] flex-1 rounded-full ${k === 0 ? "bg-brand" : "bg-faint/25"}`} />
            ))}
          </div>
          <div className="flex flex-col items-center gap-[3px] pt-2">
            {bar("55%", HEAD, "h-[4px]")}
            {bar("40%", TEXT, "h-[2.5px]")}
          </div>
          <div className="mt-1.5 grid min-h-0 flex-1 grid-cols-3 gap-1">
            {[0, 1, 2].map((k) => (
              <span
                key={k}
                className={`flex flex-col items-center justify-center gap-1 rounded-md ${
                  k === 0 ? "bg-brand-soft ring-1 ring-brand" : CARD
                }`}
              >
                <span className={`size-2 rounded-full ${k === 0 ? "bg-brand" : "bg-faint/30"}`} />
                {bar("50%", k === 0 ? "bg-brand" : TEXT, "h-[2.5px]")}
              </span>
            ))}
          </div>
          <div className="mt-1.5 flex items-center">
            {bar("14%")}
            <span className="ml-auto">{pill("30px", true, "h-[6px]")}</span>
          </div>
        </div>
      );

    case "Dashboard":
      return (
        <div className="flex h-full">
          <Sidebar active={0} />
          <div className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
            <div className="flex items-center gap-1">
              {bar("38%", HEAD, "h-[4px]")}
              <span className="ml-auto size-2.5 rounded-full bg-faint/30" />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[0, 1, 2].map((k) => (
                <span key={k} className={`flex flex-col gap-[3px] p-1 ${CARD}`}>
                  {bar("60%", TEXT, "h-[2px]")}
                  {bar("45%", k === 0 ? "bg-brand" : HEAD, "h-[4px]")}
                </span>
              ))}
            </div>
            <div className={`flex min-h-0 flex-1 items-end gap-[3px] px-1.5 pt-2 pb-1 ${CARD}`}>
              {[40, 62, 48, 78, 58, 92, 70].map((h, k) => (
                <span
                  key={k}
                  className={`flex-1 rounded-t-[2px] ${k === 5 ? "bg-brand" : "bg-brand/30"}`}
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      );

    default:
      return (
        <div className="flex h-full">
          <Sidebar active={3} />
          <div className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
            {bar("34%", HEAD, "h-[4px]")}
            {/* Tabs, the first one open. */}
            <div className="flex items-end gap-2 border-b border-line">
              <span className="border-b border-brand pb-[3px]">{bar("12px", "bg-brand", "h-[2.5px]")}</span>
              <span className="pb-1">{bar("12px", TEXT, "h-[2.5px]")}</span>
              <span className="pb-1">{bar("12px", TEXT, "h-[2.5px]")}</span>
            </div>
            <div className={`flex min-h-0 flex-1 flex-col justify-around px-1.5 ${CARD}`}>
              {[true, true, false].map((on, k) => (
                <span key={k} className="flex items-center gap-1">
                  <span className="flex flex-col gap-[3px]" style={{ width: "60%" }}>
                    {bar("70%", HEAD, "h-[2.5px]")}
                    {bar("100%", TEXT, "h-[2px]")}
                  </span>
                  <Toggle on={on} />
                </span>
              ))}
            </div>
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
