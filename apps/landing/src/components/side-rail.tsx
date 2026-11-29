"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "./logo";

interface Page {
  href: string;
  label: string;
  /** Path prefix that marks it active. */
  match: string;
}

const PAGES: Page[] = [
  { href: "/", label: "Home", match: "/" },
  { href: "/get-started", label: "Get started", match: "/get-started" },
  { href: "/docs", label: "Documents", match: "/docs" },
];

/**
 * The site's only navigation: a slim rail on the left edge with the logo and the pages as text
 * links set vertically, read top to bottom. On phones it folds into one button that opens the
 * same links as a list.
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
        className="fixed top-1/2 left-5 z-40 hidden -translate-y-1/2 flex-col items-center gap-3 md:flex"
      >
        <Link href="/" aria-label="9design home" className="flex size-8 items-center justify-center">
          <Logo className="size-6" />
        </Link>
        {PAGES.map((page) => {
          const active = isActive(page);
          return (
            <Link
              key={page.href}
              href={page.href}
              aria-current={active ? "page" : undefined}
              className={`relative px-2 py-2.5 text-[13px] font-medium tracking-[0.12em] transition-colors ${
                active ? "text-brand" : "text-muted hover:text-ink"
              }`}
            >
              {active && <span aria-hidden="true" className="absolute inset-y-2.5 right-0 w-[2px] bg-brand" />}
              {/* Vertical, read from the bottom up. */}
              <span className="block rotate-180 [writing-mode:vertical-rl]">{page.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Phones: one button in the corner opens the same links as a list. */}
      <div className="fixed top-3 left-3 z-40 md:hidden">
        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex size-11 items-center justify-center border border-line bg-paper"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
        <AnimatePresence>
          {open && (
            <motion.nav
              aria-label="Site"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="mt-2 flex w-48 flex-col gap-0.5 border border-line bg-paper p-1.5"
            >
              {PAGES.map((page) => {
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
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
