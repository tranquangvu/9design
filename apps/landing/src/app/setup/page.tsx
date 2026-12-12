import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CodeBlock } from "@/components/code-block";
import { Frame } from "@/components/frame";
import {
  DesignSystemShot,
  FigmaMenuShot,
  OnboardingShot,
  PairShot,
  PromptShot,
  RefineShot,
  TerminalShot,
} from "@/components/setup/shots";
import { Code } from "@/components/prose";
import { Outline } from "@/components/outline";
import {
  COMPANION_INSTALL,
  GITHUB_URL,
  PLUGIN_BUILD,
  PLUGIN_MANIFEST,
  PLUGIN_UPDATE,
  PRIVACY_URL,
  externalProps,
} from "@/lib/site";

export const metadata: Metadata = {
  title: "Setup",
  description:
    "Set up 9design step by step: install the companion, build the Figma plugin and import it, connect a model and design.",
};

const STEPS = [
  { id: "requirements", label: "0. Before you start" },
  { id: "install", label: "1. Install the companion" },
  { id: "plugin", label: "2. Build the Figma plugin" },
  { id: "pair", label: "3. Pair with the plugin" },
  { id: "model", label: "4. First-run steps" },
  { id: "system", label: "5. Set up the project" },
  { id: "design", label: "6. Describe a design" },
  { id: "refine", label: "7. Refine and ship" },
  { id: "update", label: "8. Keep it up to date" },
] as const;

/** Setup to first design, one step per section, each with an illustration of what you will see. */
export default function GetStartedPage() {
  return (
    <div className="pt-6 pb-10 sm:pt-10 sm:pb-16">
      <Frame label="Setup" meta="Guide">
        <div className="grid gap-12 lg:grid-cols-[200px_minmax(0,1fr)]">
          <Outline sections={STEPS} />

          <article className="max-w-3xl min-w-0">
            <p className="text-sm font-medium text-brand">Get started</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
              From install to your first design
            </h1>
            <p className="mt-4 max-w-[60ch] text-lg text-muted">
              About ten minutes. You install a small companion app on your computer, build the plugin and import it in
              Figma, connect the model you want to use, and describe what to design.
            </p>

            <Step id="requirements" title="Before you start">
              <ul className="list-disc space-y-2 pl-5 marker:text-faint">
                <li>
                  <b className="text-ink">Node.js 22 or newer</b>. Never used it? Download the LTS installer from{" "}
                  <a
                    href="https://nodejs.org"
                    className="text-brand underline-offset-4 hover:underline"
                    {...externalProps("https://nodejs.org")}
                  >
                    nodejs.org
                  </a>{" "}
                  and run it; nothing else to set up.
                </li>
                <li>
                  <b className="text-ink">Git</b>, to download the plugin&apos;s source. macOS asks to install it the
                  first time you type <Code>git</Code>; on Windows, get it from{" "}
                  <a
                    href="https://git-scm.com"
                    className="text-brand underline-offset-4 hover:underline"
                    {...externalProps("https://git-scm.com")}
                  >
                    git-scm.com
                  </a>
                  .
                </li>
                <li>
                  <b className="text-ink">Figma desktop</b>, to import the plugin. After the first setup the plugin also
                  runs in Figma on the web.
                </li>
                <li>
                  <b className="text-ink">Nothing else to install for layout.</b> 9design lays designs out in the
                  background with Chrome, Edge or Brave if you have one. If not (a Mac with only Safari), the companion
                  downloads a windowless Chrome once, about 100 MB, and keeps it in its own folder.
                </li>
                <li>
                  <b className="text-ink">A model</b>: an API key from Anthropic, OpenAI, Google (Gemini) or any
                  OpenAI-compatible provider, or Claude Code or Codex installed and signed in.
                </li>
              </ul>
            </Step>

            <Step id="install" title="Install the companion">
              <p>
                The companion runs the model you pick, keeps your keys in the system keychain and stores each
                project&apos;s brief, memory and sessions. It only listens on your own computer: nothing is sent to us,
                because there is nothing to send it to. What does leave your computer, and when, is on the{" "}
                <Link href={PRIVACY_URL} className="text-brand underline-offset-4 hover:underline">
                  Privacy
                </Link>{" "}
                page.
              </p>
              <p className="mt-5">
                Open a terminal (on macOS: Spotlight, then <b className="text-ink">Terminal</b>; on Windows:{" "}
                <b className="text-ink">PowerShell</b>), paste these lines and press Return:
              </p>
              <CodeBlock lines={[COMPANION_INSTALL, "9design", "# keep it running; it shows a pairing code here"]} />
              <TerminalShot />
              <p className="mt-5">
                Rather not install anything globally? <Code>npx @9design/companion</Code> runs the latest version
                directly. On macOS, <Code>9design service install</Code> starts the companion at login, so it is always
                ready; then the pairing code shows up in a dialog instead of the terminal.
              </p>
            </Step>

            <Step id="plugin" title="Build the Figma plugin">
              <p>
                9design is not on the Figma Community: Figma did not approve it, so you build the plugin yourself from
                the{" "}
                <a
                  href={GITHUB_URL}
                  className="text-brand underline-offset-4 hover:underline"
                  {...externalProps(GITHUB_URL)}
                >
                  open-source repository
                </a>{" "}
                and add it to Figma as a development plugin. It is the same plugin, and it takes about a minute.
              </p>
              <p className="mt-5">
                Open a second terminal window (the first one keeps the companion running) and paste these lines. They
                download the plugin into a <Code>9design</Code> folder in your home folder and build it.{" "}
                <Code>corepack enable</Code> turns on pnpm, which comes with Node.js; if it asks for permission, run it
                again with <Code>sudo</Code> on macOS, or in a PowerShell opened as administrator on Windows.
              </p>
              <CodeBlock lines={PLUGIN_BUILD} />
              <p className="mt-5">Then import it, once:</p>
              <ol className="mt-3 list-decimal space-y-2 pl-5 marker:text-faint">
                <li>Open any design file in Figma desktop.</li>
                <li>
                  In the Figma menu choose{" "}
                  <b className="text-ink">Plugins → Development → Import plugin from manifest…</b>
                </li>
                <li>
                  Pick <Code>{PLUGIN_MANIFEST}</Code> in the folder you cloned.
                </li>
              </ol>
              <FigmaMenuShot />
              <p className="mt-5">
                9design now sits under <b className="text-ink">Plugins → Development</b>, and in{" "}
                <b className="text-ink">Actions → Plugins</b> when you search for it. Keep the folder where it is: Figma
                loads the plugin from it. Once imported, the plugin also runs in Figma in the browser, signed in to the
                same account. Figma marks development plugins with a <Code>&lt;/&gt;</Code> icon instead of the 9design
                logo; that is expected.
              </p>
            </Step>

            <Step id="pair" title="Pair with the plugin">
              <p>
                The first time the plugin opens, the companion shows a six-digit code in the terminal where{" "}
                <Code>9design</Code> runs (with the login item on macOS, in a dialog). Type it into the plugin: it pairs
                as soon as the sixth digit is in. The plugin remembers the connection on this computer, so you only do
                this once; next time it just connects.
              </p>
              <PairShot />
              <p className="mt-5">
                Only type it when you have just opened the plugin: the code, seen only on your computer, is how 9design
                keeps web pages from using your companion. It works for 2 minutes and 3 tries; then click{" "}
                <b className="text-ink">Get a new code</b>. No terminal to show it in? <Code>9design token</Code> prints
                a token, and <b className="text-ink">Paste a token instead</b> takes it.
              </p>
              <p className="mt-4">
                If the companion is not running, the plugin says{" "}
                <b className="text-ink">Start 9design on your computer</b> and connects by itself once it is.
              </p>
            </Step>

            <Step id="model" title="First-run steps">
              <p>
                Once paired, the plugin walks you through three short steps, once per computer. Only the first is
                required:
              </p>
              <ol className="mt-3 list-decimal space-y-2 pl-5 marker:text-faint">
                <li>
                  <b className="text-ink">Model.</b> Choose what designs, then the default model for new prompts:
                  <ul className="mt-2 list-disc space-y-2 pl-5">
                    <li>
                      <b className="text-ink">Your own plan.</b> Install Claude Code (<Code>claude</Code>, then{" "}
                      <Code>/login</Code>) or Codex (<Code>codex login</Code>). 9design runs your signed-in CLI and
                      never touches its login.
                    </li>
                    <li>
                      <b className="text-ink">An API key.</b> Paste a key for Anthropic, OpenAI or Gemini. It is
                      checked, then stored in your system keychain.
                    </li>
                    <li>
                      <b className="text-ink">Any OpenAI-compatible endpoint.</b> OpenRouter, DeepSeek, Groq, or a local
                      model in Ollama or LM Studio: a base URL, and a key if it needs one.
                    </li>
                  </ul>
                </li>
                <li>
                  <b className="text-ink">Photos.</b> A free Unsplash or Pexels key, so photos match what each design
                  describes. Skip it and designs use placeholder photos.
                </li>
                <li>
                  <b className="text-ink">Comments.</b> A Figma personal access token (scope: file_comments) for{" "}
                  <Code>/comments</Code>. Figma does not let plugins read comments, so this goes through Figma&apos;s
                  API.
                </li>
              </ol>
              <OnboardingShot />
              <p className="mt-5">
                Skipped something? Everything is under <b className="text-ink">Models</b> later. Pick the model for each
                prompt in the picker under the input; switching keeps the conversation, so you can draft with a strong
                model and iterate with a fast one.
              </p>
            </Step>

            <Step id="system" title="Set up the project">
              <p>
                Each Figma file is a project. Click <b className="text-ink">Set up your product</b> in the empty chat
                (or type <Code>/init</Code>) once. In a file that already has designs, 9design reads your pages, styles,
                variables and components and writes a short project brief it follows on every turn. In an empty file it
                asks a few questions first: the product, who it is for, web or mobile, brand materials and the look you
                want. Skip any you like.
              </p>
              <p className="mt-4">
                Every design is bound to a design system. Describe the look in your answers and 9design chooses one for
                the product (style, base and brand color, fonts, icons, radius, light or dark) and tells you why. Or
                choose it yourself with <b className="text-ink">Choose a design system</b>, or the{" "}
                <b className="text-ink">Design system</b> button (the brush in the header). Save & apply writes color
                variables (Light and Dark), text styles, shadows, layout grids and 25 component sets into the file, and
                takes you back to the chat while it finishes. Prefer your brand?{" "}
                <Code>/brand https://your-site.com</Code> builds the system from your website, and a brand guide or logo
                you attach to a prompt is read too.
              </p>
              <DesignSystemShot />
              <p className="mt-5">
                Skip it and 9design chooses one for the product with your first design, so every design is bound to
                tokens from the start. Banners, posters, social posts and other one-off graphics need none: they get a
                palette of their own, and in a project that has a design system they follow it.
              </p>
            </Step>

            <Step id="design" title="Describe a design">
              <p>
                Describe what you want, as you would to a designer. A screen, a feature, or a whole app:{" "}
                <i>&ldquo;A booking app for a yoga studio&rdquo;</i>,{" "}
                <i>&ldquo;A pricing page for a note-taking app with three plans&rdquo;</i>.
              </p>
              <p className="mt-4">
                For anything new, 9design researches first and shows a plan: the direction, the sections or pages, and
                the checks the result must pass. Press <b className="text-ink">Approve & build</b>, or type what to
                change. Small edits skip the plan.
              </p>
              <PromptShot />
              <p className="mt-5">
                The status line shows each phase: Researching, Planning, Building, Verifying. An app is built page by
                page on a Figma page of its own, in one section, and linked as a prototype; press Present to click
                through it.
              </p>
            </Step>

            <Step id="refine" title="Refine and ship">
              <p>
                Every design is reviewed before it is called done: a second reviewer measures the real layers, scores
                them against a rubric, and the issues are fixed. To change something, select it and ask. 9design edits
                only what is selected.
              </p>
              <RefineShot />
              <ul className="mt-5 list-disc space-y-2 pl-5 marker:text-faint">
                <li>
                  <Code>/responsive</Code>, <Code>/states</Code> and <Code>/dark</Code> add the other sizes, states and
                  dark mode.
                </li>
                <li>
                  <Code>/handoff</Code> adds Dev Mode annotations, a React export and a spec page.
                </li>
                <li>
                  Every AI turn is one undo step, and <b className="text-ink">Undo AI changes</b> reverts the last one.
                </li>
              </ul>
            </Step>

            <Step id="update" title="Keep it up to date">
              <p>
                The plugin and the companion talk a protocol that changes between releases, so update them together. In
                a terminal:
              </p>
              <CodeBlock lines={[`cd ${PLUGIN_MANIFEST.split("/")[0]}`, ...PLUGIN_UPDATE]} />
              <p className="mt-5">
                Then restart <Code>9design</Code> and reopen the plugin; Figma picks up the new build by itself. Do this
                when the plugin shows <b className="text-ink">9design … is available</b>, or a{" "}
                <b className="text-ink">Protocol mismatch</b> error.
              </p>
            </Step>

            <Step id="next" title="Next steps">
              <div className="grid gap-3 sm:grid-cols-2">
                <Card href="/docs" title="Read the docs">
                  Every feature, command and setting.
                </Card>
                <Card href="/docs#commands" title="All commands">
                  From /init to /handoff, in one table.
                </Card>
                <Card href="/docs#skills" title="Add skills">
                  Install design guides from GitHub, or write your own.
                </Card>
                <Card href={GITHUB_URL} title="GitHub">
                  Source code, issues and releases.
                </Card>
              </div>
            </Step>
          </article>
        </div>
      </Frame>
    </div>
  );
}

function Step({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      className="mt-14 scroll-mt-24 border-t border-line pt-10 text-[16px] leading-relaxed text-muted [&_li]:max-w-[60ch] [&_p]:max-w-[60ch]"
    >
      <h2 className="mb-4 text-2xl font-semibold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Card({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      {...externalProps(href)}
      className="rounded-xl border border-line p-4 transition-colors hover:border-brand hover:bg-brand-soft/40"
    >
      <p className="font-semibold text-ink">{title} →</p>
      <p className="mt-1 text-[15px]">{children}</p>
    </Link>
  );
}
