import Link from "next/link";
import { GITHUB_URL, PRIVACY_URL, externalProps } from "@/lib/site";

/** One quiet line at the bottom of every page. */
export function SiteFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pb-10 text-[13px] text-muted sm:px-6">
      <p>© 2026 | 9design · The AI design agent for Figma</p>
      <nav aria-label="Footer" className="flex gap-5">
        <Link href="/" className="transition-colors hover:text-ink">
          Home
        </Link>
        <Link href="/setup" className="transition-colors hover:text-ink">
          Setup
        </Link>
        <Link href="/docs" className="transition-colors hover:text-ink">
          Docs
        </Link>
        <Link href={PRIVACY_URL} className="transition-colors hover:text-ink">
          Privacy
        </Link>
        <Link href={GITHUB_URL} {...externalProps(GITHUB_URL)} className="transition-colors hover:text-ink">
          GitHub
        </Link>
      </nav>
    </footer>
  );
}
