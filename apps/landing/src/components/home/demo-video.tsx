"use client";

import { AnimatePresence, motion } from "motion/react";
import { Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { BUTTON_BASE, BUTTON_VARIANTS } from "../button";

/** The demo recording: 9design in Figma designing a dating app, with captions and music. */
const VIDEO = "/demo.mp4";
const POSTER = "/demo-poster.jpg";

/**
 * "Watch demo" beside the main action. The video loads only when the reader opens it, so the
 * page stays light; Escape, the close button or a click outside closes it.
 */
export function DemoVideo() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`${BUTTON_BASE} ${BUTTON_VARIANTS.outline} cursor-pointer`}
      >
        <Play className="fill-current" /> Watch demo
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="9design demo"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm sm:p-10"
          >
            <motion.div
              initial={{ scale: 0.96, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 12 }}
              transition={{ duration: 0.25, ease: [0.2, 0.7, 0.2, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-5xl"
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close demo"
                className="absolute -top-11 right-0 flex size-9 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors hover:text-white"
              >
                <X className="size-5" />
              </button>
              <video
                src={VIDEO}
                poster={POSTER}
                controls
                autoPlay
                playsInline
                className="aspect-video w-full rounded-xl bg-black shadow-2xl ring-1 ring-white/10"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
