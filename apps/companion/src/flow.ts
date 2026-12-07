import { randomUUID } from "node:crypto";
import type { Flow, FlowJourney, FlowPage, PlannedDesignSystem } from "@9design/shared";
import { z } from "zod";
import { DEVICE_IDS, DEVICES } from "./devices";
import { Learned, learnedBrief, plannedBrief, PlannedDesignSystemInput } from "./plan";

/**
 * Multi-screen work (an app, a feature, a user flow): the model plans the
 * pages with plan_flow, then the companion drives one turn per page so every
 * page gets a full step budget, and finally links the pages as a prototype.
 */

const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;

export const PlanFlowInput = z.object({
  name: z.string().min(1).max(80).describe("Name of the app, feature or flow, e.g. 'Quill onboarding'"),
  platform: z.enum(["mobile", "tablet", "desktop"]),
  width: z
    .number()
    .int()
    .min(320)
    .max(2560)
    .optional()
    .describe("Frame width; default 390 mobile, 768 tablet, 1440 desktop"),
  device: z
    .enum(DEVICE_IDS)
    .optional()
    .describe(
      "Native or mobile-web app screens on a device (status bar, home indicator, safe areas): iphone, iphone-pro-max, iphone-se, android, android-compact, ipad. Sets the size",
    ),
  breakpoints: z
    .array(z.number().int().min(320).max(2560))
    .min(2)
    .max(4)
    .optional()
    .describe(
      "Responsive website: every page is drawn at each width, e.g. [1440, 768, 390]; the first width is the clickable prototype",
    ),
  summary: z
    .string()
    .min(1)
    .max(1200)
    .describe("The user flow in a few sentences: who, what they do, the main path and branches"),
  pages: z
    .array(
      z.object({
        id: z.string().regex(SLUG).describe("Slug used for links, e.g. 'sign-in'"),
        name: z.string().min(1).max(60).describe("Screen name, e.g. 'Sign in'"),
        purpose: z.string().min(1).max(300),
        content: z
          .array(z.string().min(1).max(200))
          .min(1)
          .max(14)
          .describe("Key content and components, top to bottom"),
        links: z.array(z.string().regex(SLUG)).max(10).default([]).describe("Ids of pages this page leads to"),
        presentation: z
          .enum(["screen", "sheet", "modal"])
          .optional()
          .describe(
            "screen (default); sheet: a bottom sheet over the page that opens it (pickers, filters, share); modal: a centered dialog (confirmations)",
          ),
      }),
    )
    .min(2)
    .max(30)
    .describe("Every screen of the flow, in the order a user meets them"),
  research: z
    .array(z.string().min(1).max(240))
    .max(6)
    .optional()
    .describe(
      "The requirement analysis behind the page list: who it is for and what they need, the key content and data, what to reuse from the file, and assumptions about gaps in the request (so the user can correct them)",
    ),
  journeys: z
    .array(
      z.object({
        name: z.string().min(1).max(60).describe("e.g. 'Sign up', 'Book a class', 'Manage subscription'"),
        pages: z.array(z.string().regex(SLUG)).min(1).max(30).describe("Page ids in the order the user meets them"),
      }),
    )
    .max(10)
    .optional()
    .describe("The core user journeys end to end, each as the list of its page ids"),
  scope: z
    .array(z.string().min(1).max(200))
    .max(6)
    .optional()
    .describe("What is deliberately left out of this plan, and why (e.g. 'Admin console: not part of the member app')"),
  direction: z
    .string()
    .min(1)
    .max(400)
    .optional()
    .describe("The visual point of view every page shares: the one idea that makes this product specific"),
  checks: z
    .array(z.string().min(1).max(200))
    .max(6)
    .optional()
    .describe("Acceptance criteria every page is verified against (observable on the canvas)"),
  learned: Learned,
  designSystem: PlannedDesignSystemInput,
});
export type PlanFlowInput = z.infer<typeof PlanFlowInput>;

const WIDTH = { mobile: 390, tablet: 768, desktop: 1440 } as const;

/** A validated plan → a flow ready to build. `designSystem`: the plan's proposal, resolved, when the project has none yet. */
export function createFlow(plan: PlanFlowInput, designSystem?: PlannedDesignSystem): Flow {
  const ids = new Set<string>();
  for (const p of plan.pages) {
    if (p.id === "back")
      throw new Error('"back" is reserved for back buttons (data-link="back"); name the page differently.');
    if (ids.has(p.id)) throw new Error(`Duplicate page id "${p.id}".`);
    ids.add(p.id);
  }
  const unknown = plan.pages.flatMap((p) => p.links.filter((l) => !ids.has(l)).map((l) => `${p.id} → ${l}`));
  if (unknown.length) throw new Error(`Links to pages that are not in the plan: ${unknown.join(", ")}.`);
  const strays = (plan.journeys ?? []).flatMap((j) =>
    j.pages.filter((id) => !ids.has(id)).map((id) => `${j.name}: ${id}`),
  );
  if (strays.length) throw new Error(`Journeys name pages that are not in the plan: ${strays.join(", ")}.`);
  const device = plan.device ? DEVICES[plan.device] : undefined;
  const breakpoints = !device && plan.breakpoints ? [...new Set(plan.breakpoints)] : undefined;
  return {
    id: randomUUID(),
    name: plan.name,
    platform: plan.platform,
    ...(device
      ? { device: plan.device!, width: device.width, height: device.height }
      : breakpoints
        ? { breakpoints, width: breakpoints[0]! }
        : { width: plan.width ?? WIDTH[plan.platform], ...(plan.platform === "mobile" ? { height: 844 } : {}) }),
    section: `${plan.name} · flow`,
    // Several screens get a Figma page of their own, so they do not crowd the page the user was on.
    ...(plan.pages.length > 1 ? { figmaPage: plan.name.trim().slice(0, 100) } : {}),
    summary: plan.summary,
    pages: plan.pages.map((p): FlowPage => ({ ...p, status: "pending" })),
    status: "building",
    ...(plan.research?.length ? { research: plan.research } : {}),
    ...(plan.direction ? { direction: plan.direction } : {}),
    ...(plan.journeys?.length ? { journeys: plan.journeys } : {}),
    ...(plan.scope?.length ? { scope: plan.scope } : {}),
    ...(plan.checks?.length ? { checks: plan.checks } : {}),
    ...(plan.learned?.length ? { learned: plan.learned } : {}),
    ...(designSystem ? { designSystem } : {}),
  };
}

/**
 * Steps of a journey whose page does not lead to the next one in the plan, and pages that are in
 * no journey: hints for the model while it can still revise the plan.
 */
export function journeyGaps(flow: Flow): string[] {
  if (!flow.journeys?.length) return [];
  const byId = new Map(flow.pages.map((p) => [p.id, p]));
  const gaps = flow.journeys.flatMap((j) =>
    j.pages.slice(1).flatMap((to, i) => {
      const from = j.pages[i]!;
      return byId.get(from)?.links.includes(to) ? [] : [`${j.name}: ${from} does not link to ${to}`];
    }),
  );
  const covered = new Set(flow.journeys.flatMap((j) => j.pages));
  const loose = flow.pages.filter((p) => !covered.has(p.id)).map((p) => p.id);
  return [...gaps, ...(loose.length ? [`In no journey: ${loose.join(", ")}`] : [])];
}

/**
 * After the build: journeys with pages that were not built, or steps the prototype does not
 * connect (`edges`: "from>to" page pairs the plugin linked; absent from older plugins).
 */
export function journeyProblems(flow: Flow, edges?: readonly string[]): string[] {
  const linked = edges ? new Set(edges) : null;
  const done = new Set(flow.pages.filter((p) => p.status === "done" && p.frameId).map((p) => p.id));
  return (flow.journeys ?? []).flatMap((j: FlowJourney) => {
    const missing = j.pages.filter((id) => !done.has(id));
    if (missing.length) return [`${j.name}: ${missing.join(", ")} not built`];
    const unlinked = linked
      ? j.pages
          .slice(1)
          .map((to, i) => `${j.pages[i]}>${to}`)
          .filter((pair) => !linked.has(pair))
      : [];
    return unlinked.length ? [`${j.name}: no link ${unlinked.map((u) => u.replace(">", " → ")).join(", ")}`] : [];
  });
}

export const nextPage = (flow: Flow) => flow.pages.find((p) => p.status === "pending");

// ---------- jobs on existing frames: responsive versions, states, design directions ----------

export const VIEWPORTS = { mobile: 390, tablet: 768, desktop: 1440 } as const;
export type Viewport = keyof typeof VIEWPORTS;
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30) || "frame";

/** Responsive versions of existing frames: one job per frame and target viewport (other than its own width). */
export function responsiveJob(sources: { id: string; name: string; width: number }[], viewports: Viewport[]): Flow {
  const pages: FlowPage[] = [];
  for (const src of sources)
    for (const v of viewports) {
      if (Math.abs(VIEWPORTS[v] - src.width) < 40) continue;
      const label = v[0]!.toUpperCase() + v.slice(1);
      pages.push({
        id: `${slug(src.name)}-${v}`.slice(0, 40),
        name: `${src.name.replace(/ · (Desktop|Tablet|Mobile)$/, "")} · ${label}`,
        purpose: `${label} version of "${src.name}"`,
        content: [],
        links: [],
        status: "pending",
        sourceId: src.id,
        width: VIEWPORTS[v],
        brief: RESPONSIVE_BRIEF[v],
      });
    }
  return {
    id: randomUUID(),
    name: sources.length === 1 ? `${sources[0]!.name} · responsive` : "Responsive versions",
    kind: "responsive",
    platform: "desktop",
    width: 1440,
    section: "",
    summary: "",
    pages,
    status: "building",
  };
}

const RESPONSIVE_BRIEF: Record<Viewport, string> = {
  mobile:
    "Phone (390px): one column; navigation collapses into a top bar with a menu button or a bottom tab bar; multi-column grids stack (cards full width or a horizontal scroller); side panels move below the content or behind a button; tables become stacked rows or cards; type scales down (display 32-40px, body 15-16px); 16-20px side padding; tap targets at least 44px; keep the primary action reachable (sticky bottom button when it matters).",
  tablet:
    "Tablet (768px): two columns where content allows; navigation as a compact top bar or a collapsible sidebar; grids of 3-4 become 2; 24-32px side padding; type between desktop and phone.",
  desktop:
    "Desktop (1440px): content centered in a 1200-1280px container; navigation as a full top bar or a sidebar; stacked sections become side-by-side layouts and grids of 3-4 columns; generous whitespace; hover states for interactive elements.",
};

export const PlanVariantsInput = z.object({
  kind: z
    .enum(["states", "directions"])
    .describe(
      "states: versions of an existing screen in other states; directions: distinct design alternatives for the same request",
    ),
  name: z.string().min(1).max(80).describe("What these are for, e.g. 'Inbox states' or 'Pricing page directions'"),
  sourceId: z.string().optional().describe("states: the Figma id of the screen the states derive from"),
  items: z
    .array(
      z.object({
        id: z.string().regex(SLUG),
        name: z
          .string()
          .min(1)
          .max(60)
          .describe("e.g. 'Empty', 'Loading', 'Error', or a direction's name like 'Editorial'"),
        brief: z
          .string()
          .min(1)
          .max(800)
          .describe(
            "What this state shows, or the direction's concept: layout, type, color, imagery, mood, what makes it different",
          ),
      }),
    )
    .min(2)
    .max(12),
});
export type PlanVariantsInput = z.infer<typeof PlanVariantsInput>;

export function variantsJob(
  plan: PlanVariantsInput,
  source: { id: string; name: string; width: number; height?: number } | null,
): Flow {
  if (plan.kind === "states" && !source) throw new Error("states need sourceId: the screen they derive from.");
  return {
    id: randomUUID(),
    name: plan.name,
    kind: plan.kind,
    platform: source && source.width <= 480 ? "mobile" : "desktop",
    width: source?.width ?? 1440,
    ...(source?.height && source.width <= 480 ? { height: source.height } : {}),
    section: plan.kind === "directions" ? `${plan.name}` : "",
    summary: "",
    pages: plan.items.map((i): FlowPage => ({
      id: i.id,
      name: source ? `${source.name} · ${i.name}` : i.name,
      purpose: i.brief,
      content: [],
      links: [],
      status: "pending",
      brief: i.brief,
      ...(source ? { sourceId: source.id } : {}),
    })),
    status: "building",
  };
}

/** The per-job prompt for responsive versions, states and directions. */
export function jobPrompt(flow: Flow, page: FlowPage, sourceHtml: string | undefined): string {
  const index = flow.pages.indexOf(page) + 1;
  const n = flow.pages.length;
  const source = sourceHtml
    ? `\nThe source frame as HTML + Tailwind (Figma ids in data-figma-id):\n<source>\n${sourceHtml}\n</source>\n`
    : "";
  const call = `Call render_html once with flowPage: "${page.id}" (width ${page.width ?? flow.width}px${(page.height ?? flow.height) ? `, height ${page.height ?? flow.height}px` : ""}; it is named and placed for you).`;
  switch (flow.kind) {
    case "responsive":
      return `Responsive version ${index}/${n}: adapt "${page.purpose.replace(/^.* version of /, "")}" to ${page.width}px.
${page.brief}
Rebuild the layout for this width, not a scaled copy: keep every piece of content, the copy, the images (same data-photo or src), the tokens and the components, and keep data-name on the same elements so the versions stay comparable.${source}
${call} Check it with one screenshot, fix real problems, then reply with one short sentence.`;
    case "states":
      return `State ${index}/${n} of the screen: ${page.name}.
${page.brief}
Start from the source screen and change only what this state needs (content, an empty illustration, skeletons, an error banner, a dialog on top, a disabled button). Keep the layout, the navigation and the data-name of every element that stays, so Smart Animate can move between states.${source}
${call} Check it with one screenshot, then reply with one short sentence.`;
    case "directions": {
      const others = flow.pages.filter((p) => p !== page).map((p) => p.name);
      return `Design direction ${index}/${n} for "${flow.name}": ${page.name}.
${page.brief}
Make it clearly different from the other directions (${others.join(", ")}) in layout, typography, color use and imagery, while covering the same content and staying within the project's design system when there is one. Commit to the direction; no hedging toward the others.${source}
${call} Check it with one screenshot, then reply with one short sentence.`;
    }
    default:
      return "";
  }
}

/** The prompt for building one page of a flow (the companion sends it as its own turn). */
/**
 * Prepended to a flow page's prompt while the project has no design system: the plan put the setup
 * off until approval, and this is the first turn after it.
 */
export const SETUP_NOTE = `This project has no design system yet. Before render_html, set it up as the "Design system (none yet)" section says, from the user's request and attachments in this conversation and the plan's direction: call set_design_system (import_tokens for attached token files) with the brand's exact colors, fonts, radius and the appearance the design lives in (mode "dark" for a dark product, its exact colors in overrides), then write_project_brief when the materials say more than colors and type. Then build the page with the design system's tokens.

`;

/** `setup`: the project has no design system yet (the plan's proposal, if any, is applied at the first render). */
export function pagePrompt(flow: Flow, page: FlowPage, setup = false): string {
  const index = flow.pages.indexOf(page) + 1;
  const built = flow.pages.filter((p) => p.status === "done").map((p) => p.name);
  const names = flow.pages.map((p) => `${p.id} (${p.name})`).join(", ");
  const targets = page.links.map((id) => flow.pages.find((p) => p.id === id)).filter(Boolean) as FlowPage[];
  return `${setup && !flow.designSystem ? SETUP_NOTE : ""}Build page ${index}/${flow.pages.length} of the "${flow.name}" flow: ${page.name}.
Purpose: ${page.purpose}
Content, top to bottom:
${page.content.map((c) => `- ${c}`).join("\n")}
${targets.length ? `Leads to: ${targets.map((t) => `${t.name} (data-link="${t.id}")`).join(", ")}.` : "This page has no onward links."}

Call render_html once for this page with flowPage: "${page.id}" (${sizeNote(flow)}, and is placed in the flow's section${flow.figmaPage ? ` on the "${flow.figmaPage}" page` : ""}).
${built.length ? `Keep the design language of the pages already built (${built.join(", ")}): the same navigation, header, spacing, type and components, so the screens read as one product. Reuse their data-shared names (header, footer, cards) for the same blocks: they become instances of the components made on those pages.` : "This is the first page: it sets the design language (navigation, header, spacing, type, components) for the rest of the flow. Mark the blocks the other pages will repeat (header, nav, footer, cards) with data-shared names."}
${presentationNote(flow, page)}Put data-link="<page id>" on the elements that navigate (buttons, links, tabs, list rows), and data-link="back" on back buttons and close buttons. Pages: ${names}.
${flow.direction ? `Direction: ${flow.direction}\n` : ""}${setup && flow.designSystem ? `${plannedBrief(flow.designSystem)}\n` : ""}${flow.learned?.length ? `${learnedBrief(flow.learned)}\n` : ""}${flow.checks?.length ? `Check the result with one screenshot against these criteria, fix real problems, then reply with one short sentence:\n${flow.checks.map((c) => `- ${c}`).join("\n")}` : "Check the result with one screenshot, fix real problems, then reply with one short sentence."}`;
}

function presentationNote(flow: Flow, page: FlowPage): string {
  if (page.presentation === "sheet")
    return "This page is a bottom sheet: draw it as a full-size frame with a transparent-black scrim (bg-black/40) and the sheet at the bottom (rounded-t-3xl, a grabber pill, its content and actions, padded above the safe area). In the prototype it slides up over the page that opens it.\n";
  if (page.presentation === "modal")
    return "This page is a modal dialog: draw it as a full-size frame with a scrim (bg-black/40) and the dialog centered. In the prototype it fades in over the page that opens it.\n";
  return flow.device
    ? "Tab bar items link to their tab's page (they switch without animation); other links push the next screen.\n"
    : "";
}

function sizeNote(flow: Flow): string {
  const device = flow.device && flow.device in DEVICES ? DEVICES[flow.device as keyof typeof DEVICES] : undefined;
  if (device)
    return `it is a ${device.label} screen, ${device.width}×${device.height}; the status bar and the ${device.os === "android" ? "gesture handle" : "home indicator"} are drawn for you as fixed layers: start content below pt-(--safe-top), keep bottom bars above pb-(--safe-bottom), make tab bars and floating buttons position: fixed so they stay put while the content scrolls`;
  if (flow.breakpoints)
    return `it is drawn at ${flow.breakpoints.join(", ")}px from the same HTML: write mobile-first Tailwind with md: and lg: variants so every width works; data-link goes on the ${flow.breakpoints[0]}px version's elements`;
  return `it is ${flow.width}px wide${flow.height ? ` and one ${flow.height}px screen tall: keep tab bars and fixed footers inside it` : ""}`;
}

export const FLOW_GUIDE = `# Apps, features and flows
When the user asks for more than one screen (an app, a feature, a user flow, "all the pages", onboarding, checkout, a dashboard with several views), research the complete page set, then plan before drawing.
- Research for a whole app starts with analyzing the request: work out the app's category, its users and their goals, then the full inventory of screens such an app needs, not just the happy path: every core journey end to end; entry and auth where relevant (splash, onboarding, sign in, sign up, forgot password); the main sections from the navigation; detail and create/edit screens for each main object; search and filters; profile, settings, notifications; empty, loading, error and success states where they matter. Take content and requirements from the user's message, attachments, links and the brief, and state your assumptions where the request leaves gaps. Then fix the app's own direction, and only then study a few diverse references to raise its quality (browse_reference search for the category, e.g. "fitness app", then 2-3 pages worth opening): keep abstract principles, never a reference's layout, page order, copy or imagery.
- Then call plan_flow with every screen, in the order a user meets them, and how they connect; add research (who it is for and what they need, the key content per page, your assumptions), journeys (each core journey as its page ids), scope (what you deliberately leave out and why), direction, checks and learned (principles from references, with sources).
- For several versions of existing work, call plan_variants: kind "states" for the states of a screen (empty, loading, error, success, long content, permissions, dark mode) and kind "directions" when the user wants alternatives to choose from (2-4 genuinely different design directions).
- Pick the platform in plan_flow: device for app screens (iphone, android, ipad…), breakpoints for a responsive website (e.g. [1440, 768, 390]), or a single width. Pickers, filters and share menus are pages with presentation "sheet", confirmations "modal": they open over the page that links to them.
- Then build the pages as the plan_flow result says, each with render_html and its flowPage, keeping one design language across them and marking navigating elements with data-link="<page id>".`;
