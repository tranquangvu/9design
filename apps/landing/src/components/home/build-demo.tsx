"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import {
  ArrowUp,
  Box,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronLeft,
  Code,
  Eye,
  Frame,
  Hand,
  Hash,
  House,
  Loader2,
  MessageCircle,
  MessagesSquare,
  MousePointer2,
  Paintbrush,
  PenTool,
  Play,
  Plug,
  Plus,
  ScanSearch,
  Square,
  Type,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/* ---------- the story on one timeline (ticks of TICK_MS) ---------- */

const PROMPT = "A booking app for a yoga studio";
const TICK_MS = 100;
/** Typing, then sent; research; the flow plan and its diagram; four pages; verify and link; rest. */
const SENT = 22;
const RESEARCH = 24;
const PLAN = 32;
const PAGE_AT = [44, 56, 68, 80];
const VERIFY = 92;
const DONE = 104;
const LOOP = 130;

const PAGES = ["Home", "Schedule", "Class detail", "Booking"] as const;

/** What each page is for, shown under its name in the user flow diagram. */
const FLOW_STEPS = [{ note: "Browse" }, { note: "Pick a time" }, { note: "Details" }, { note: "Checkout" }] as const;

/** The mock is drawn at this size and scaled to the space it gets. */
const W = 1440;
const H = 680;
const SIDE = 240;
const BAR = 38;

/** Where the phones sit on the canvas (canvas coordinates). */
const PHONE = { top: 250, left: 384, width: 120, gap: 22 };
const phoneX = (i: number) => PHONE.left + i * (PHONE.width + PHONE.gap);

/** Where the 9design cursor points (canvas coordinates) at each moment. */
function cursorAt(t: number): { x: number; y: number } {
  if (t < PLAN) return { x: 860, y: 700 };
  if (t < PAGE_AT[0]!) return { x: 760, y: 120 };
  for (let i = PAGES.length - 1; i >= 0; i--) {
    if (t >= PAGE_AT[i]! && t < VERIFY) return { x: phoneX(i) + 90, y: PHONE.top + 160 + ((t - PAGE_AT[i]!) % 12) * 6 };
  }
  if (t < DONE) return { x: phoneX(3) + 110, y: PHONE.top + 320 };
  return { x: 900, y: 690 };
}

/**
 * The hero: a Figma desktop window with the 9design plugin open, playing on its own. A prompt
 * for a whole app is typed and sent; the plugin researches, plans four pages and draws the user
 * flow; the pages are built one by one while the layers panel fills in and the 9design cursor
 * draws; then every page is checked and linked as a prototype. Loops while on screen.
 */
export function BuildDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-40px" });
  const still = useReducedMotion();
  const [t, setT] = useState(0);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    if (still || !inView) return;
    const id = setInterval(() => setT((v) => (v + 1) % LOOP), TICK_MS);
    return () => clearInterval(id);
  }, [inView, still]);

  // Scale the fixed-size mock to its container, like a screenshot that stays sharp.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry!.contentRect.width / W)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const now = still ? DONE : t;

  return (
    <div ref={ref} className="w-full" style={{ height: H * scale }}>
      <div
        className="relative origin-top-left overflow-hidden rounded-xl border border-(--fig-line) bg-(--fig-panel) text-[11px] text-(--fig-text) shadow-[0_32px_80px_-28px_rgba(16,24,40,0.28),0_8px_24px_-12px_rgba(16,24,40,0.12)] select-none"
        style={{ width: W, height: H, transform: `scale(${scale})` }}
        aria-label="A Figma window with the 9design plugin building a four-page yoga booking app"
        role="img"
      >
        <TitleBar />
        <div className="flex" style={{ height: H - BAR }}>
          <LayersPanel now={now} />
          <Canvas now={now} still={!!still} />
          <DesignPanel now={now} />
        </div>
        <Plugin now={now} />
      </div>
    </div>
  );
}

/** The page being built at this moment, or -1. */
const building = (t: number) => (t >= VERIFY ? -1 : PAGE_AT.reduce((p, at, i) => (t >= at ? i : p), -1));

/* ---------- Figma chrome ---------- */

function TitleBar() {
  return (
    <div className="flex items-center border-b border-(--fig-line) bg-(--fig-canvas) px-3" style={{ height: BAR }}>
      <div className="flex gap-2">
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
      </div>
      <House className="ml-6 size-4 text-(--fig-text-3)" />
      <div className="ml-4 flex h-full items-center gap-2 border-x border-(--fig-line) bg-(--fig-panel) px-4 text-[12px]">
        <Frame className="size-3.5 text-(--fig-text-3)" />
        Stillwater — App
        <X className="ml-3 size-3 text-(--fig-text-3)" />
      </div>
      <Plus className="ml-3 size-4 text-(--fig-text-3)" />
    </div>
  );
}

function LayersPanel({ now }: { now: number }) {
  const current = building(now);
  return (
    <aside className="flex shrink-0 flex-col border-r border-(--fig-line)" style={{ width: SIDE }}>
      <div className="border-b border-(--fig-line) px-4 py-3">
        <p className="flex items-center gap-1 text-[13px] font-semibold">
          Stillwater <ChevronDown className="size-3 text-(--fig-text-3)" />
        </p>
        <p className="mt-0.5 text-(--fig-text-3)">
          Drafts <span className="ml-1 rounded bg-(--fig-select) px-1 text-[#0d99ff]">Free</span>
        </p>
      </div>
      <div className="border-b border-(--fig-line) px-2 py-2">
        <p className="px-2 pb-1.5 font-semibold">Pages</p>
        <p className="rounded bg-(--fig-hover) px-2 py-1.5">Page 1</p>
        <p className="px-2 py-1.5 text-(--fig-text-2)">Design System</p>
      </div>
      <div className="px-2 py-2">
        <p className="px-2 pb-1.5 font-semibold">Layers</p>
        {now >= PLAN && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-1.5 px-2 py-1.5">
            <ChevronDown className="size-3 text-(--fig-text-3)" />
            <Square className="size-3 text-(--fig-text-3)" />
            Stillwater — flow
          </motion.p>
        )}
        {now >= PLAN + 4 && (
          <motion.p
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-1.5 py-1.5 pr-2 pl-8 text-(--fig-text-2)"
          >
            <Workflow className="size-3 text-(--fig-text-3)" />
            User flow
          </motion.p>
        )}
        <AnimatePresence>
          {PAGES.map(
            (name, i) =>
              now >= PAGE_AT[i]! && (
                <motion.div
                  key={name}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                >
                  <p
                    className={`flex items-center gap-1.5 rounded py-1.5 pr-2 pl-8 ${
                      current === i ? "bg-(--fig-select)" : "text-(--fig-text-2)"
                    }`}
                  >
                    <Hash className="size-3 text-(--fig-text-3)" />
                    {name}
                  </p>
                  {current === i &&
                    ["Status bar", "Content", "Tab bar"].map((child) => (
                      <p key={child} className="flex items-center gap-1.5 py-1 pl-14 text-(--fig-text-3)">
                        <Frame className="size-2.5" />
                        {child}
                      </p>
                    ))}
                </motion.div>
              ),
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}

function DesignPanel({ now }: { now: number }) {
  const current = building(now);
  return (
    <aside className="flex shrink-0 flex-col border-l border-(--fig-line)" style={{ width: SIDE }}>
      <div className="flex items-center justify-between border-b border-(--fig-line) px-3 py-2.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#0d99ff] text-[11px] font-semibold text-white">
            B
          </span>
          <span className="truncate font-medium">Ben Tran</span>
        </span>
        <div className="flex items-center gap-2">
          <Play className="size-3.5 text-(--fig-text-2)" />
          <span className="rounded-md bg-[#0d99ff] px-2.5 py-1 font-medium text-white">Share</span>
        </div>
      </div>
      <div className="flex items-center gap-3 border-b border-(--fig-line) px-3 py-2.5">
        <span className="rounded bg-(--fig-hover) px-2 py-0.5 font-medium">Design</span>
        <span className={now >= DONE ? "font-medium text-[#0d99ff]" : "text-(--fig-text-3)"}>Prototype</span>
        <span className="ml-auto text-(--fig-text-3)">25%</span>
      </div>
      {current >= 0 ? (
        <>
          <Field title={`Frame · ${PAGES[current]}`}>
            <div className="mb-2 flex items-center justify-between rounded bg-(--fig-input) px-2 py-1.5">
              iPhone 16 <ChevronDown className="size-3 text-(--fig-text-3)" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input k="W" v="393" />
              <Input k="H" v="852" />
            </div>
          </Field>
          <Field title="Auto layout">
            <div className="grid grid-cols-2 gap-2">
              <Input k="↕" v="spacing/16" />
              <Input k="⇥" v="spacing/4" />
            </div>
          </Field>
          <Field title="Fill">
            <Chip swatch="bg-(--app-bg) border border-(--app-dim)">background</Chip>
          </Field>
          <Field title="Selection colors">
            <div className="flex flex-col gap-1.5">
              <Chip swatch="bg-[#155dfc]">primary</Chip>
              <Chip swatch="bg-(--app-ink)">foreground</Chip>
            </div>
          </Field>
        </>
      ) : now >= DONE ? (
        <Field title="Prototype">
          <div className="flex flex-col gap-1.5">
            {["Home → Schedule", "Schedule → Class detail", "Class detail → Booking"].map((l) => (
              <Chip key={l} swatch="bg-[#0d99ff]">
                {l}
              </Chip>
            ))}
          </div>
          <p className="mt-2 text-(--fig-text-3)">On tap · Push · iOS</p>
        </Field>
      ) : (
        <Field title="Page">
          {/* The page colour is the canvas behind it, which Figma darkens with its own theme. */}
          <Chip swatch="bg-(--fig-canvas) border border-(--fig-line)">
            <span className="dark:hidden">F5F5F5</span>
            <span className="hidden dark:inline">1E1E1E</span>
          </Chip>
        </Field>
      )}
    </aside>
  );
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-b border-(--fig-line) px-3 py-3">
      <p className="mb-2 font-semibold">{title}</p>
      {children}
    </div>
  );
}

function Input({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded bg-(--fig-input) px-2 py-1.5">
      <span className="text-(--fig-text-3)">{k}</span>
      {v}
    </div>
  );
}

function Chip({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded bg-(--fig-input) px-2 py-1.5">
      <span className={`size-3 rounded-sm ${swatch}`} />
      {children}
    </div>
  );
}

/* ---------- the canvas: the user flow and the four pages ---------- */

function Canvas({ now, still }: { now: number; still: boolean }) {
  const current = building(now);
  const cursor = cursorAt(now);
  const verifying = now >= VERIFY && now < DONE;
  const linked = now >= DONE;

  return (
    <div className="relative flex-1 overflow-hidden bg-(--fig-canvas)">
      {/* The user flow diagram, drawn from the plan before any page. */}
      <AnimatePresence>
        {now >= PLAN + 4 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute"
            style={{ left: PHONE.left - 8, top: 56 }}
          >
            <p className="mb-1.5 text-(--fig-text-3)">Stillwater · user flow</p>
            <div className="flex items-center rounded-xl border border-(--fig-line) bg-(--app-bg) p-2 text-(--app-ink)">
              {PAGES.map((name, i) => {
                const started = now >= PAGE_AT[i]!;
                const active = current === i;
                const done = started && !active;
                return (
                  <div key={name} className="flex items-center">
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.15 }}
                      className={`relative flex items-center rounded-lg px-2.5 py-1 ring-1 transition-colors duration-300 ${
                        started ? "bg-(--app-soft) ring-[#155dfc]/60" : "bg-(--app-bg) ring-(--app-line)"
                      }`}
                    >
                      <span className="flex flex-col leading-tight">
                        <span className="text-[11px] font-medium whitespace-nowrap">{name}</span>
                        <span className="text-[10px] whitespace-nowrap text-(--app-muted)">{FLOW_STEPS[i]!.note}</span>
                      </span>
                      {/* Built: a check; being built: a spinner, the same marks as the plan card. */}
                      {(done || active) && (
                        <span className="absolute -top-1.5 -right-1.5 flex size-3.5 items-center justify-center rounded-full bg-[#155dfc] text-white ring-2 ring-(--app-bg)">
                          {done ? (
                            <Check className="size-2" strokeWidth={3.5} />
                          ) : (
                            <Loader2 className="size-2 animate-spin" strokeWidth={3} />
                          )}
                        </span>
                      )}
                    </motion.div>
                    {i < PAGES.length - 1 && (
                      <svg viewBox="0 0 28 10" className="mx-0.5 h-2.5 w-5" aria-hidden="true">
                        <circle cx="2" cy="5" r="1.6" fill={now >= PAGE_AT[i + 1]! ? "#155dfc" : "var(--app-dim)"} />
                        <motion.path
                          d="M5 5 H24 M20.5 1.5 L24.5 5 L20.5 8.5"
                          fill="none"
                          stroke={now >= PAGE_AT[i + 1]! ? "#155dfc" : "var(--app-dim)"}
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          initial={{ pathLength: 0 }}
                          animate={{ pathLength: 1 }}
                          transition={{ delay: 0.2 + i * 0.15, duration: 0.4 }}
                        />
                      </svg>
                    )}
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* The four iPhone frames. */}
      {PAGES.map((name, i) => {
        const shownAt = PAGE_AT[i]!;
        const step = now - shownAt;
        const selected = current === i;
        return (
          <AnimatePresence key={name}>
            {now >= shownAt && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="absolute"
                style={{ left: phoneX(i), top: PHONE.top - 20, width: PHONE.width }}
              >
                <p className={`mb-1.5 truncate ${selected ? "text-[#0d99ff]" : "text-(--fig-text-3)"}`}>{name}</p>
                <div
                  className={`relative overflow-hidden rounded-[18px] bg-(--app-bg) text-(--app-ink) ${
                    selected ? "outline outline-1 outline-[#0d99ff]" : "ring-1 ring-(--fig-line)"
                  }`}
                  style={{ height: PHONE.width * (852 / 393) }}
                >
                  <div className="flex items-center justify-between px-3 pt-2 text-[6px] font-semibold">
                    9:41 <span className="h-2 w-6 rounded-full bg-black" />
                    {/* A full battery: the shell, filled to its inner edge. */}
                    <span className="flex h-1.5 w-2.5 items-center rounded-sm border border-(--app-ink) p-px">
                      <span className="h-full w-full rounded-[1px] bg-(--app-ink)" />
                    </span>
                  </div>
                  <div className="flex flex-col px-2.5 pt-2">
                    {i === 0 && <HomePage step={step} />}
                    {i === 1 && <SchedulePage step={step} />}
                    {i === 2 && <DetailPage step={step} />}
                    {i === 3 && <BookingPage step={step} />}
                  </div>
                  {verifying && (
                    <motion.span
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="pointer-events-none absolute inset-1 rounded-[15px] border border-dashed border-[#e8590c]"
                    />
                  )}
                </div>
                {selected && (
                  <p className="mt-1.5 w-max rounded bg-[#0d99ff] px-1.5 py-0.5 text-[11px] text-white">393 × 852</p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        );
      })}

      {/* Prototype connections, once the flow is linked. */}
      {linked &&
        [0, 1, 2].map((i) => (
          <svg
            key={i}
            className="absolute"
            style={{ left: phoneX(i) + PHONE.width - 4, top: PHONE.top + 120, width: PHONE.gap + 8, height: 24 }}
            viewBox="0 0 34 24"
            aria-hidden="true"
          >
            <motion.path
              d="M4 12 C 14 2, 20 22, 30 12"
              fill="none"
              stroke="#0d99ff"
              strokeWidth="1.5"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.5, delay: i * 0.2 }}
            />
            <circle cx="4" cy="12" r="2.5" fill="#0d99ff" />
            <circle cx="30" cy="12" r="2.5" fill="white" stroke="#0d99ff" strokeWidth="1.5" />
          </svg>
        ))}

      {verifying && (
        <motion.span
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="absolute rounded bg-[#e8590c] px-1.5 py-0.5 font-mono text-[11px] text-white"
          style={{ left: phoneX(3), top: PHONE.top + 310 }}
        >
          tap 44 · AA contrast · safe area
        </motion.span>
      )}

      {!still && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute z-20"
          animate={{ left: cursor.x, top: cursor.y }}
          transition={{ type: "spring", stiffness: 110, damping: 18 }}
        >
          <svg viewBox="0 0 16 16" className="size-4">
            <path d="M1 1l5.5 13 2-5.5L14 6.5z" fill="#155dfc" stroke="#fff" strokeWidth="1.2" />
          </svg>
          <span className="ml-3 block w-max rounded-md bg-[#155dfc] px-1.5 py-0.5 text-[11px] font-medium text-white">
            9design
          </span>
        </motion.div>
      )}

      <Toolbar />
    </div>
  );
}

/** A block of a page that appears once the build reaches it. */
function Part({ step, at, children }: { step: number; at: number; children: ReactNode }) {
  return (
    <AnimatePresence>
      {step >= at && (
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function TabBar() {
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-around border-t border-(--app-line) bg-(--app-bg) px-3 pt-1.5 pb-3">
      {[0, 1, 2, 3].map((k) => (
        <span key={k} className={`size-2 rounded-sm ${k === 0 ? "bg-[#155dfc]" : "bg-(--app-dim)"}`} />
      ))}
    </div>
  );
}

function HomePage({ step }: { step: number }) {
  return (
    <>
      <Part step={step} at={0}>
        <p className="text-[6px] font-semibold tracking-wide text-[#155dfc] uppercase">Stillwater</p>
        <p className="mt-1 text-[12px] leading-tight font-bold tracking-tight">Breathe. Move. Rest.</p>
      </Part>
      <Part step={step} at={3}>
        <div className="mt-2 h-14 rounded-lg bg-(--app-soft)" />
      </Part>
      <Part step={step} at={6}>
        <div className="mt-2 rounded-lg border border-(--app-line) p-1.5">
          <p className="text-[5px] text-(--app-muted)">Next class · today</p>
          <p className="text-[7px] font-semibold">Yin & Restore · 12:30</p>
          <span className="mt-1 block rounded-full bg-[#155dfc] py-0.5 text-center text-[5px] text-white">Book</span>
        </div>
      </Part>
      <Part step={step} at={9}>
        <div className="mt-2 grid grid-cols-2 gap-1">
          {["Vinyasa", "Power"].map((c) => (
            <span key={c} className="rounded-md border border-(--app-line) p-1 text-[5.5px]">
              {c}
            </span>
          ))}
        </div>
        <TabBar />
      </Part>
    </>
  );
}

function SchedulePage({ step }: { step: number }) {
  const rows = [
    ["7:00", "Vinyasa Flow", "Mai"],
    ["12:30", "Yin & Restore", "Leo"],
    ["18:00", "Power Yoga", "Ana"],
    ["19:30", "Breathwork", "Kim"],
  ];
  return (
    <>
      <Part step={step} at={0}>
        <p className="text-[12px] font-bold tracking-tight">Schedule</p>
        <div className="mt-1.5 flex gap-0.5">
          {["M", "T", "W", "T", "F"].map((d, k) => (
            <span
              key={k}
              className={`flex-1 rounded-full py-0.5 text-center text-[5px] ${k === 1 ? "bg-(--app-ink) text-(--app-bg)" : "border border-(--app-line)"}`}
            >
              {d}
            </span>
          ))}
        </div>
      </Part>
      {rows.map(([time, name, who], k) => (
        <Part key={name} step={step} at={3 + k * 2}>
          <div
            className={`mt-1.5 flex items-center gap-1.5 rounded-md border px-1.5 py-1 ${
              k === 1 ? "border-[#155dfc] bg-(--app-soft)" : "border-(--app-line)"
            }`}
          >
            <span className="text-[7px] font-bold tabular-nums">{time}</span>
            <span className="flex flex-col">
              <span className="text-[6px] font-semibold">{name}</span>
              <span className="text-[5px] text-(--app-muted)">{who}</span>
            </span>
          </div>
        </Part>
      ))}
      <Part step={step} at={10}>
        <TabBar />
      </Part>
    </>
  );
}

function DetailPage({ step }: { step: number }) {
  return (
    <>
      <Part step={step} at={0}>
        <ChevronLeft className="size-2.5 text-(--app-muted)" />
        <div className="mt-1 h-16 rounded-lg bg-(--app-soft)" />
      </Part>
      <Part step={step} at={4}>
        <p className="mt-2 text-[11px] font-bold tracking-tight">Yin & Restore</p>
        <p className="text-[5.5px] text-(--app-muted)">Leo · 45 min · Studio 2</p>
      </Part>
      <Part step={step} at={7}>
        <div className="mt-2 flex flex-col gap-1">
          {[100, 90, 70].map((w) => (
            <span key={w} className="h-[2.5px] rounded-full bg-(--app-line)" style={{ width: `${w}%` }} />
          ))}
        </div>
        <p className="mt-2 text-[5.5px] font-medium text-[#155dfc]">4 spots left</p>
      </Part>
      <Part step={step} at={10}>
        <span className="mt-3 block rounded-full bg-[#155dfc] py-1 text-center text-[6px] font-medium text-white">
          Book this class
        </span>
      </Part>
    </>
  );
}

function BookingPage({ step }: { step: number }) {
  return (
    <>
      <Part step={step} at={0}>
        <ChevronLeft className="size-2.5 text-(--app-muted)" />
        <p className="mt-1 text-[11px] font-bold tracking-tight">Confirm booking</p>
      </Part>
      <Part step={step} at={3}>
        <div className="mt-2 flex flex-col gap-1 rounded-lg border border-(--app-line) p-1.5 text-[5.5px]">
          {[
            ["Class", "Yin & Restore"],
            ["When", "Tue 25 · 12:30"],
            ["Price", "$18"],
          ].map(([k, v]) => (
            <span key={k} className="flex justify-between">
              <span className="text-(--app-muted)">{k}</span>
              <span className="font-medium">{v}</span>
            </span>
          ))}
        </div>
      </Part>
      <Part step={step} at={6}>
        <div className="mt-2 flex items-center gap-1 rounded-lg border border-(--app-line) p-1.5 text-[5.5px]">
          <span className="size-2 rounded-full border-2 border-[#155dfc]" /> Pay with card · 4242
        </div>
      </Part>
      <Part step={step} at={9}>
        <span className="mt-3 block rounded-full bg-[#155dfc] py-1 text-center text-[6px] font-medium text-white">
          Confirm · $18
        </span>
        <p className="mt-1.5 flex items-center justify-center gap-0.5 text-[5px] text-(--app-muted)">
          <Check className="size-1.5" strokeWidth={4} /> Free cancellation up to 2 hours before
        </p>
      </Part>
    </>
  );
}

function Toolbar() {
  const tools = [MousePointer2, Frame, Square, PenTool, Type, MessageCircle, Hand];
  return (
    <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-(--fig-line) bg-(--fig-panel) p-1.5">
      {tools.map((Icon, i) => (
        <span
          key={i}
          className={`flex size-8 items-center justify-center rounded-lg ${i === 0 ? "bg-[#0d99ff] text-white" : "text-(--fig-text-2)"}`}
        >
          <Icon className="size-4" />
        </span>
      ))}
      <span className="mx-1 h-5 w-px bg-(--fig-line)" />
      <span className="flex size-8 items-center justify-center rounded-lg text-(--fig-text-2)">
        <Code className="size-4" />
      </span>
    </div>
  );
}

/* ---------- the 9design plugin window ---------- */

function Plugin({ now }: { now: number }) {
  const sent = now >= SENT;
  const typed = PROMPT.slice(0, Math.min(PROMPT.length, Math.floor(now * 1.6)));
  const done = now >= DONE;
  const current = building(now);
  const status =
    now < PLAN
      ? "Researching"
      : now < PAGE_AT[0]!
        ? "Planning"
        : current >= 0
          ? `Page ${current + 1}/4 · ${PAGES[current]}`
          : "Verifying";

  return (
    <div
      className="absolute flex flex-col overflow-hidden rounded-xl border border-(--fig-line) bg-(--fig-panel)"
      // Ends above the canvas toolbar (16px from the bottom, 46px tall) with a 12px gap, so it never covers it.
      style={{ left: SIDE + 16, top: BAR + 16, width: 340, height: H - BAR - 90 }}
    >
      <div className="flex h-9 items-center gap-2 border-b border-(--fig-line) px-3">
        <span className="flex size-5 items-center justify-center rounded bg-(--fig-text) text-(--fig-panel)">
          <Code className="size-3" strokeWidth={2.5} />
        </span>
        <span className="font-semibold">9design</span>
        <X className="ml-auto size-3.5 text-(--fig-text-3)" />
      </div>
      <div className="flex h-9 items-center gap-2 border-b border-(--fig-line) px-3">
        <MessagesSquare className="size-3.5 text-(--fig-text-2)" />
        <span className="truncate font-medium">{sent ? PROMPT : "New chat"}</span>
        <span className="ml-auto flex gap-2.5 text-(--fig-text-2)">
          <BrainCircuit className="size-3.5" />
          <Paintbrush className="size-3.5" />
          <Plug className="size-3.5" />
          <Box className="size-3.5" />
        </span>
      </div>

      <div className="flex flex-1 flex-col justify-end gap-2.5 overflow-hidden px-3 py-3">
        {!sent && (
          <div className="mb-auto flex flex-col items-center gap-2 pt-28 text-center">
            <PluginMark />
            <p className="text-[15px] font-semibold">What will you design today?</p>
            <p className="max-w-[230px] text-[12px] text-(--fig-text-3)">
              Describe a screen, a flow or a whole app, and get a polished, fully editable design in minutes.
            </p>
          </div>
        )}
        {sent && (
          <p className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-(--fig-hover) px-3 py-2 text-[12px]">
            {PROMPT}
          </p>
        )}
        {now >= RESEARCH && (
          <Steps
            items={[
              { Icon: Eye, label: "Reading the design context" },
              { Icon: Plug, label: "Using the app-flow skill" },
            ]}
          />
        )}
        {now >= PLAN && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg border border-(--fig-line) p-2.5"
          >
            <p className="flex items-center gap-1.5 font-medium">
              <Workflow className="size-3.5 text-(--fig-text-2)" />
              Stillwater · 4 pages
              <span className="ml-auto rounded bg-(--fig-good-soft) px-1.5 py-0.5 text-[11px] text-(--fig-good)">
                {done ? "Linked" : "Approved"}
              </span>
            </p>
            <p className="mt-1 text-[11px] text-(--fig-text-3)">Book a class · iPhone 16</p>
            <div className="mt-2 flex flex-col gap-1">
              {PAGES.map((name, i) => {
                const state =
                  now >= VERIFY || (now >= PAGE_AT[i]! && current !== i)
                    ? "done"
                    : current === i
                      ? "building"
                      : "pending";
                return (
                  <p key={name} className="flex items-center gap-2">
                    <span className="flex size-4 items-center justify-center rounded-full border border-(--fig-line)">
                      {state === "done" ? (
                        <Check className="size-2.5 text-[#0d99ff]" strokeWidth={3} />
                      ) : state === "building" ? (
                        <Loader2 className="size-2.5 animate-spin text-[#0d99ff]" />
                      ) : null}
                    </span>
                    <span className={state === "pending" ? "text-(--fig-text-4)" : ""}>
                      {i + 1}. {name}
                    </span>
                  </p>
                );
              })}
            </div>
          </motion.div>
        )}
        {now >= VERIFY && (
          <Steps
            items={[
              { Icon: ScanSearch, label: "Checking tap targets, contrast and safe areas" },
              { Icon: Workflow, label: "Linking the prototype" },
            ]}
          />
        )}
        {done && (
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-[12px] leading-relaxed"
          >
            Built 4 pages for Stillwater in one design language: Home, Schedule, Class detail and Booking, linked as a
            prototype. Press Present to try booking a class.
          </motion.p>
        )}
        {sent && !done && (
          <p className="flex items-center gap-2 text-(--fig-text-3)">
            <Loader2 className="size-3 animate-spin" />
            {status}…
          </p>
        )}
      </div>

      <div className="border-t border-(--fig-line) bg-(--fig-composer)">
        <p className="flex items-center gap-1.5 px-3 pt-2 text-[12px] text-(--fig-text-3)">
          <span className="font-medium text-(--fig-text)">Page 1</span>· select a layer to edit it
        </p>
        <p className="min-h-8 px-3 pt-1.5 text-[12px]">
          {!sent && typed ? (
            <>
              {typed}
              <span className="ml-px inline-block h-3 w-px animate-caret bg-(--fig-text) align-middle" />
            </>
          ) : (
            <span className="text-(--fig-text-3)">What are we designing today? Type / for commands</span>
          )}
        </p>
        <div className="flex items-center gap-2.5 px-2.5 pb-2 text-[11px] text-(--fig-text-3)">
          <Plus className="size-3.5" />
          <span className="ml-auto">Claude Code</span>
          <Toggle label="Plan" />
          <Toggle label="Review" />
          <span
            className={`flex size-6 items-center justify-center rounded-full ${
              !sent && typed ? "bg-(--fig-text) text-(--fig-panel)" : "bg-(--fig-line) text-(--fig-text-4)"
            }`}
          >
            <ArrowUp className="size-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
}

function Steps({ items }: { items: { Icon: typeof Eye; label: string }[] }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-1.5">
      {items.map(({ Icon, label }) => (
        <p key={label} className="flex items-center gap-2 text-(--fig-text-3)">
          <Icon className="size-3" />
          {label}
        </p>
      ))}
    </motion.div>
  );
}

function Toggle({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="relative h-3 w-5 rounded-full bg-[#0d99ff]">
        <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-white" />
      </span>
      {label}
    </span>
  );
}

/** The 9design mark as the plugin shows it (the brand blue, flat). */
function PluginMark() {
  return (
    <svg viewBox="0 0 128 128" className="size-10" aria-hidden="true">
      <rect width="128" height="128" rx="30" fill="#155dfc" />
      <circle cx="61" cy="64" r="20" fill="none" stroke="#fff" strokeWidth="12" />
      <path d="M87 26V84C87 96 79 104 67 104" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
    </svg>
  );
}
