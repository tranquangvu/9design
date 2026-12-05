import { Hash } from "lucide-react";
import type { ReactNode } from "react";

const HANDLES = ["-top-1 -left-1", "-top-1 -right-1", "-bottom-1 -left-1", "-bottom-1 -right-1"];

/**
 * A section drawn as a Figma frame on the canvas: its name and size above it, a white surface,
 * and on hover the blue selection outline with corner handles, the way Figma selects a frame.
 */
export function Frame({
  id,
  label,
  meta = "1440 × Hug",
  bare = false,
  className = "",
  children,
}: {
  id?: string;
  label: string;
  meta?: string;
  /** No inner padding: the content fills the frame edge to edge. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="group/frame mx-auto w-full max-w-6xl scroll-mt-10 px-4 sm:px-6">
      <p className="mb-2 flex items-center gap-1.5 text-xs text-muted transition-colors group-hover/frame:text-brand">
        <Hash className="size-3" strokeWidth={2.25} />
        <span className="font-medium">{label}</span>
        <span className="text-faint">{meta}</span>
      </p>
      <div
        className={`relative border transition-colors group-hover/frame:border-brand border-line bg-paper ${bare ? "" : "px-5 py-10 sm:px-12 sm:py-20"} ${className}`}
      >
        {HANDLES.map((at) => (
          <span
            key={at}
            aria-hidden="true"
            className={`pointer-events-none absolute ${at} z-10 size-2 border border-brand bg-paper opacity-0 transition-opacity group-hover/frame:opacity-100`}
          />
        ))}
        {children}
      </div>
    </section>
  );
}
