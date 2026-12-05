"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { GITHUB_URL, externalProps } from "@/lib/site";
import { Logo } from "./logo";
import { ThemeToggle, Tip } from "./theme-toggle";

interface Page {
  href: string;
  label: string;
  /** Path prefix that marks it active. */
  match: string;
}

const PAGES: Page[] = [
  { href: "/", label: "Home", match: "/" },
  { href: "/setup", label: "Setup", match: "/setup" },
  { href: "/docs", label: "Documents", match: "/docs" },
];

/** Listed after the three pages, both in the sidebar and in the phone menu. */
const PRIVACY: Page = { href: "/privacy", label: "Privacy", match: "/privacy" };

/**
 * The site's only navigation: a slim sidebar down the left edge, full height and fixed, with the
 * logo at the top, the pages as text links set vertically (read bottom to top), and GitHub and
 * the theme switch at the foot, with nothing ruled off. A white surface against the canvas with one hairline
 * on its right, the way
 * Figma's left panel sits. On phones it folds into one button that opens the same links as a list.
 */
export function SideRail() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  /*
   * The bar gets out of the way while reading down the page and comes back the moment the reader
   * turns around. The 8px threshold keeps a finger's wobble from flipping it, and the top of the
   * page always shows it, so a short page can never leave it hidden.
   */
  useEffect(() => {
    let last = window.scrollY;

    const onScroll = () => {
      const y = Math.max(window.scrollY, 0);
      const delta = y - last;
      if (Math.abs(delta) < 8) return;

      setHidden(delta > 0 && y > 96);
      last = y;
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const isActive = (page: Page) => (page.match === "/" ? pathname === "/" : pathname.startsWith(page.match));

  return (
    <>
      <nav
        aria-label="Site"
        className="fixed inset-y-0 left-0 z-40 hidden w-12 flex-col items-center gap-1 border-r border-line bg-paper py-3 md:flex"
      >
        {/* The mark with the name under it, set vertically like the page links. */}
        <Link href="/" aria-label="9design home" className="mb-2 flex flex-col items-center gap-2">
          <span className="flex size-8 items-center justify-center">
            <Logo className="size-6" />
          </span>
          <span className="rotate-180 font-brand text-[14px] font-semibold text-ink [writing-mode:vertical-rl]">
            9design
          </span>
        </Link>
        {PAGES.map((page) => (
          <RailLink key={page.href} page={page} active={isActive(page)} />
        ))}

        <RailLink page={PRIVACY} active={isActive(PRIVACY)} />

        {/* The foot: GitHub as a mark, since it leaves the site, then the theme switch last. */}
        <Link
          href={GITHUB_URL}
          {...externalProps(GITHUB_URL)}
          aria-label="9design on GitHub"
          className="group/tip relative mt-auto flex size-8 items-center justify-center text-muted transition-colors hover:text-ink"
        >
          <GithubMark />
          <Tip>GitHub</Tip>
        </Link>
        <ThemeToggle tooltip />
      </nav>

      {/*
       * Phones: a bar floating clear of the edges, the logo on one end and the menu on the other.
       * Its side inset is the Frame's own px-4, so the bar lines up with every section under it.
       * No bottom padding: the strip would sit over the page and swallow taps.
       */}
      <div className="fixed inset-x-0 top-0 z-40 px-4 pt-3 md:hidden">
        {/*
         * The logo and the menu mark are different sizes inside their hit areas, so equal padding
         * would leave them unequal distances from the edges. These values put both 16px in, while
         * the hit areas still reach close to the edges. The name is centred on the bar rather than
         * laid out in the row, where the two unequal sides would push it off centre.
         */}
        {/*
         * Open, the bar sits on the full-screen panel in the same white, so its outline would only
         * cut the sheet in two. The border turns transparent rather than going away, which would
         * shift everything inside it by a pixel.
         */}
        <motion.div
          initial={false}
          /* Far enough to clear its own top inset and border, so nothing peeks over the edge. */
          animate={{ y: hidden && !open ? -72 : 0 }}
          transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
          className={`relative z-10 flex h-14 items-center justify-between border bg-paper pr-1.5 pl-2.5 transition-colors ${
            open ? "border-transparent" : "border-line"
          }`}
        >
          <Link href="/" aria-label="9design home" className="flex size-10 items-center justify-center">
            <Logo className="size-7" />
          </Link>
          <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 font-brand text-[16px] font-semibold">
            9design
          </span>
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex size-10 items-center justify-center text-ink transition-colors hover:bg-soft"
          >
            <MenuMark open={open} />
          </button>
        </motion.div>
        <AnimatePresence>
          {open && (
            <motion.nav
              aria-label="Site"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              /* Behind the bar, so the same button that opened it closes it. */
              className="fixed inset-0 z-0 flex flex-col items-center justify-center gap-2 bg-paper px-6 pt-14 text-center"
            >
              {[...PAGES, PRIVACY].map((page) => {
                const active = isActive(page);
                return (
                  <Link
                    key={page.href}
                    href={page.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`py-2 text-3xl font-medium tracking-tight transition-colors ${
                      active ? "text-brand" : "text-ink"
                    }`}
                  >
                    {page.label}
                  </Link>
                );
              })}
              <Link
                href={GITHUB_URL}
                {...externalProps(GITHUB_URL)}
                onClick={() => setOpen(false)}
                className="py-2 text-3xl font-medium tracking-tight text-ink"
              >
                GitHub
              </Link>
              {/* The theme switch only lives in the open menu on phones, at the foot of the sheet. */}
              <div className="absolute inset-x-0 bottom-10 flex justify-center">
                <ThemeToggle className="size-11" />
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

/**
 * The menu mark: three rules hung off the right edge, the top one running the full width and the
 * two under it short, so it reads as a stack of lines rather than a plain hamburger. Opening pulls
 * the short rules out to full width and folds the outer two into an X, with the middle fading.
 *
 * `style` carries the closed shape and `initial={false}` holds it: without them the server renders
 * the bars stacked at the top with no geometry, and the mark snaps into place when the page loads.
 */
function MenuMark({ open }: { open: boolean }) {
  const bar = "absolute right-0 h-[1.5px] origin-center rounded-full bg-current";
  const ease = { duration: 0.22, ease: [0.4, 0, 0.2, 1] } as const;

  return (
    <span className="relative block h-3.5 w-5" aria-hidden="true">
      <motion.span
        className={bar}
        style={{ top: 0, width: "100%" }}
        initial={false}
        animate={open ? { top: 6, rotate: 45 } : { top: 0, rotate: 0 }}
        transition={ease}
      />
      <motion.span
        className={bar}
        style={{ top: 6, width: "70%" }}
        initial={false}
        animate={{ opacity: open ? 0 : 1, width: open ? "100%" : "70%" }}
        transition={ease}
      />
      <motion.span
        className={bar}
        style={{ top: 12, width: "70%" }}
        initial={false}
        animate={open ? { top: 6, rotate: -45, width: "100%" } : { top: 12, rotate: 0, width: "70%" }}
        transition={ease}
      />
    </span>
  );
}

/** One page in the sidebar: its name set vertically, in the brand colour when it is the one open. */
function RailLink({ page, active, className = "" }: { page: Page; active: boolean; className?: string }) {
  return (
    <Link
      href={page.href}
      aria-current={active ? "page" : undefined}
      className={`px-2 py-2.5 font-rail text-[13px] font-medium tracking-[0.2em] transition-colors ${
        active ? "text-brand" : "text-muted hover:text-ink"
      } ${className}`}
    >
      {/* Vertical, read from the bottom up. */}
      <span className="block rotate-180 [writing-mode:vertical-rl]">{page.label}</span>
    </Link>
  );
}

/**
 * GitHub as a line icon, so it matches the theme switch beside it. Lucide 1.x dropped its brand
 * icons, so this is the GitHub glyph from earlier Lucide releases (ISC), drawn with Lucide's stroke.
 */
function GithubMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </svg>
  );
}
