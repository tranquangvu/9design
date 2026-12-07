/** A slash command offered in the composer. */
export interface Command {
  name: string;
  help: string;
}

/** The slash commands the composer suggests; /help lists them in the chat. */
export const COMMANDS: Command[] = [
  { name: "/init", help: "Write the project brief: from the file, or by asking about the product in an empty one" },
  { name: "/review", help: "Review and polish the selection (or the last design)" },
  {
    name: "/compare",
    help: "Compare the selection with the live product: /compare https://… (add 'match' to update it)",
  },
  {
    name: "/second-opinion",
    help: "Ask another model (another vendor) to critique the selection; add a model name to pick one",
  },
  {
    name: "/responsive",
    help: "/responsive [mobile tablet desktop]: versions of the selection for other screens; /responsive sync: carry hand edits of one breakpoint to the others",
  },
  { name: "/states", help: "Empty, loading, error… states of the selected screen" },
  { name: "/dark", help: "Copy the selection into dark mode and check contrast" },
  { name: "/explore", help: "/explore <what>: 3 different design directions" },
  { name: "/audit", help: "Bind values to tokens and find design-system drift (selection or page)" },
  { name: "/handoff", help: "Annotations, code export (React) and a spec page for the selected screens" },
  { name: "/brand", help: "/brand <url>: set up the design system from a website's brand" },
  { name: "/translate", help: "/translate <language>: translated copies of the selected frames, layout checked" },
  { name: "/organize", help: "Pages (Cover, Flows, Screens, Archive…), clear names and a cover" },
  { name: "/snapshot", help: "/snapshot [title]: save a named version in the file history" },
  {
    name: "/a11y",
    help: "Accessibility pass: measured checks, fixes, and Dev Mode notes for the developer",
  },
  { name: "/selftest", help: "Check every canvas tool in this Figma (scratch page, removed afterwards)" },
  {
    name: "/kit",
    help: "/kit [push|pull]: share the design system, brief, memory and project skills through this file",
  },
  { name: "/comments", help: "/comments [file link]: work through the file's open comments and reply" },
  {
    name: "/usability-test",
    help: "/usability-test [task]: simulated users walk the prototype and report where they get stuck",
  },
  { name: "/compact", help: "Summarize this session into a fresh one" },
  { name: "/remember", help: "/remember <text>: save to project memory" },
  {
    name: "/example",
    help: "/example [name]: keep the selected design as the example later designs follow",
  },
  { name: "/clear", help: "Start a new, empty session (the current one stays in History)" },
  { name: "/help", help: "List commands" },
];
