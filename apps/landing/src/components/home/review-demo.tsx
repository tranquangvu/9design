"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { Check, ScanSearch } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Frame } from "../frame";
import { Reveal } from "../reveal";

/** What the reviewer finds on the frame: a short label, and the value before and after the fix. */
const ISSUES = [
  { label: "Contrast", before: "2.9:1", after: "4.8:1" },
  { label: "Spacing", before: "12 / 20", after: "16 / 16" },
  { label: "Alignment", before: "4px off", after: "aligned" },
  { label: "Tap target", before: "32px", after: "44px" },
];

const START = 6.2;
const END = 9.1;

/** Two ticks of scanning, then one fix per tick, then a rest before the next pass. */
const TICK_MS = 1000;
const SCAN_TICKS = 2;
const FOUND_AT = SCAN_TICKS;
const HOLD_TICKS = 3;
const LAST_TICK = FOUND_AT + ISSUES.length + HOLD_TICKS;

/** Issues use shadcn rose like the fixed ones use green: rose-500 dots, a rose-100 tag with rose-700 text (5.2:1). */
const ISSUE = "#f43f5e";
const ISSUE_SOFT = "#ffe4e6";
const ISSUE_TEXT = "#be123c";
/** shadcn/Tailwind green: green-600 for fills, a green-100 tag with green-800 text. */
const FIXED = "#16a34a";
const FIXED_SOFT = "#dcfce7";
const FIXED_TEXT = "#166534";

const DOTS: CSSProperties = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Ccircle cx='1' cy='1' r='1' fill='%23d3d6dc'/%3E%3C/svg%3E\")",
};

const POINTS = [
  "Never saw the build, so it judges what is there, not what was meant",
  "Measures the real Figma layers: spacing, alignment, contrast, cut-off text",
  "Scores it against a design rubric, sends back fixes, then checks again",
];

/**
 * The review on a Figma canvas: a scan line passes over a landing frame, the reviewer pins what it
 * measured (contrast, spacing, alignment, tap target), then each fix lands, its tag turns green and
 * the score climbs. Loops while on screen; shows the passed result under reduced motion.
 */
function ReviewCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-80px" });
  const still = useReducedMotion();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (still || !inView) return;
    setTick(0);
    const id = setInterval(() => setTick((n) => (n >= LAST_TICK ? 0 : n + 1)), TICK_MS);
    return () => clearInterval(id);
  }, [inView, still]);

  const t = still ? LAST_TICK : tick;
  const scanning = t < FOUND_AT;
  const fixed = Math.max(0, Math.min(t - FOUND_AT, ISSUES.length));
  const isFixed = (i: number) => i < fixed;
  const done = fixed === ISSUES.length;
  const score = START + ((END - START) * fixed) / ISSUES.length;

  return (
    <div
      ref={ref}
      role="img"
      aria-label="A landing page frame being reviewed: four measured issues are pinned on it, fixed one by one, and the score rises to 9.1"
      className="flex w-full items-center overflow-hidden rounded-2xl bg-canvas lg:h-full"
      style={DOTS}
    >
      {/* The drawing keeps its 5:4 shape and sits centered when the column is taller. */}
      <div className="relative flex w-full flex-col gap-4 p-4 sm:block sm:aspect-[5/4] sm:p-0">
        {/* The frame under review. */}
        <div className="sm:absolute sm:top-[8%] sm:left-[5%] sm:w-[64%]">
          <p className="mb-1 text-[11px] text-muted">Landing — Desktop</p>
          <div className="relative bg-paper px-[7%] pt-[6%] pb-[8%] ring-1 ring-line">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-brand" />
              <span className="ml-auto h-[3px] w-5 rounded-full bg-line" />
              <span className="h-[3px] w-5 rounded-full bg-line" />
              {/* 4: the nav button grows to a real tap target. */}
              <motion.span
                className="relative rounded-full bg-brand"
                animate={{ width: isFixed(3) ? 30 : 24, height: isFixed(3) ? 11 : 8 }}
                transition={{ duration: 0.4 }}
              >
                <Tag show={!scanning} fixed={isFixed(3)} issue={ISSUES[3]!} className="top-full right-0 mt-1" />
              </motion.span>
            </div>

            <p className="mt-[9%] text-[15px] leading-tight font-semibold tracking-tight">Plan your week in minutes</p>

            {/* 1: the subtitle is too light until the fix. */}
            <div className="relative mt-2 flex flex-col gap-1">
              {[64, 46].map((w) => (
                <motion.span
                  key={w}
                  className="block h-[4px] rounded-full"
                  style={{ width: `${w}%` }}
                  animate={{ backgroundColor: isFixed(0) ? "#5d6470" : "#e1e4e9" }}
                  transition={{ duration: 0.4 }}
                />
              ))}
              <Tag show={!scanning} fixed={isFixed(0)} issue={ISSUES[0]!} className="-top-1 right-0" />
            </div>

            {/* 3: the second button sits lower until it is aligned. */}
            <div className="relative mt-[7%] flex items-start gap-2">
              <span className="h-[14px] w-16 rounded-full bg-brand" />
              <motion.span
                className="h-[14px] w-14 rounded-full border border-line"
                animate={{ y: isFixed(2) ? 0 : 4 }}
                transition={{ duration: 0.4 }}
              />
              <Tag show={!scanning} fixed={isFixed(2)} issue={ISSUES[2]!} className="top-0 right-0" />
            </div>

            {/* 2: uneven gaps between the tiles until they are evened out. */}
            <div className="relative mt-[9%] flex">
              {[0, 1, 2].map((k) => (
                <motion.span
                  key={k}
                  className={`h-12 flex-1 rounded-md ${k === 1 ? "bg-brand-soft" : "bg-soft"}`}
                  animate={{ marginLeft: k === 0 ? 0 : isFixed(1) ? 8 : k === 1 ? 4 : 12 }}
                  transition={{ duration: 0.4 }}
                />
              ))}
              <Tag show={!scanning} fixed={isFixed(1)} issue={ISSUES[1]!} className="-bottom-3 left-[30%]" />
            </div>

            {/* The scan line while the reviewer looks the frame over. */}
            <AnimatePresence>
              {scanning && (
                <motion.span
                  key="scan"
                  className="pointer-events-none absolute inset-x-0 h-8 border-b-2 border-brand bg-brand/10"
                  initial={{ top: "0%", opacity: 0 }}
                  animate={{ top: "85%", opacity: [0, 1, 1, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: (SCAN_TICKS * TICK_MS) / 1000, ease: "easeInOut" }}
                />
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* The review card, floating over the canvas like a plugin panel. */}
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line sm:absolute sm:right-[4%] sm:bottom-[6%] sm:w-[40%] sm:min-w-[150px]">
          <div className="flex items-center gap-2.5">
            {scanning ? (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                <ScanSearch className="size-5" />
              </span>
            ) : (
              <ScoreRing value={score} done={done} />
            )}
            <div className="min-w-0">
              <p className="text-[12px] font-semibold">Design review</p>
              <p className="text-[11px] text-muted">
                {scanning ? "Measuring layers…" : done ? "Round 2 · passed" : `${ISSUES.length - fixed} to fix`}
              </p>
            </div>
          </div>
          <ul className="mt-2.5 flex flex-col gap-1.5 border-t border-line pt-2.5">
            {ISSUES.map((issue, i) => (
              <li key={issue.label} className="flex items-center gap-2 text-[11px]">
                <span
                  className="flex size-3.5 shrink-0 items-center justify-center rounded-full text-white transition-colors"
                  style={{ background: scanning ? "#e1e4e9" : isFixed(i) ? FIXED : ISSUE }}
                >
                  {isFixed(i) && <Check className="size-2.5" strokeWidth={4} />}
                </span>
                <span className={scanning ? "text-faint" : "text-ink"}>{issue.label}</span>
                <span className="ml-auto text-faint tabular-nums">
                  {scanning ? "…" : isFixed(i) ? issue.after : issue.before}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** A measurement tag pinned on the frame: rose with the measured value, green once fixed. */
function Tag({
  show,
  fixed,
  issue,
  className,
}: {
  show: boolean;
  fixed: boolean;
  issue: (typeof ISSUES)[number];
  className: string;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          key={fixed ? "fixed" : "open"}
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className={`absolute z-10 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-white ${className}`}
          style={fixed ? { background: FIXED_SOFT, color: FIXED_TEXT } : { background: ISSUE_SOFT, color: ISSUE_TEXT }}
        >
          {fixed && <Check className="size-3" strokeWidth={3} />}
          {fixed ? issue.after : issue.before}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** The score as a ring that fills toward 10. */
function ScoreRing({ value, done }: { value: number; done: boolean }) {
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center">
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" stroke="var(--color-line)" strokeWidth="3" />
        <motion.circle
          cx="18"
          cy="18"
          r="15"
          fill="none"
          stroke={done ? FIXED : "var(--color-brand)"}
          strokeWidth="3"
          strokeLinecap="round"
          animate={{ pathLength: value / 10 }}
          transition={{ duration: 0.5 }}
        />
      </svg>
      <span className="text-[12px] font-semibold tabular-nums" style={{ color: done ? FIXED_TEXT : undefined }}>
        {value.toFixed(1)}
      </span>
    </span>
  );
}

function Point({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-3 text-[15px] text-muted">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
        <Check className="size-3" strokeWidth={3} />
      </span>
      {children}
    </li>
  );
}

/** Review: the words on the left, the review happening on the canvas on the right. */
export function ReviewDemo() {
  return (
    <Frame id="review" label="Review" meta="Landing · round 2">
      <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.25fr] lg:items-stretch lg:gap-16">
        <Reveal className="lg:self-center">
          <p className="text-sm font-medium text-brand">Review</p>
          <h2 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            A design lead&apos;s eye on every screen
          </h2>
          <p className="mt-4 text-lg text-muted">
            Before a design reaches you, a second reviewer pulls it apart: cut-off text, weak contrast, cards that
            don&apos;t line up. Then it gets fixed. You only see the version that passed.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {POINTS.map((p) => (
              <Point key={p}>{p}</Point>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={0.1} className="min-w-0 lg:h-full">
          <ReviewCanvas />
        </Reveal>
      </div>
    </Frame>
  );
}
