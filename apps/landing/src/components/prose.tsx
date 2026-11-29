import Link from "next/link";
import type { ReactNode } from "react";
import { externalProps } from "@/lib/site";

/** Building blocks shared by the Docs and Get started pages. */

export function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      className="mt-14 scroll-mt-24 border-t border-line pt-10 text-[16px] leading-relaxed text-muted [&_li]:max-w-[60ch] [&_p]:max-w-[60ch]"
    >
      <h2 className="mb-4 text-2xl font-semibold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}

export function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="mt-8 mb-2 font-semibold text-ink">{children}</h3>;
}

export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-[0.88em] text-ink">{children}</code>;
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      {...externalProps(href)}
      className="text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
    >
      {children}
    </Link>
  );
}

export function Bullets({ children }: { children: ReactNode }) {
  return <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-faint">{children}</ul>;
}

/** A two-column table: a name (code or text) and what it does. */
export function Table({
  rows,
  mono = true,
  head,
}: {
  rows: readonly (readonly [ReactNode, ReactNode])[];
  mono?: boolean;
  head?: [string, string];
}) {
  return (
    <div className="mt-5 overflow-hidden rounded-xl border border-line">
      <table className="w-full text-left text-[15px]">
        {head && (
          <thead className="bg-soft text-[13px] text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">{head[0]}</th>
              <th className="px-4 py-2.5 font-medium">{head[1]}</th>
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map(([name, text], i) => (
            <tr key={i} className="border-t border-line first:border-t-0">
              <td
                className={`w-[36%] px-4 py-3 align-top break-words text-ink ${mono ? "font-mono text-sm" : "font-medium"}`}
              >
                {name}
              </td>
              <td className="px-4 py-3 text-muted">{text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A note in a soft box, for tips and things not shipped yet. */
export function Note({ children }: { children: ReactNode }) {
  return <div className="mt-5 rounded-xl border border-line bg-soft px-4 py-3 text-[15px] text-muted">{children}</div>;
}

/** The sticky "On this page" outline beside an article. */
export function Outline({ sections }: { sections: readonly { id: string; label: string }[] }) {
  return (
    <aside className="hidden lg:block">
      <nav aria-label="On this page" className="sticky top-10 flex flex-col gap-0.5 text-sm">
        <p className="mb-2 font-medium">On this page</p>
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="py-1 text-muted transition-colors hover:text-ink">
            {s.label}
          </a>
        ))}
      </nav>
    </aside>
  );
}
