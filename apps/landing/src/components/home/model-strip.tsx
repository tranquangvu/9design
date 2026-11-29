import { Terminal, Zap, type LucideIcon } from "lucide-react";
import {
  siClaude,
  siDeepseek,
  siGooglegemini,
  siLmstudio,
  siMistralai,
  siOllama,
  siOpenrouter,
  type SimpleIcon,
} from "simple-icons";
import { OPENAI_MARK } from "@/lib/brand-marks";
import { Frame } from "../frame";

/**
 * The models it runs on, each with its mark. Brand marks come from Simple Icons (CC0) in their own
 * colors (OpenAI's from an older release, see brand-marks.ts). Groq's is not in that set, so it gets a
 * neutral icon, never a drawn copy.
 */
type Brand = Pick<SimpleIcon, "path" | "hex">;

const MODELS: { name: string; mark: Brand | LucideIcon }[] = [
  { name: "Claude", mark: siClaude },
  { name: "GPT", mark: OPENAI_MARK },
  { name: "Codex", mark: Terminal },
  { name: "Gemini", mark: siGooglegemini },
  { name: "OpenRouter", mark: siOpenrouter },
  { name: "DeepSeek", mark: siDeepseek },
  { name: "Mistral", mark: siMistralai },
  { name: "Groq", mark: Zap },
  { name: "Ollama", mark: siOllama },
  { name: "LM Studio", mark: siLmstudio },
];

function Mark({ mark }: { mark: Brand | LucideIcon }) {
  if ("path" in mark) {
    return (
      <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden="true">
        <path d={mark.path} fill={`#${mark.hex}`} />
      </svg>
    );
  }
  const Icon = mark;
  return <Icon className="size-[18px] text-muted" strokeWidth={1.75} />;
}

/** The model list, scrolling slowly; it is doubled so the loop has no seam. */
export function ModelStrip() {
  return (
    <Frame label="Models" meta="Works with" bare className="overflow-hidden py-10">
      <p className="px-4 text-center text-sm text-muted">
        Pick the model for every prompt. Your API key, or your own Claude Code or Codex plan.
      </p>
      <div className="relative mt-8 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]">
        <ul className="flex w-max animate-marquee gap-2.5 pr-2.5 hover:[animation-play-state:paused]">
          {[...MODELS, ...MODELS].map(({ name, mark }, i) => (
            <li
              key={i}
              aria-hidden={i >= MODELS.length}
              className="flex items-center gap-2.5 rounded-full border border-line bg-paper py-1.5 pr-4 pl-1.5 whitespace-nowrap transition-colors hover:border-brand"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-soft">
                <Mark mark={mark} />
              </span>
              <span className="text-sm font-medium text-ink">{name}</span>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
