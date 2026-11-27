import { randomUUID } from "node:crypto";
import type { Flow, FlowPage } from "@9design/shared";
import { z } from "zod";

/**
 * Multi-screen work (an app, a feature, a user flow): the model plans the
 * pages with plan_flow, then the companion drives one turn per page so every
 * page gets a full step budget, and finally links the pages as a prototype.
 */

const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;

export const PlanFlowInput = z.object({
  name: z.string().min(1).max(80).describe("Name of the app, feature or flow, e.g. 'Quill onboarding'"),
  platform: z.enum(["mobile", "tablet", "desktop"]),
  width: z.number().int().min(320).max(2560).optional().describe("Frame width; default 390 mobile, 768 tablet, 1440 desktop"),
  summary: z.string().min(1).max(1200).describe("The user flow in a few sentences: who, what they do, the main path and branches"),
  pages: z
    .array(
      z.object({
        id: z.string().regex(SLUG).describe("Slug used for links, e.g. 'sign-in'"),
        name: z.string().min(1).max(60).describe("Screen name, e.g. 'Sign in'"),
        purpose: z.string().min(1).max(300),
        content: z.array(z.string().min(1).max(200)).min(1).max(14).describe("Key content and components, top to bottom"),
        links: z.array(z.string().regex(SLUG)).max(10).default([]).describe("Ids of pages this page leads to"),
      }),
    )
    .min(2)
    .max(30)
    .describe("Every screen of the flow, in the order a user meets them"),
});
export type PlanFlowInput = z.infer<typeof PlanFlowInput>;

const WIDTH = { mobile: 390, tablet: 768, desktop: 1440 } as const;

/** A validated plan → a flow ready to build. */
export function createFlow(plan: PlanFlowInput): Flow {
  const ids = new Set<string>();
  for (const p of plan.pages) {
    if (ids.has(p.id)) throw new Error(`Duplicate page id "${p.id}".`);
    ids.add(p.id);
  }
  const unknown = plan.pages.flatMap((p) => p.links.filter((l) => !ids.has(l)).map((l) => `${p.id} → ${l}`));
  if (unknown.length) throw new Error(`Links to pages that are not in the plan: ${unknown.join(", ")}.`);
  return {
    id: randomUUID(),
    name: plan.name,
    platform: plan.platform,
    width: plan.width ?? WIDTH[plan.platform],
    ...(plan.platform === "mobile" ? { height: 844 } : {}),
    section: `${plan.name} · flow`,
    summary: plan.summary,
    pages: plan.pages.map((p): FlowPage => ({ ...p, status: "pending" })),
    status: "building",
  };
}

export const nextPage = (flow: Flow) => flow.pages.find((p) => p.status === "pending");

/** The prompt for building one page of a flow (the companion sends it as its own turn). */
export function pagePrompt(flow: Flow, page: FlowPage): string {
  const index = flow.pages.indexOf(page) + 1;
  const built = flow.pages.filter((p) => p.status === "done").map((p) => p.name);
  const names = flow.pages.map((p) => `${p.id} (${p.name})`).join(", ");
  const targets = page.links.map((id) => flow.pages.find((p) => p.id === id)).filter(Boolean) as FlowPage[];
  return `Build page ${index}/${flow.pages.length} of the "${flow.name}" flow: ${page.name}.
Purpose: ${page.purpose}
Content, top to bottom:
${page.content.map((c) => `- ${c}`).join("\n")}
${targets.length ? `Leads to: ${targets.map((t) => `${t.name} (data-link="${t.id}")`).join(", ")}.` : "This page has no onward links."}

Call render_html once for this page with flowPage: "${page.id}" (it is ${flow.width}px wide${flow.height ? ` and one ${flow.height}px screen tall: keep tab bars and fixed footers inside it` : ""}, and is placed in the flow's section).
${built.length ? `Keep the design language of the pages already built (${built.join(", ")}): the same navigation, header, spacing, type and components, so the screens read as one product.` : "This is the first page: it sets the design language (navigation, header, spacing, type, components) for the rest of the flow."}
Put data-link="<page id>" on the elements that navigate (buttons, links, tabs, list rows). Pages: ${names}.
Check the result with one screenshot, fix real problems, then reply with one short sentence.`;
}

export const FLOW_GUIDE = `# Apps, features and flows
When the user asks for more than one screen (an app, a feature, a user flow, "all the pages", onboarding, checkout, a dashboard with several views), plan before drawing: call plan_flow with every screen, in the order a user meets them, and how they connect. Think through the user's journey: entry points, the main path, empty, loading, error and success states where they matter, and navigation between sections. Then build the pages as the plan_flow result says, each with render_html and its flowPage, keeping one design language across them and marking navigating elements with data-link="<page id>".`;
