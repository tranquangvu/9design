import { useId } from "react";
import { cn } from "./lib/utils";

/**
 * The 9design mark (assets/brand/logo.svg): one bowl and one stem that read as a d rising and a 9
 * falling. It keeps its brand colors in both themes, like an app icon.
 */
export function Logo({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 128 128" className={cn("size-6 shrink-0", className)} role="img" aria-label="9design">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3D8BFF" />
          <stop offset="1" stopColor="#1F4FE0" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill={`url(#${id})`} />
      <circle cx="61" cy="64" r="20" fill="none" stroke="#fff" strokeWidth="12" />
      <path d="M87 26V84C87 96 79 104 67 104" fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round" />
    </svg>
  );
}
