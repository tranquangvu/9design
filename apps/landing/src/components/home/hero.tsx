"use client";

import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { GITHUB_URL } from "@/lib/site";
import { ButtonLink } from "../button";
import { Logo } from "../logo";
import { BuildDemo } from "./build-demo";

const HEADLINE = ["Describe", "it.", "Get", "a", "real", "Figma", "design."];
const EASE = [0.2, 0.7, 0.2, 1] as const;

/**
 * The first screen on the canvas: the mark, the promise word by word, the way in, and below it a
 * Figma window where 9design builds a whole app on its own. The window is wider than the content
 * column and hidden on phones, where it would be too small to read.
 */
export function Hero() {
  return (
    <section>
      <div className="px-4 pt-6 pb-10 sm:px-6 sm:pt-28 sm:pb-12">
        <div className="mx-auto w-full max-w-6xl text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: EASE }}
            className="mb-6 flex justify-center"
          >
            <Logo className="size-14" />
          </motion.div>
          <h1 className="mx-auto max-w-4xl text-[44px] leading-[1.02] font-semibold tracking-[-0.04em] text-balance sm:text-6xl xl:text-7xl">
            {HEADLINE.map((word, i) => (
              <motion.span
                key={i}
                className={`inline-block ${i >= 4 ? "text-brand" : ""}`}
                initial={{ opacity: 0, y: 24, filter: "blur(6px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.7, delay: 0.1 + i * 0.07, ease: EASE }}
              >
                {word}
                {i < HEADLINE.length - 1 && " "}
              </motion.span>
            ))}
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.6, ease: EASE }}
            className="mx-auto mt-5 max-w-2xl text-lg text-balance text-muted"
          >
            9design plans a screen, a flow or a whole app, builds it as editable layers on your design system, and
            reviews it before you do.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.75, ease: EASE }}
            className="mt-7 flex flex-col justify-center gap-3 sm:flex-row"
          >
            <ButtonLink href="/setup">
              Get 9design <ArrowRight />
            </ButtonLink>
            <ButtonLink href={GITHUB_URL} variant="outline">
              View on GitHub
            </ButtonLink>
          </motion.div>
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 32 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, delay: 0.9, ease: EASE }}
        className="mx-auto hidden max-w-[1264px] px-6 md:block"
      >
        <BuildDemo />
      </motion.div>
    </section>
  );
}
