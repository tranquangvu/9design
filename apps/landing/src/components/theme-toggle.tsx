"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, type ReactNode } from "react";

/** Where the reader's choice is kept; without one the page follows the system setting. */
export const THEME_KEY = "theme";

/**
 * Runs in <head> before the first paint, so a dark reader never sees the light page flash. Plain
 * JavaScript in a string: it runs before React, and a storage error (private mode) must not stop it.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

function toggleTheme() {
  const dark = document.documentElement.classList.toggle("dark");
  try {
    localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
  } catch {
    // Storage blocked: the switch still works for this visit.
  }
}

/**
 * Until the reader picks a theme, the page follows the system setting live, so switching macOS or
 * Windows to dark while the tab is open turns the page dark too. A saved choice stops it.
 */
function useFollowSystem() {
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(THEME_KEY);
      } catch {
        // Storage blocked: nothing saved, so the system decides.
      }
      if (!saved) document.documentElement.classList.toggle("dark", query.matches);
    };

    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
}

/**
 * The light/dark switch. Both icons render and CSS shows the right one, so the server and the
 * first client render agree whatever theme the head script picked.
 */
export function ThemeToggle({ className = "size-8", tooltip = false }: { className?: string; tooltip?: boolean }) {
  useFollowSystem();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch theme"
      className={`group/tip relative flex cursor-pointer items-center justify-center text-muted transition-colors hover:text-ink ${className}`}
    >
      <Moon className="size-[18px] dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-[18px] dark:block" aria-hidden="true" />
      {/* Names the theme a click switches to. */}
      {tooltip && (
        <Tip>
          <span className="dark:hidden">Switch to dark</span>
          <span className="hidden dark:inline">Switch to light</span>
        </Tip>
      )}
    </button>
  );
}

/**
 * A label beside a sidebar icon, shown on hover and on keyboard focus. The parent carries
 * `group/tip relative`. Native `title` tooltips take a second to appear and can't be styled.
 */
export function Tip({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-full z-50 ml-2.5 -translate-y-1/2 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-paper opacity-0 transition-opacity group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100"
    >
      {children}
    </span>
  );
}
