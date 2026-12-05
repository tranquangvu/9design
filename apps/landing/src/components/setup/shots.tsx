import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleCheck,
  KeyRound,
  Link2,
  Plug,
  Sparkles,
  SquareMousePointer,
  Terminal,
} from "lucide-react";
import type { ReactNode } from "react";
import { siClaude, siGooglegemini, siOpenrouter } from "simple-icons";
import { Logo } from "../logo";

/**
 * Flat illustrations for the Get started steps: the terminal, Figma's menu and the plugin's panels,
 * drawn in the site's tokens. They show what each step looks like, not real screenshots.
 */

/**
 * The plate an illustration sits on: a soft panel with one hairline, so the white window inside it
 * reads as the subject. role="img" with the label keeps the fake interface text out of the
 * accessibility tree — it is a picture of a screen, not content to read.
 */
function Stage({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="mt-6 flex justify-center rounded-2xl border border-line bg-soft px-3 py-6 sm:px-8 sm:py-10"
    >
      {children}
    </div>
  );
}

/** The plugin window: title bar with the logo, then the panel. */
function Plugin({ title, children, width = "max-w-[340px]" }: { title: string; children: ReactNode; width?: string }) {
  return (
    <div
      className={`w-full ${width} overflow-hidden rounded-xl border border-line bg-paper text-[12px] leading-normal text-ink`}
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Logo className="size-4" />
        <span className="font-medium">{title}</span>
        <span className="ml-auto flex gap-1">
          <span className="size-2 rounded-full bg-line" />
          <span className="size-2 rounded-full bg-line" />
        </span>
      </div>
      {children}
    </div>
  );
}

function Mark({ path, hex }: { path: string; hex: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path d={path} fill={`#${hex}`} />
    </svg>
  );
}

export function TerminalShot() {
  return (
    <Stage label="A terminal installing the companion, which shows a pairing code">
      <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-line bg-paper font-mono text-[12px] leading-6 text-ink">
        <div className="flex items-center gap-1.5 border-b border-line px-3 py-2">
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
          <span className="size-2.5 rounded-full bg-line" />
          <span className="mx-auto flex items-center gap-1.5 font-sans text-[11px] text-muted">
            <Terminal className="size-3" /> Terminal
          </span>
        </div>
        <div className="px-4 py-3">
          <p>
            <span className="text-faint">$ </span>npm i -g @9design/companion
          </p>
          <p className="text-faint">added 1 package in 4s</p>
          <p>
            <span className="text-faint">$ </span>9design
          </p>
          <p className="flex items-center gap-2 text-brand">
            <span className="size-1.5 rounded-full bg-brand" /> 9design companion ready on 127.0.0.1:7777
          </p>
          <div className="mt-2 rounded-md border border-brand px-3 py-2">
            <p className="text-faint">╭─ Pair with Figma</p>
            <p className="text-muted">Type this code into the 9design plugin in Figma:</p>
            <p className="my-1 font-semibold tracking-[0.3em] text-brand">482 917</p>
            <p className="text-faint">Expires in 2 minutes.</p>
          </div>
          <p className="mt-2 text-brand">✓ Paired with the Figma plugin.</p>
        </div>
      </div>
    </Stage>
  );
}

export function FigmaMenuShot() {
  return (
    <Stage label="The 9design page on the Figma Community, with Open in and Save">
      <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-line bg-paper text-[12px] leading-normal text-ink">
        <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-muted">
          <span className="font-medium text-ink">Community</span>
          <ChevronRight className="size-3" /> Plugins
          <ChevronRight className="size-3" /> 9design
        </div>
        <div className="flex items-start gap-3 p-4">
          <Logo className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">9design</p>
            <p className="text-muted">AI design agent: screens, full flows and apps on your design system.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-md bg-brand px-3 py-1.5 font-medium text-white">Open in…</span>
              <span className="rounded-md border border-line px-3 py-1.5">Save</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 border-t border-line p-3">
          {/* One word each, so all three stay on one line in the narrow phone columns. */}
          {["Screens", "Flows", "Systems"].map((t) => (
            <span key={t} className="truncate rounded-md bg-soft px-2 py-3 text-center text-muted">
              {t}
            </span>
          ))}
        </div>
      </div>
    </Stage>
  );
}

export function PairShot() {
  return (
    <Stage label="The plugin asking for the pairing code, then connected">
      <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-stretch sm:justify-center">
        <Plugin title="9design">
          <div className="flex flex-col items-center px-6 py-7 text-center">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Plug className="size-4" />
            </span>
            <p className="mt-3 text-[14px] font-semibold">Enter the pairing code</p>
            <p className="mt-1 text-muted">The 6-digit code in the terminal where 9design runs.</p>
            <div className="mt-4 w-full rounded-lg border border-brand px-3 py-2 text-center font-mono tracking-[0.4em]">
              482917
            </div>
            <span className="mt-3 w-full rounded-lg bg-brand py-2 font-medium text-white">Pair</span>
          </div>
        </Plugin>
        <Plugin title="9design">
          <div className="flex h-full flex-col items-center justify-center px-6 py-7 text-center">
            <CircleCheck className="size-8 text-brand" />
            <p className="mt-3 text-[14px] font-semibold">Connected</p>
            <p className="mt-1 text-muted">Companion on this computer · v0.6</p>
          </div>
        </Plugin>
      </div>
    </Stage>
  );
}

export function ModelsShot() {
  const rows: { name: string; icon: ReactNode; status: string; ready: boolean }[] = [
    { name: "Claude Code", icon: <Mark {...siClaude} />, status: "Signed in · Max plan", ready: true },
    { name: "Anthropic API", icon: <Mark {...siClaude} />, status: "Key saved", ready: true },
    { name: "OpenAI API", icon: <KeyRound className="size-4 text-muted" />, status: "Add key", ready: false },
    { name: "Gemini API", icon: <Mark {...siGooglegemini} />, status: "Add key", ready: false },
    { name: "OpenAI-compatible", icon: <Mark {...siOpenrouter} />, status: "Add endpoint", ready: false },
  ];
  return (
    <Stage label="The Models panel with Claude Code signed in and an Anthropic key saved">
      <Plugin title="Models" width="max-w-[400px]">
        <ul>
          {rows.map((r) => (
            <li key={r.name} className="flex items-center gap-3 border-b border-line px-3 py-2.5">
              <span className="flex size-7 items-center justify-center rounded-lg border border-line">{r.icon}</span>
              <span className="font-medium">{r.name}</span>
              <span
                className={`ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
                  r.ready ? "bg-brand-soft text-brand" : "border border-line text-muted"
                }`}
              >
                {r.ready && <Check className="size-3" strokeWidth={3} />}
                {r.status}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2 px-3 py-2.5 text-muted">
          <span>Model for the next prompt</span>
          <span className="ml-auto flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-ink">
            <Mark {...siClaude} /> Claude Code · opus
          </span>
        </div>
      </Plugin>
    </Stage>
  );
}

export function DesignSystemShot() {
  const styles = ["Vega", "Nova", "Maia", "Lyra", "Mira", "Luma"];
  const bases = ["#737373", "#78716c", "#71717a", "#7c6f7c", "#6f7a64"];
  const accents = ["#155dfc", "#0f9d6b", "#e8590c", "#d6336c", "#c08a00"];
  return (
    <Stage label="The design system panel: style, colors, font, radius and a live preview">
      <Plugin title="Design system" width="max-w-[560px]">
        <div className="grid sm:grid-cols-[1fr_200px]">
          <div className="flex flex-col gap-3 p-3">
            <Field label="Style">
              <div className="flex flex-wrap gap-1">
                {styles.map((s, i) => (
                  <span
                    key={s}
                    className={`rounded-md px-2 py-0.5 ${i === 1 ? "bg-brand text-white" : "border border-line"}`}
                  >
                    {s}
                  </span>
                ))}
              </div>
            </Field>
            <Field label="Base color">
              <Swatches colors={bases} active={2} />
            </Field>
            <Field label="Theme">
              <Swatches colors={accents} active={0} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Font">
                <span className="block rounded-md border border-line px-2 py-1">Inter</span>
              </Field>
              <Field label="Radius">
                <span className="block rounded-md border border-line px-2 py-1">0.625 rem</span>
              </Field>
            </div>
          </div>
          <div className="flex flex-col gap-2 border-t border-line bg-soft p-3 sm:border-t-0 sm:border-l">
            <p className="text-[11px] font-medium text-faint">Preview</p>
            <p className="text-[15px] font-semibold">Heading</p>
            <div className="flex gap-1.5">
              <span className="rounded-md bg-brand px-2.5 py-1 font-medium text-white">Button</span>
              <span className="rounded-md border border-line bg-paper px-2.5 py-1">Outline</span>
            </div>
            <span className="rounded-md border border-line bg-paper px-2 py-1 text-faint">Email address</span>
            <span className="w-fit rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand">
              Badge
            </span>
          </div>
        </div>
        <div className="flex border-t border-line p-3">
          <span className="ml-auto rounded-lg bg-brand px-3 py-1.5 font-medium text-white">Save & apply to file</span>
        </div>
      </Plugin>
    </Stage>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-muted">{label}</p>
      {children}
    </div>
  );
}

function Swatches({ colors, active }: { colors: string[]; active: number }) {
  return (
    <div className="flex gap-1.5">
      {colors.map((c, i) => (
        <span
          key={c}
          className={`size-5 rounded-full ${i === active ? "ring-2 ring-brand ring-offset-2 ring-offset-paper" : ""}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

export function PromptShot() {
  const pages = ["Home", "Schedule", "Class detail", "Booking"];
  return (
    <Stage label="A prompt in the plugin and the plan it shows before building">
      <Plugin title="9design" width="max-w-[400px]">
        <div className="flex flex-col gap-3 p-3">
          <p className="ml-auto max-w-[80%] rounded-xl rounded-br-sm bg-soft px-3 py-2">
            A booking app for a yoga studio
          </p>
          <div className="-mx-3 border-t border-line">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Sparkles className="size-3.5 text-brand" />
              <span className="font-semibold">Plan · Stillwater</span>
              <span className="ml-auto text-muted">4 pages</span>
            </div>
            <ol className="px-3 py-2">
              {pages.map((p, i) => (
                <li key={p} className="flex items-center gap-2 py-0.5">
                  <span className="w-3 text-faint">{i + 1}</span>
                  {p}
                  <Link2 className="ml-auto size-3 text-faint" />
                </li>
              ))}
            </ol>
            <p className="border-t border-line px-3 py-2 text-muted">
              Calm, airy, photo-led. Checks: tap targets ≥ 44, AA contrast, one primary action per screen.
            </p>
            <div className="flex gap-2 border-t border-line px-3 py-2">
              <span className="rounded-lg bg-brand px-3 py-1.5 font-medium text-white">Approve & build</span>
              <span className="rounded-lg border border-line px-3 py-1.5">Change…</span>
            </div>
          </div>
        </div>
        <Composer text="Type / for commands" />
      </Plugin>
    </Stage>
  );
}

function Composer({ text, chip }: { text: string; chip?: string }) {
  return (
    <div className="border-t border-line px-3 py-2.5">
      <div>
        {chip && (
          <span className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] text-brand">
            <SquareMousePointer className="size-3" /> {chip}
          </span>
        )}
        <div className="flex items-center gap-2">
          <span className={chip ? "text-ink" : "text-faint"}>{text}</span>
          <span className="ml-auto flex size-6 items-center justify-center rounded-full bg-brand text-white">
            <ArrowUp className="size-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function RefineShot() {
  return (
    <Stage label="A selected frame on the canvas and an edit request with the selection attached">
      <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-start sm:justify-center">
        <div className="w-full max-w-[260px]">
          <p className="mb-1 text-[11px] text-brand">Pricing</p>
          <div className="relative border border-brand bg-paper p-4">
            {["-top-1 -left-1", "-top-1 -right-1", "-bottom-1 -left-1", "-bottom-1 -right-1"].map((at) => (
              <span key={at} className={`absolute ${at} size-2 border border-brand bg-paper`} />
            ))}
            <div className="mx-auto h-2 w-2/3 rounded-full bg-muted" />
            <div className="mx-auto mt-1.5 h-1.5 w-1/2 rounded-full bg-line" />
            <div className="mt-4 grid grid-cols-3 gap-1.5">
              {[0, 1, 2].map((k) => (
                <div
                  key={k}
                  className={`flex h-20 flex-col gap-1 rounded border p-1.5 ${k === 1 ? "border-brand bg-brand-soft" : "border-line"}`}
                >
                  <span className="h-1 w-1/2 rounded-full bg-brand" />
                  <span className="h-2.5 w-2/3 rounded-sm bg-muted/70" />
                  <span className="h-1 rounded-full bg-line" />
                  <span className={`mt-auto h-2 rounded-full ${k === 1 ? "bg-brand" : "border border-line"}`} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <Plugin title="9design">
          <div className="flex flex-col gap-2 p-3">
            <div className="flex items-center gap-2 py-1">
              <span className="flex size-8 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">
                8.9
              </span>
              <div>
                <p className="font-semibold">Design review · passed</p>
                <p className="text-muted">4 issues fixed in round 2</p>
              </div>
            </div>
            <p className="ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-soft px-3 py-2">
              Make the plan cards denser and add a yearly toggle
            </p>
          </div>
          <Composer text="Add an FAQ under the plans" chip="Pricing" />
        </Plugin>
      </div>
    </Stage>
  );
}
