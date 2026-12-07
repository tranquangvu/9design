import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock } from "@/components/code-block";
import { Frame } from "@/components/frame";
import { Bullets, Code, DocSection, Ext, Note, SubHeading, Table } from "@/components/prose";
import { Outline } from "@/components/outline";
import { DOCS_URL, GITHUB_URL, PRIVACY_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Documents",
  description:
    "Everything 9design does: models, design systems, full flows and apps, responsive and mobile, states, motion, review, references, handoff, skills and the CLI.",
};

const SECTIONS = [
  { id: "overview", label: "Overview", group: "Basics" },
  { id: "models", label: "Models" },
  { id: "design-system", label: "Design system" },
  { id: "designing", label: "Editing", group: "Designing" },
  { id: "workflow", label: "Workflow" },
  { id: "apps", label: "Flows and apps" },
  { id: "platforms", label: "Web and mobile" },
  { id: "states", label: "States and motion" },
  { id: "review", label: "Review" },
  { id: "references", label: "References", group: "Content" },
  { id: "media", label: "Photos and icons" },
  { id: "content", label: "Copy and a11y" },
  { id: "handoff", label: "Handoff", group: "Teams" },
  { id: "projects", label: "Projects" },
  { id: "skills", label: "Skills" },
  { id: "team", label: "Sharing" },
  { id: "figjam", label: "FigJam and Slides" },
  { id: "cost", label: "Cost and undo", group: "Reference" },
  { id: "commands", label: "Commands" },
  { id: "cli", label: "CLI" },
  { id: "privacy", label: "Privacy" },
  { id: "troubleshooting", label: "Troubleshooting" },
] as const;

const PROVIDERS = [
  ["Claude Code", "Installed and signed in (claude, then /login). Runs on your Claude plan."],
  ["Codex", "Installed and signed in (codex login). Runs on your ChatGPT plan."],
  ["Anthropic API", "An API key. Opus, Fable, Sonnet, Haiku, or any model id."],
  ["OpenAI API", "An API key. Models are listed from your account."],
  ["Gemini API", "An API key from Google AI Studio. Models are listed from your account."],
  ["OpenAI-compatible", "A base URL and, if needed, a key: OpenRouter, DeepSeek, Groq, Ollama, LM Studio and others."],
] as const;

const TOKENS = [
  [
    "Colors (31)",
    "Variables with Light and Dark modes, named like shadcn/ui: primary, secondary, muted-foreground, chart-1…",
  ],
  ["Spacing (34)", "spacing/4 = p-4 · gap-4 · 16px"],
  ["Radius (7)", "rounded/md, scaled from the radius you chose"],
  [
    "Type (52 styles)",
    "text-sm/font-medium, text-4xl/font-bold tracking-tight…, bound to size, weight and family variables",
  ],
  ["Shadows (7)", "shadow/sm … shadow/2xl as effect styles"],
  [
    "Components (25 sets)",
    "Button, Input, Select, Checkbox, Switch, Tab, Badge, Alert, Avatar, Dialog, Toast… with variants and hover and pressed states",
  ],
  ["Layout grids (4)", "grid/desktop, grid/tablet, grid/mobile, grid/baseline"],
] as const;

const COMMANDS = [
  ["/init", "Write the project brief: from the file, or by asking about the product in an empty one"],
  ["/review", "Review and polish the selection, or the last design"],
  ["/compare <url> [match]", "Compare the selection with the live product; add match to update it"],
  ["/second-opinion [model]", "Another model, from another vendor, critiques the selection"],
  ["/responsive [mobile tablet desktop]", "Versions of the selection for other screens"],
  ["/responsive sync", "Carry hand edits of one breakpoint to the others"],
  ["/states", "Empty, loading, error, success, long-content and permission states of the selected screen"],
  ["/dark", "Copy the selection into dark mode and check contrast"],
  ["/explore <what>", "Three genuinely different design directions side by side"],
  ["/audit", "Bind stray values to tokens and find design-system drift"],
  ["/a11y", "Accessibility pass: measured checks, fixes and Dev Mode notes for developers"],
  ["/brand <url>", "Set up the design system from a website's brand"],
  ["/handoff", "Dev Mode annotations, React/HTML export and a spec page"],
  ["/translate <language>", "Translated copies of the selected frames, with the layout checked"],
  ["/organize", "Tidy pages (Cover, Flows, Screens, Archive), clear names and a cover"],
  ["/snapshot [title]", "Save a named version in the file history"],
  ["/kit [push | pull]", "Share the design system, brief, memory and project skills through the file"],
  ["/comments [file link]", "Work through the file's open comments and reply"],
  ["/usability-test [task]", "Simulated users walk the prototype and report where they get stuck"],
  ["/selftest", "Check every canvas tool in this Figma, on a scratch page removed afterwards"],
  ["/remember <text>", "Save a decision to project memory"],
  ["/example [name]", "Keep the selected design as the example later designs follow"],
  ["/compact", "Continue in a fresh, smaller session with the conversation carried over"],
  ["/clear", "Start a new, empty session (the old one stays in History)"],
  ["/help", "List every command"],
  ["/<skill> …", "Use a skill on purpose, e.g. /discovery, /wireframe, /presentation"],
] as const;

const SKILLS = [
  ["visual-design", "Hierarchy, spacing, color and type rules every design follows"],
  ["landing-page", "Marketing pages: hero, proof, pricing, calls to action"],
  ["dashboard", "Data-dense screens, tables and charts"],
  ["forms", "Fields, validation, errors and long forms"],
  ["mobile-app", "iOS and Android conventions, safe areas, tab bars"],
  ["responsive-web", "Breakpoints and how layouts reflow"],
  ["illustration", "Illustrations any model draws as editable vectors"],
  ["motion", "Transitions, Smart Animate and Motion timelines"],
  ["ux-writing", "Clear labels, errors and empty states"],
  ["accessibility", "Contrast, focus, tap targets and semantics"],
  ["design-review", "The rubric the reviewer scores against"],
  ["design-references", "How references are studied and credited"],
  ["discovery", "Brief, personas, sitemap and flow diagrams"],
  ["wireframe", "Low-fidelity sketches before the real design"],
  ["presentation", "A slide deck built from the live screens"],
] as const;

const CLI = [
  ["9design", "Start the companion; it shows a pairing code for the plugin"],
  ["9design token", "Print the pairing token (to paste instead)"],
  ["9design service install", "macOS: start at login (uninstall to remove)"],
  ["9design models", "Providers, sign-in status and models"],
  ["9design model <provider> <id>", "Set the default model, e.g. model claude-code opus"],
  ["9design claude-code", "Print the command that adds 9design to a Claude Code terminal"],
  ["9design plugin [dir]", "Write 9design's design skills as a Claude Code plugin"],
  ["9design browser", "Show the browser used for layout; browser install downloads one"],
  ["9design convert page.html", "Print what an HTML file would draw in Figma"],
  ["9design doctor", "Check your setup"],
  ["9design --version", "Print the version"],
] as const;

/** Every feature of 9design, one section each, with an outline. */
export default function DocsPage() {
  return (
    <div className="pt-6 pb-10 sm:pt-10 sm:pb-16">
      <Frame label="Documents" meta="Reference">
        <div className="grid gap-12 lg:grid-cols-[200px_minmax(0,1fr)]">
          <Outline sections={SECTIONS} />

          <article className="max-w-3xl min-w-0">
            <p className="text-sm font-medium text-brand">Documents</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">9design documentation</h1>
            <p className="mt-4 max-w-[60ch] text-lg text-muted">
              Everything 9design can do, and how to use it. New here? Start with{" "}
              <Link href="/setup" className="text-brand underline-offset-4 hover:underline">
                Get started
              </Link>
              .
            </p>

            <DocSection id="overview" title="Overview">
              <p>
                9design is an AI design agent for Figma. You describe a screen, a flow or a whole app; it plans it,
                builds it as real, editable Figma layers on your design system, and reviews it before you see it.
              </p>
              <SubHeading>Two parts</SubHeading>
              <Bullets>
                <li>
                  <b className="text-ink">The Figma plugin</b>: the chat, the model picker and the renderer that draws
                  layers on the canvas.
                </li>
                <li>
                  <b className="text-ink">The companion</b>: a small app on your computer that runs the model you pick,
                  keeps keys in the system keychain and stores each project&apos;s brief, memory, skills and sessions.
                </li>
              </Bullets>
              <p className="mt-4">
                Models design in HTML and Tailwind, which they know best. The companion lays the page out in a headless
                browser and converts it to auto layout frames, text with rich styles, icons, images and instances of
                your components, bound to your tokens. There is no 9design server.
              </p>
            </DocSection>

            <DocSection id="models" title="Models">
              <p>
                Connect one or more in <b className="text-ink">Models</b>, then pick the model for each prompt under the
                input. The choice is remembered as the default; <b className="text-ink">Other model</b> takes any model
                id.
              </p>
              <Table rows={PROVIDERS} mono={false} head={["Provider", "What it needs"]} />
              <SubHeading>Switching models</SubHeading>
              <p>
                Switching keeps the conversation. Each model keeps its own thread, and when you come back to one it gets
                a short recap of what it missed. The canvas is the shared source of truth. A good pattern: draft with a
                strong model, iterate with a fast one, ask another for a second opinion.
              </p>
              <SubHeading>Keys and your own plan</SubHeading>
              <Bullets>
                <li>
                  Keys are verified before they are saved and stored in the OS keychain (macOS Keychain, Windows
                  Credential Manager, Linux Secret Service). Environment variables win: <Code>ANTHROPIC_API_KEY</Code>,{" "}
                  <Code>OPENAI_API_KEY</Code>, <Code>GEMINI_API_KEY</Code>.
                </li>
                <li>
                  Claude Code and Codex run as your own, unmodified CLI, with no shell, file or web tools: only
                  9design&apos;s tools, for one turn at a time. 9design never reads their credentials.
                </li>
                <li>OpenAI-compatible endpoints must use https, except on localhost.</li>
                <li>Gemini is supported through an API key only, not the Gemini CLI.</li>
              </Bullets>
              <SubHeading>From a Claude Code terminal</SubHeading>
              <p>
                You can also drive 9design from Claude Code. <Code>9design claude-code</Code> prints the command that
                adds it as an MCP server; then ask, for example, &ldquo;Use 9design to design an onboarding flow in my
                open Figma file.&rdquo;
              </p>
            </DocSection>

            <DocSection id="design-system" title="Design system">
              <p>
                Every design binds to tokens, so a project gets a design system before its first design. There is no
                default: 9design chooses every part of it for the product. In a new file, describe the product and
                attach your brand guide (PDF or images), brief (Word or PDF) or tokens, or click{" "}
                <b className="text-ink">Set up your product</b> (<Code>/init</Code>) and answer a few questions: 9design
                sets the design system and the project brief up from them, then designs. Or choose it yourself with the{" "}
                <b className="text-ink">Design system</b> button, the way shadcn/ui&apos;s project builder works, with a
                live preview:
              </p>
              <Bullets>
                <li>Style: Vega, Nova, Maia, Lyra, Mira, Luma, Sera or Rhea.</li>
                <li>Base color, and an accent theme or your own brand color. Any single token can be fine-tuned.</li>
                <li>Body and heading fonts from 91 Google Fonts, with a filter for Vietnamese support.</li>
                <li>Radius, icon library (Lucide, Tabler, Hugeicons, Phosphor, Remix) and light or dark.</li>
                <li>iOS and Android (Material 3) for native app components in your colors.</li>
              </Bullets>
              <p className="mt-4">
                <b className="text-ink">Save & apply</b> writes everything into the file, named like Tailwind classes so
                developers can read the code straight off a layer in Dev Mode, and draws a style guide on a Design
                System page. The panel closes and the chat tells you when it is done; a prompt sent meanwhile waits for
                it. Applying again updates in place and keeps every binding. The panel warns when a color pair fails
                WCAG AA.
              </p>
              <p className="mt-4">
                <b className="text-ink">Graphics need none.</b> Banners and ads, posters, social posts and stories,
                thumbnails, app store images, illustrations, logos, invitations, cards and other one-off pieces get a
                palette chosen for the piece, with fonts from the same curated list. In a project that has a design
                system, they follow it like every design.
              </p>
              <p className="mt-4">
                <b className="text-ink">Already have one?</b> When the file has its own variables, styles and
                components, 9design designs with those and adds nothing of its own (a team library in use also counts,
                though its components cannot be placed yet). It never overwrites a style or collection it did not make.
                A file with screens but no design system gets one learned from those screens (fonts, colors, surfaces,
                radius, density), and new designs follow their type scale, spacing and shadows.
              </p>
              <Table rows={TOKENS} mono={false} head={["In the file", "Names"]} />
              <p className="mt-4">
                <Code>/brand https://your-site.com</Code> builds the system from your website&apos;s brand.{" "}
                <Code>/audit</Code> binds stray values to tokens and finds drift.
              </p>
            </DocSection>

            <DocSection id="designing" title="Designing and editing">
              <Table
                mono={false}
                head={["You do", "What happens"]}
                rows={[
                  ["Ask with nothing selected", "A new design, placed to the right of existing content"],
                  [
                    "Ask with layers selected",
                    "Only those layers change: small edits in place, bigger ones rebuild the selection in place",
                  ],
                  ["“Give me 3 options for…”", "Three variants side by side; /explore for three distinct directions"],
                  ["Paste a screenshot", "A starting point to rebuild as editable layers on your system"],
                  ["Paste a link (“like https://…”)", "A reference the agent studies, never copies"],
                ]}
              />
              <p className="mt-4">
                After each change the agent screenshots the result and fixes what it sees. Quick suggestions appear
                under the input. Stop and Continue work at any point.
              </p>
            </DocSection>

            <DocSection id="workflow" title="Research, plan, build, verify">
              <p>Every new design goes through four phases, shown in the status line.</p>
              <ol className="mt-6 border-l border-line">
                {[
                  [
                    "Research",
                    "Reads your selection, tokens, styles, components, the brief and memory. Works out who it is for, the real content each part needs, the states, and for an app the complete set of pages.",
                  ],
                  [
                    "Plan",
                    "Shows the goal, direction, sections (or pages grouped by journey) and the checks the result must pass. Approve & build, or type what to change. Small edits skip it; the Plan switch turns approvals off.",
                  ],
                  [
                    "Build",
                    "Draws real auto layout layers with your tokens and components. Apps are built screen by screen in one design language.",
                  ],
                  [
                    "Verify",
                    "Checks spacing, contrast and every planned check, then hands the result to the design review.",
                  ],
                ].map(([name, text], i) => (
                  <li key={name} className="relative pb-7 pl-8 last:pb-0">
                    <span className="absolute top-0 -left-3 flex size-6 items-center justify-center rounded-full border border-line bg-paper font-mono text-xs text-brand">
                      {i + 1}
                    </span>
                    <h3 className="font-semibold text-ink">{name}</h3>
                    <p className="mt-1">{text}</p>
                  </li>
                ))}
              </ol>
            </DocSection>

            <DocSection id="apps" title="Full flows and apps">
              <p>
                Ask for an app, a feature or a flow, and the agent plans the user journey first: every screen, what it
                holds and where it leads. It then builds each page on a Figma page of its own, in one section and one
                design language, and links them as a clickable prototype. Press Present to click through. Progress shows
                in the plugin.
              </p>
            </DocSection>

            <DocSection id="platforms" title="Web and mobile">
              <Bullets>
                <li>
                  <b className="text-ink">Responsive web.</b> Websites are drawn at every breakpoint from one design:
                  desktop, tablet and phone side by side. <Code>/responsive</Code> rebuilds selected screens for other
                  sizes (not scaled copies); <Code>/responsive sync</Code> carries your hand edits to the other widths.
                </li>
                <li>
                  <b className="text-ink">Mobile apps.</b> Screens come on real devices (iPhone, Android, iPad) with
                  status bars, safe areas, fixed tab bars and scrolling content. Present navigates like the platform:
                  iOS push, Android slide, sheets and dialogs.
                </li>
                <li>
                  <b className="text-ink">Native components.</b> Turn on iOS or Android in the design system for native
                  components in your colors.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="states" title="States, dark mode, motion">
              <Bullets>
                <li>
                  <Code>/states</Code> adds the states a screen really has: empty, loading, error, success, long content
                  and permissions.
                </li>
                <li>
                  <Code>/dark</Code> copies the selection into dark mode and checks contrast.
                </li>
                <li>
                  Ask for animation, transitions, hover states or a prototype: the agent wires Smart Animate, overlays,
                  after-delay sequences and interactive components, or animates layers on a Figma Motion timeline.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="review" title="Design review">
              <p>
                After each design, a reviewer with fresh eyes, who never saw it being built, screenshots it section by
                section, measures the real Figma layout and scores it against a design rubric. It looks for cut-off
                text, weak contrast, uneven cards, misaligned buttons, unbalanced columns, broken images, small tap
                targets and template tells. The issues are fixed and checked again, up to two rounds.
              </p>
              <p className="mt-4">
                The review card shows the score and each issue. <Code>/review</Code> reviews any selection; the Review
                switch turns automatic reviews off.
              </p>
            </DocSection>

            <DocSection id="references" title="References">
              <p>
                The first version is always the agent&apos;s own idea. When the review finds a structure weak, or you
                ask for references, it studies galleries of well-made blocks and pages and rebuilds each weak part as
                the better of its idea, the reference or a mix, and tells you which references it used. It only looks:
                it never signs in or copies content.
              </p>
              <Bullets>
                <li>
                  Add your own galleries under <b className="text-ink">Project → Reference sites</b> and mark each Web
                  or Mobile. A mobile app with no mobile site follows the platform&apos;s conventions.
                </li>
                <li>Paste a link in the chat to use one page as a reference.</li>
                <li>
                  A catalog of the reference sites is kept on your computer and refreshed weekly, politely (listing
                  pages only, robots.txt honored). Switch it off in the same panel.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="media" title="Photos, icons, charts">
              <Bullets>
                <li>
                  <b className="text-ink">Photos.</b> The agent describes each photo it needs; with your Unsplash or
                  Pexels key (Models → Photos) the companion finds a match, crops it to the frame at 2× and credits the
                  photographer in the layer name. Without a key, placeholders are used.
                </li>
                <li>
                  <b className="text-ink">Illustrations</b> drawn by the prompt&apos;s own model, as images or editable
                  vectors. Ask for no stock photos, for one prompt or the whole project, and every picture is drawn
                  instead.
                </li>
                <li>
                  <b className="text-ink">Icons</b> from the icon library of your design system.
                </li>
                <li>
                  <b className="text-ink">Charts</b> drawn in your chart colors.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="content" title="Content and accessibility">
              <Bullets>
                <li>Real copy, not lorem ipsum, guided by the ux-writing skill.</li>
                <li>
                  <Code>/translate &lt;language&gt;</Code> makes translated copies and checks that the layout still
                  holds.
                </li>
                <li>The accessibility skill and the review check contrast, focus, tap targets and semantics.</li>
              </Bullets>
            </DocSection>

            <DocSection id="handoff" title="Handoff and organizing">
              <Bullets>
                <li>
                  <Code>/handoff</Code>: Dev Mode annotations, a React/HTML export with your theme, a spec page and a
                  version checkpoint.
                </li>
                <li>
                  <Code>/organize</Code> tidies pages and names and adds a cover; <Code>/snapshot</Code> saves a named
                  version.
                </li>
                <li>
                  <Code>/presentation</Code> builds a deck from the live screens.
                </li>
                <li>
                  Repeated frames become components; <Code>/audit</Code> keeps the file on its tokens.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="projects" title="Projects and memory">
              <p>Like Claude Code, each Figma file is a project with its own:</p>
              <Bullets>
                <li>
                  <b className="text-ink">Brief</b> (<Code>PROJECT.md</Code>), written by <Code>/init</Code> and
                  editable in the Project panel.
                </li>
                <li>
                  <b className="text-ink">Memory</b>: decisions it keeps for the project.{" "}
                  <Code>/remember Our buttons use sentence case</Code> saves one directly. Edits you make by hand become
                  the project&apos;s preferences.
                </li>
                <li>
                  <b className="text-ink">Your instructions</b>: preferences for every project, in the Project panel.
                </li>
                <li>
                  <b className="text-ink">Sessions</b>: resume any past chat. <Code>/compact</Code> continues in a
                  smaller session; long chats are compacted automatically near the model&apos;s limit.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="skills" title="Skills">
              <p>
                Skills are design guides in the Claude Code <Code>SKILL.md</Code> format. The agent loads a matching one
                by itself, or type <Code>/&lt;skill&gt; …</Code> to use one on purpose. Built in:
              </p>
              <Table rows={SKILLS} />
              <p className="mt-4">
                Install more in the <b className="text-ink">Skills</b> panel from a GitHub repository, a folder or a{" "}
                <Code>SKILL.md</Code> link, write your own in <Code>~/.9design/skills</Code>, and switch any on or off
                per project. Skills are text only: 9design never runs scripts from them.
              </p>
            </DocSection>

            <DocSection id="team" title="Working with a team">
              <Bullets>
                <li>
                  The design system, brief, memory and project skills travel with the Figma file: <Code>/kit push</Code>{" "}
                  shares them, <Code>/kit pull</Code> picks them up. Keys and personal instructions are never shared.
                </li>
                <li>
                  <Code>/comments</Code> works through the file&apos;s open comments and replies.
                </li>
                <li>
                  <Code>/usability-test</Code> lets simulated users walk your prototype and report where they get stuck.
                </li>
              </Bullets>
            </DocSection>

            <DocSection id="figjam" title="FigJam and Slides">
              <p>
                In FigJam, 9design makes sticky-note boards and native flow diagrams (<Code>/discovery</Code> adds a
                brief, personas and a sitemap). In Figma Slides it builds slides.
              </p>
            </DocSection>

            <DocSection id="cost" title="Undo, cost and budget">
              <Bullets>
                <li>
                  Every AI turn is one undo step, with an <b className="text-ink">Undo AI changes</b> button.
                </li>
                <li>Each turn shows its cost on the Claude API, against an optional monthly budget.</li>
                <li>A cheaper model can handle reviews and routine jobs.</li>
              </Bullets>
            </DocSection>

            <DocSection id="commands" title="Commands">
              <p>Type them in the plugin; most act on the current selection.</p>
              <Table rows={COMMANDS} />
            </DocSection>

            <DocSection id="cli" title="CLI and configuration">
              <Table rows={CLI} />
              <p className="mt-5">
                Settings live in <Code>~/.9design/config.json</Code>: the pairing token, default model, effort (
                <Code>low</Code> to <Code>max</Code>, trading quality for cost and speed), port (7777) and when to
                compact. Plain Markdown files hold your instructions, memory and skills, editable by hand.
              </p>
              <CodeBlock lines={["9design model claude-code opus", "9design service install"]} />
            </DocSection>

            <DocSection id="privacy" title="Privacy and data">
              <Bullets>
                <li>
                  The companion listens only on <Code>127.0.0.1</Code> and requires the pairing token, which a plugin
                  gets only with the code shown in the companion&apos;s terminal.
                </li>
                <li>
                  Your data stays in <Code>~/.9design</Code> as plain files; keys stay in the keychain.
                </li>
                <li>
                  Prompts, canvas data and screenshots go only to the model provider you picked. Icon names go to
                  Iconify; fonts come from Google Fonts.
                </li>
                <li>Designs are laid out in a locked-down browser: no scripts run in it.</li>
                <li>9design runs no server and collects no telemetry.</li>
              </Bullets>
              <Note>
                The full policy — what leaves your computer, and only when you use it — is on the{" "}
                <Ext href={PRIVACY_URL}>Privacy</Ext> page.
              </Note>
            </DocSection>

            <DocSection id="troubleshooting" title="Troubleshooting">
              <Table
                mono={false}
                rows={[
                  [
                    "The plugin can't connect",
                    "Make sure the companion is running, then type the code it shows; 9design token prints the token to paste instead",
                  ],
                  [
                    "Pairing was refused",
                    "A wrong code three times, an expired code or two requests at once pause pairing for 10 seconds; then click Get a new code",
                  ],
                  ["The prompt is disabled", "Connect a model in Models: a key, or Claude Code or Codex signed in"],
                  [
                    "Designs fail to render",
                    "9design browser shows the browser in use; without one the companion downloads it on start (or 9design browser install)",
                  ],
                  [
                    "Something looks off in Figma",
                    "/selftest checks every canvas tool; 9design doctor checks the setup",
                  ],
                ]}
              />
              <Note>
                Still stuck? Open an issue on <Ext href={`${GITHUB_URL}/issues`}>GitHub</Ext>. The technical docs
                (architecture, protocol, data layout) are in the <Ext href={DOCS_URL}>repository</Ext>.
              </Note>
            </DocSection>
          </article>
        </div>
      </Frame>
    </div>
  );
}
