/**
 * The 9design mark drawn flat for the site (one brand blue, no gradient): one bowl and one stem
 * that read as a d rising and a 9 falling. Same geometry as assets/brand/logo.svg.
 */
export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 128 128" className={className} aria-hidden="true">
      <rect width="128" height="128" rx="30" className="fill-brand" />
      <circle cx="61" cy="64" r="20" fill="none" stroke="#fff" strokeWidth="12" />
      <path d="M87 26V84C87 96 79 104 67 104" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
    </svg>
  );
}
