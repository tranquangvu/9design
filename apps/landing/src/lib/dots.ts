import type { CSSProperties } from "react";

/**
 * The canvas dot grid, at the 16px pitch the demo canvases use (the page's own body grid is 24px,
 * so a canvas reads as a closer zoom). Shared so the demos cannot drift apart.
 */
export const DOTS: CSSProperties = {
  // The tile lives in globals.css, which swaps it for a darker dot in dark mode.
  backgroundImage: "var(--dots-16)",
};
