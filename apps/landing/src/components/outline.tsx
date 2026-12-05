"use client";

import { useEffect, useState } from "react";

/**
 * The sticky outline beside an article, which marks the section being read. Scroll position, not
 * an IntersectionObserver ratio: a long section and a short one should both win while their
 * heading is the last one above the reading line.
 */
export function Outline({
  sections,
}: {
  // A section that starts a group carries its name; the following ones belong to it until the next.
  sections: readonly { id: string; label: string; group?: string }[];
}) {
  const [active, setActive] = useState("");

  useEffect(() => {
    const pick = () => {
      const nodes = sections.map((s) => document.getElementById(s.id)).filter((n) => n !== null);
      if (nodes.length === 0) return;

      // The foot of the page: the last section is the one being read even if it never crosses the line.
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      const above = nodes.filter((n) => n.getBoundingClientRect().top <= 120);
      const current = atEnd ? nodes[nodes.length - 1] : (above.at(-1) ?? nodes[0]);

      setActive(current.id);
    };

    pick();
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => {
      window.removeEventListener("scroll", pick);
      window.removeEventListener("resize", pick);
    };
  }, [sections]);

  return (
    <aside className="hidden lg:block">
      <nav aria-label="On this page" className="sticky top-10 flex flex-col gap-0.5 text-sm">
        {sections.map((s, i) => [
          s.group && (
            <p
              key={`group-${s.id}`}
              className={`pb-1.5 font-rail text-[11px] font-medium tracking-[0.2em] text-faint uppercase ${
                i === 0 ? "" : "mt-6"
              }`}
            >
              {s.group}
            </p>
          ),
          <a
            key={s.id}
            href={`#${s.id}`}
            aria-current={s.id === active ? "location" : undefined}
            className={`py-1 transition-colors ${
              s.id === active ? "font-medium text-brand" : "text-muted hover:text-ink"
            }`}
          >
            {s.label}
          </a>,
        ])}
      </nav>
    </aside>
  );
}
