"use client";

import { AnimatePresence, motion } from "motion/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Frame } from "../frame";
import { SectionHeading } from "../section-heading";

const QUESTIONS = [
  {
    q: "Do I need an account?",
    a: "No. There is no 9design account or server. The companion on your computer talks to the model you choose, with your own key or your signed-in Claude Code or Codex.",
  },
  {
    q: "Why isn't 9design on the Figma Community?",
    a: "Figma did not approve it. Its review guidelines generally turn down AI chat plugins that run a model with your own key, and that is how 9design works. So you build the plugin from the open-source repository and import it in Figma desktop, once; it is the same plugin. The setup guide walks through it.",
  },
  {
    q: "Which models can I use?",
    a: "Claude, GPT and Gemini with an API key, anything behind an OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq, Ollama, LM Studio…), or your own Claude Code or Codex plan. You pick the model for each prompt.",
  },
  {
    q: "What do I pay for?",
    a: "You pay your model provider for what you use, or use the Claude Code or Codex plan you already have. With the Claude API each turn shows its cost, and you can set a monthly budget.",
  },
  {
    q: "Are the designs editable?",
    a: "Yes. Everything is native Figma: frames with auto layout, text styles, variables and instances of your components. Every AI turn is one undo step.",
  },
  {
    q: "Does it work with my existing file?",
    a: "Yes. Run /init and it reads your pages, styles, variables and components, then designs with them. Select layers to change them in place.",
  },
  {
    q: "Which computers does the companion run on?",
    a: "Any computer with Node.js 22 or later and Chrome, Edge or Brave: macOS, Windows or Linux. On macOS it can start at login.",
  },
];

/** Common questions, one open at a time. */
export function Faq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <Frame id="faq" label="FAQ">
      <div className="grid  gap-12 lg:grid-cols-[1fr_1.5fr]">
        <SectionHeading kicker="FAQ" title="Questions, answered" />
        <div className="border-b border-line">
          {QUESTIONS.map(({ q, a }, i) => {
            const isOpen = open === i;
            return (
              <div key={q} className="border-t border-line">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center gap-4 py-5 text-left text-[17px] font-medium"
                >
                  {q}
                  <motion.span animate={{ rotate: isOpen ? 45 : 0 }} className="ml-auto shrink-0 text-muted">
                    <Plus className="size-5" />
                  </motion.span>
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="pb-6 text-[15px] leading-relaxed text-muted">{a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </Frame>
  );
}
