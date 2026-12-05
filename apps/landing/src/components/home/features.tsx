import {
  BrainCircuit,
  CircleCheckBig,
  Code,
  Component,
  KeyRound,
  LayoutTemplate,
  Layers,
  SquareMousePointer,
  Workflow,
} from "lucide-react";
import { Frame } from "../frame";
import { Reveal } from "../reveal";

const FEATURES = [
  {
    Icon: Layers,
    title: "Real, editable layers",
    text: "Auto layout, text styles, variables, icons and photos. Nothing is a flattened picture.",
  },
  {
    Icon: Component,
    title: "Your design system first",
    text: "Colors, fonts and components written into the file, and every design bound to those tokens.",
  },
  {
    Icon: Workflow,
    title: "Full flows and apps",
    text: "Every screen of a journey in one design language, wired as a prototype you can present.",
  },
  {
    Icon: LayoutTemplate,
    title: "Every size and state",
    text: "Phone, tablet and desktop rebuilt, not scaled. Empty, loading, error and dark mode too.",
  },
  {
    Icon: CircleCheckBig,
    title: "Reviewed before it's done",
    text: "A fresh-eyed reviewer measures the real layout and sends back what to fix.",
  },
  {
    Icon: SquareMousePointer,
    title: "Edit by selecting",
    text: "Select a frame or a layer and say what to change. Only that part is edited, in place.",
  },
  {
    Icon: Code,
    title: "Ready for handoff",
    text: "Tokens named like Tailwind classes, Dev Mode annotations, a spec page and a React export.",
  },
  {
    Icon: BrainCircuit,
    title: "Learns how you work",
    text: "Project memory, your hand edits as preferences, and design skills you can install or write.",
  },
  {
    Icon: KeyRound,
    title: "Your keys, your machine",
    text: "A companion on your computer runs the model. Keys stay in your keychain; no 9design server.",
  },
];

/** Nine capabilities in a hairline grid: the borders are the structure, no cards or shadows. */
export function Features() {
  return (
    <Frame id="features" label="Features">
      <div>
        <Reveal className="max-w-2xl">
          <p className="text-sm font-medium text-brand">Features</p>
          <h2 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">
            Designs you can keep working on
          </h2>
          <p className="mt-4 text-lg text-muted">
            What lands on the canvas is the same as what you would build by hand, ready for the next edit.
          </p>
        </Reveal>

        <div className="mt-14 overflow-hidden rounded-2xl border border-line">
          {/*
           * Each cell draws its own top and left hairline. The grid is pulled a pixel up and left
           * so the first row's and first column's lines land on the outer border and are clipped,
           * which keeps the rule count right at one, two or three columns without a backing layer.
           */}
          <div className="-mt-px -ml-px grid sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ Icon, title, text }, i) => (
              <Reveal
                key={title}
                delay={(i % 3) * 0.08}
                // Two columns leave the ninth alone: let it span the row so no empty cell shows.
                className={`border-t border-l border-line bg-paper p-8 ${
                  i === FEATURES.length - 1 ? "sm:max-lg:col-span-2" : ""
                }`}
              >
                <Icon className="size-5 text-brand" strokeWidth={1.75} />
                <h3 className="mt-6 text-lg font-semibold tracking-tight">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}
