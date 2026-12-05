"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { siGithub } from "simple-icons";
import { useEffect, useState } from "react";
import { GITHUB_URL, externalProps } from "@/lib/site";
import { Logo } from "./logo";

interface Page {
  href: string;
  label: string;
  /** Path prefix that marks it active. */
  match: string;
}

const PAGES: Page[] = [
  { href: "/", label: "Home", match: "/" },
  { href: "/get-started", label: "Setup", match: "/get-started" },
  { href: "/docs", label: "Documents", match: "/docs" },
];

/** Not one of the three: it belongs at the foot, next to GitHub, the way a policy link does. */
const PRIVACY: Page = { href: "/privacy", label: "Privacy", match: "/privacy" };

/**
 * The site's only navigation: a slim sidebar down the left edge, full height and fixed, with the
 * logo at the top, the pages as text links set vertically (read bottom to top), and Privacy and
 * GitHub at the foot. A white surface against the canvas with one hairline on its right, the way
 * Figma's left panel sits. On phones it folds into one button that opens the same links as a list.
 */
export function SideRail() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);

  const isActive = (page: Page) => (page.match === "/" ? pathname === "/" : pathname.startsWith(page.match));

  return (
    <>
      <nav
        aria-label="Site"
        className="fixed inset-y-0 left-0 z-40 hidden w-12 flex-col items-center gap-1 border-r border-line bg-paper py-3 md:flex"
      >
        <Link href="/" aria-label="9design home" className="flex size-8 items-center justify-center">
          <Logo className="size-6" />
        </Link>
        {/* The group separator of a toolbar: the logo is not one of the pages. */}
        <span aria-hidden="true" className="my-1 h-px w-5 bg-line" />
        {PAGES.map((page) => (
          <RailLink key={page.href} page={page} active={isActive(page)} />
        ))}

        {/* The foot: the policy, then a separator, then GitHub as a mark, since it leaves the site. */}
        <RailLink page={PRIVACY} active={isActive(PRIVACY)} className="mt-auto" />
        <span aria-hidden="true" className="my-1 h-px w-5 bg-line" />
        <Link
          href={GITHUB_URL}
          {...externalProps(GITHUB_URL)}
          aria-label="9design on GitHub"
          title="GitHub"
          className="flex size-8 items-center justify-center text-muted transition-colors hover:text-ink"
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
            <path d={siGithub.path} fill="currentColor" />
          </svg>
        </Link>
      </nav>

      {/* Phones: a bar across the top, the logo on one end and the menu on the other. */}
      <div className="fixed inset-x-0 top-0 z-40 md:hidden">
        <div className="flex h-14 items-center justify-between border-b border-line bg-paper pr-2 pl-3">
          <Link href="/" aria-label="9design home" className="flex size-9 items-center justify-center">
            <Logo className="size-7" />
          </Link>
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex size-10 items-center justify-center text-ink transition-colors hover:bg-soft"
          >
            <MenuMark open={open} />
          </button>
        </div>
        <AnimatePresence>
          {open && (
            <motion.nav
              aria-label="Site"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="flex flex-col gap-0.5 border-b border-line bg-paper p-1.5"
            >
              {[...PAGES, PRIVACY].map((page) => {
                const active = isActive(page);
                return (
                  <Link
                    key={page.href}
                    href={page.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`px-3 py-2.5 text-[15px] transition-colors ${
                      active ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-soft hover:text-ink"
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
                className="flex items-center gap-2.5 px-3 py-2.5 text-[15px] text-muted transition-colors hover:bg-soft hover:text-ink"
              >
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
                  <path d={siGithub.path} fill="currentColor" />
                </svg>
                GitHub
              </Link>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

/**
 * The menu mark: two rules of unequal length, the shorter one below, which crosses into an X when
 * the menu is open. Three equal bars is what every framework ships with; this is drawn for the site.
 */
function MenuMark({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      aria-hidden="true"
    >
      {open ? (
        <>
          <path d="M6.5 6.5 17.5 17.5" />
          <path d="M17.5 6.5 6.5 17.5" />
        </>
      ) : (
        <>
          <path d="M4 9h16" />
          <path d="M4 15h10" />
        </>
      )}
    </svg>
  );
}

/** One page in the sidebar: its name set vertically, with a bar on the edge when it is the one open. */
function RailLink({ page, active, className = "" }: { page: Page; active: boolean; className?: string }) {
  return (
    <Link
      href={page.href}
      aria-current={active ? "page" : undefined}
      className={`relative px-2 py-2.5 font-rail text-[13px] font-medium tracking-[0.18em] transition-colors ${
        active ? "text-brand" : "text-muted hover:text-ink"
      } ${className}`}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2.5 right-0 w-[2px] bg-brand" />}
      {/* Vertical, read from the bottom up. */}
      <span className="block rotate-180 [writing-mode:vertical-rl]">{page.label}</span>
    </Link>
  );
}
