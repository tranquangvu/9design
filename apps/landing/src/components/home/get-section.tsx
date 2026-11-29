import Link from "next/link";
import { ArrowRight, ArrowUpRight, Download, Frame as FrameIcon, KeyRound } from "lucide-react";
import type { ReactNode } from "react";
import { siClaude, siDeepseek, siFigma, siGooglegemini, siQwen, type SimpleIcon } from "simple-icons";
import { OPENAI_MARK } from "@/lib/brand-marks";
import { COMPANION_INSTALL, FIGMA_COMMUNITY_URL, externalProps } from "@/lib/site";
import { ButtonLink } from "../button";
import { CodeBlock } from "../code-block";
import { Frame } from "../frame";
import { Reveal } from "../reveal";
import { SectionHeading } from "../section-heading";

/**
 * Popular models, each with its maker's mark (Simple Icons, CC0; OpenAI's from an older release).
 * The full list is in the docs.
 */
const MARKS: { name: string; icon: Pick<SimpleIcon, "path" | "hex"> }[] = [
  { name: "Claude", icon: siClaude },
  { name: "OpenAI", icon: OPENAI_MARK },
  { name: "Gemini", icon: siGooglegemini },
  { name: "DeepSeek", icon: siDeepseek },
  { name: "Qwen", icon: siQwen },
];

/**
 * How to get 9design: the companion from npm on your computer, the plugin from the Figma
 * Community, then a model. Three equal cards, each ending in its action.
 */
export function GetSection() {
  return (
    <Frame id="get" label="Get 9design" meta="3 steps">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <SectionHeading kicker="Get 9design" title="Up and running in five minutes">
          Install the companion, add the plugin in Figma and connect the model you already use.
        </SectionHeading>
        <Reveal delay={0.1} className="flex shrink-0 gap-3">
          <ButtonLink href="/get-started">
            Setup guide <ArrowRight />
          </ButtonLink>
          <ButtonLink href="/docs" variant="outline">
            Documents
          </ButtonLink>
        </Reveal>
      </div>

      <div className="mt-12 grid gap-4 lg:grid-cols-3">
        <Card
          n={1}
          Icon={Download}
          title="Install the companion"
          text="A small app on your computer. It runs the model you pick and keeps your keys in the system keychain."
          note="Node.js 22+ · macOS, Windows, Linux"
        >
          <CodeBlock compact lines={[COMPANION_INSTALL, "9design"]} />
        </Card>

        <Card
          n={2}
          Icon={FrameIcon}
          title="Add the Figma plugin"
          text="Open 9design from the Figma Community in any design file and paste the pairing token the companion printed."
          note="Figma desktop and Figma in the browser"
          delay={0.08}
        >
          {/* Shaped like step 1's command box, so the three actions read as one set. */}
          <Link
            href={FIGMA_COMMUNITY_URL}
            {...externalProps(FIGMA_COMMUNITY_URL)}
            className="group mt-4 flex items-center gap-3 rounded-xl border border-line bg-soft p-3 transition-colors hover:border-brand"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-paper">
              <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
                <path d={siFigma.path} fill={`#${siFigma.hex}`} />
              </svg>
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-sm font-medium text-ink">Open in Figma</span>
              <span className="block truncate text-[13px] text-faint">Figma Community</span>
            </span>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-line bg-paper text-muted transition-colors group-hover:text-brand">
              <ArrowUpRight className="size-4" />
            </span>
          </Link>
        </Card>

        <Card
          n={3}
          Icon={KeyRound}
          title="Connect a model"
          text="Sign in to Claude Code or Codex, or add an API key for Anthropic, OpenAI, Gemini or any OpenAI-compatible model."
          note="Switch models on any prompt"
          delay={0.16}
        >
          {/* The same soft tile as the actions of steps 1 and 2. */}
          <Link
            href="/docs#models"
            aria-label="Supported models: Claude, OpenAI, Gemini, DeepSeek, Qwen and more"
            className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-line bg-soft p-3 transition-colors hover:border-brand"
          >
            {MARKS.map(({ name, icon: m }) => (
              <span
                key={name}
                title={name}
                className="flex size-10 items-center justify-center rounded-lg border border-line bg-paper"
              >
                <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
                  <path d={m.path} fill={`#${m.hex}`} />
                </svg>
              </span>
            ))}
          </Link>
        </Card>
      </div>
    </Frame>
  );
}

function Card({
  n,
  Icon,
  title,
  text,
  note,
  delay = 0,
  children,
}: {
  n: number;
  Icon: typeof Download;
  title: string;
  text: string;
  note: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <Reveal delay={delay} className="flex min-w-0 flex-col rounded-2xl border border-line p-5 sm:p-7">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <Icon className="size-5" />
        </span>
        <span className="font-mono text-xs text-faint">Step {n}</span>
      </div>
      <h3 className="mt-5 text-lg font-semibold">{title}</h3>
      <p className="mt-2 text-[15px] text-muted">{text}</p>
      <div className="mt-auto pt-2">{children}</div>
      <p className="mt-5 border-t border-line pt-4 text-[13px] text-faint">{note}</p>
    </Reveal>
  );
}
