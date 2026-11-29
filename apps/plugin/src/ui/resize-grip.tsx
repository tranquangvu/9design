import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { postToMain } from "./plugin-bridge";

/** The window size a double-click goes back to (the plugin's default). */
const DEFAULT_SIZE = { width: 420, height: 680 };

/** Drag the bottom-right corner to resize the plugin window; double-click resets it. */
export function ResizeGrip() {
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const frame = useRef(0);

  const sizeAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = start.current!;
    return { width: s.w + e.screenX - s.x, height: s.h + e.screenY - s.y };
  };

  return (
    <div
      aria-label="Resize the window"
      title="Drag to resize · double-click to reset"
      className="fixed right-0 bottom-0 z-50 size-4 cursor-nwse-resize touch-none text-muted-foreground/60 hover:text-muted-foreground"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.screenX, y: e.screenY, w: window.innerWidth, h: window.innerHeight };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const size = sizeAt(e);
        // One resize per frame: pointer moves come much faster than Figma can resize the window.
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => postToMain({ type: "resize", ...size }));
      }}
      onPointerUp={(e) => {
        if (!start.current) return;
        // The pending frame would resize again after the saved size, with the same values; drop it.
        cancelAnimationFrame(frame.current);
        postToMain({ type: "resize", ...sizeAt(e), save: true });
        start.current = null;
      }}
      onDoubleClick={() => postToMain({ type: "resize", ...DEFAULT_SIZE, save: true })}
    >
      <svg
        viewBox="0 0 16 16"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      >
        <path d="M13 6 6 13M13 10l-3 3" />
      </svg>
    </div>
  );
}
