"use client";

import { useInView, useReducedMotion } from "motion/react";
import { Check, Mail } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Frame } from "../frame";
import { Reveal } from "../reveal";

/** Themes the image cycles through: one primary color and one radius restyle every component. */
const THEMES = [
  { name: "Blue", primary: "#155dfc", soft: "#eff6ff", radius: 8 },
  { name: "Emerald", primary: "#0f9d6b", soft: "#e4f6ee", radius: 999 },
  { name: "Orange", primary: "#e8590c", soft: "#fdeee4", radius: 4 },
  { name: "Slate", primary: "#334155", soft: "#eef1f5", radius: 12 },
];

const POINTS = [
  "Color variables with light and dark modes, named like Tailwind: primary, spacing/4, rounded/md",
  "Text styles, effect styles and 20 component sets with variants and interactive states",
  "Start from a style preset or your brand's website; every screen binds to the same tokens",
];

const DOTS: CSSProperties = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Ccircle cx='1' cy='1' r='1' fill='%23d3d6dc'/%3E%3C/svg%3E\")",
};

/** Design system: the words on the left, the themed components on the right. */
export function SystemDemo() {
  return (
    <Frame id="system" label="Design system" meta="Theme · Light">
      <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.25fr] lg:items-stretch lg:gap-16">
        <Reveal className="min-w-0 lg:self-center">
          <p className="text-sm font-medium text-brand">Design system</p>
          <h2 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            Built on a system, not one-off screens
          </h2>
          <p className="mt-4 text-lg text-muted">
            9design sets up a complete design system in your file before the first screen, then designs with it. Change
            one token and every component, and every page built from them, follows.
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
        <Reveal delay={0.1} className="min-w-0 lg:h-full">
          <SystemCanvas />
        </Reveal>
      </div>
    </Frame>
  );
}

/**
 * One screen built from the system's components (badge, input, checkbox, buttons) and the Theme
 * panel next to it. The theme changes every few seconds while on screen, or on click, and the
 * screen restyles at once: color, radius and the variable chips pinned to it.
 */
function SystemCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-80px" });
  const still = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (still || !inView || paused) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % THEMES.length), 2600);
    return () => clearInterval(id);
  }, [inView, still, paused]);

  const theme = THEMES[index]!;
  const vars = {
    "--p": theme.primary,
    "--ps": theme.soft,
    "--r": `${theme.radius}px`,
    "--rc": `${Math.min(theme.radius, 16)}px`,
  } as CSSProperties;
  const radiusLabel = theme.radius > 99 ? "full" : `${theme.radius}`;

  return (
    <div
      ref={ref}
      className="flex w-full items-center overflow-hidden rounded-2xl bg-canvas lg:h-full"
      style={{ ...DOTS, ...vars }}
    >
      {/* The drawing keeps its 5:4 shape and sits centered when the column is taller. */}
      <div className="relative flex w-full flex-col gap-4 p-4 sm:block sm:aspect-[5/4] sm:p-0">
        {/* The screen built from the components. */}
        <div
          className="bg-paper p-5 ring-1 ring-line transition-[border-radius] duration-500 sm:absolute sm:top-[10%] sm:left-[6%] sm:w-[56%]"
          style={{ borderRadius: "var(--rc)" }}
        >
          <span
            className="inline-block bg-[var(--ps)] px-2 py-0.5 text-[11px] font-medium text-[var(--p)] transition-colors duration-500"
            style={{ borderRadius: "var(--r)" }}
          >
            New workspace
          </span>
          <p className="mt-3 text-[16px] leading-tight font-semibold tracking-tight">Create your account</p>
          <p className="mt-1 text-[12px] text-muted">Start free. No card needed.</p>

          <div className="relative mt-4">
            <p className="mb-1 text-[11px] font-medium">Email</p>
            <div
              className="flex items-center gap-2 border border-line px-2.5 py-2 text-[12px] text-faint transition-[border-radius] duration-500"
              style={{ borderRadius: "var(--r)" }}
            >
              <Mail className="size-3.5" /> you@studio.com
            </div>
            <Chip className="-right-3 -bottom-3" label="rounded/md" value={radiusLabel} />
          </div>

          <p className="mt-4 flex items-center gap-2 text-[12px]">
            <span
              className="flex size-4 items-center justify-center bg-[var(--p)] text-white transition-colors duration-500"
              style={{ borderRadius: `${Math.min(theme.radius, 4)}px` }}
            >
              <Check className="size-3" strokeWidth={3.5} />
            </span>
            Send me product updates
          </p>

          <div className="relative mt-4 flex flex-col gap-2">
            <span
              className="bg-[var(--p)] py-2 text-center text-[12px] font-medium text-white transition-[background-color,border-radius] duration-500"
              style={{ borderRadius: "var(--r)" }}
            >
              Continue
            </span>
            <span
              className="border border-line py-2 text-center text-[12px] font-medium transition-[border-radius] duration-500"
              style={{ borderRadius: "var(--r)" }}
            >
              Sign in with Google
            </span>
            <Chip className="-top-3 -right-3" label="primary" swatch />
          </div>
        </div>

        {/* The Theme panel, like the plugin's design system panel. */}
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line sm:absolute sm:top-[24%] sm:right-[6%] sm:w-[30%]">
          <p className="px-1 text-[11px] font-medium text-muted">Theme</p>
          <div className="mt-2 flex flex-col gap-0.5">
            {THEMES.map((t, i) => (
              <button
                key={t.name}
                type="button"
                onClick={() => {
                  setIndex(i);
                  setPaused(true);
                }}
                aria-pressed={i === index}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
                  i === index ? "bg-soft font-medium text-ink" : "text-muted hover:text-ink"
                }`}
              >
                <span className="size-3 rounded-full" style={{ background: t.primary }} />
                {t.name}
                {i === index && <Check className="ml-auto size-3.5 text-ink" strokeWidth={2.5} />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A variable chip pinned to a component, the way Figma shows a bound variable. */
function Chip({
  label,
  value,
  swatch = false,
  className,
}: {
  label: string;
  value?: string;
  swatch?: boolean;
  className: string;
}): ReactNode {
  return (
    <span
      className={`absolute z-10 flex items-center gap-1.5 rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink ring-1 ring-line ${className}`}
    >
      {swatch && <span className="size-2.5 rounded-sm bg-[var(--p)] transition-colors duration-500" />}
      {label}
      {value && <span className="text-faint">{value}</span>}
    </span>
  );
}
