/**
 * Model prompts of the slash commands. Their wording is model-facing: change it deliberately.
 */

/** Shown by /help and for an unknown command. */
export const COMMANDS_HELP =
  "/init (write the project brief), /review (review and polish the selection or the last design), /second-opinion [model] (another model critiques it), /compare <url> [match] (compare with the live product), /responsive [mobile|tablet|desktop|sync], /states, /dark, /explore <what>, /audit, /handoff, /brand <url>, /translate <language>, /organize, /snapshot [title], /selftest, /kit [pull|push], /comments [file link], /usability-test [task], /compact (carry the conversation into a new session), /remember <text>, /example [name] (keep the selected design as an example), /clear, /help";

export const STATES_PROMPT = (id: string, name: string) =>
  `Plan the states of the screen "${name}" (id ${id}): read it with get_selection, think about what this screen goes through for real users (first use / empty, loading, error, success or confirmation, long and short content, partial data, no permission, offline, a destructive action's confirm dialog), and call plan_variants with kind "states", sourceId "${id}" and only the states that matter for this screen (3-7). Each brief says exactly what changes. Leave dark mode out (the /dark command copies a frame into dark mode). Do not draw in this turn.`;

export const ORGANIZE_PROMPT = (extra: string) =>
  `Organize this Figma file like a senior designer would.${extra ? ` The user adds: ${extra}.` : ""}
1. save_version "Before organizing".
2. get_page_overview to see every page and top-level frame.
3. Plan pages in this order, keeping only the ones that have content: Cover, Discovery, Flows (user flows and sitemaps), one page per product area or a single Screens page, Design System (keep its name), Explorations, Archive (old versions and unused directions).
4. organize: create the pages, move each top-level frame or section to where it belongs, and rename unclear top-level layers ("Frame 12", "Copy of…") to what they show ("Checkout · Payment", "Home · Mobile").
5. Make a cover on the Cover page with render_html (1920×1080, page "Cover"): the product name, what the file contains, status and date, in the design system's style.
Report what moved where.`;

export const BRAND_PROMPT = (url: string) =>
  `Set up the project's design system from the brand at ${url}. Call brand_from_url, then choose: brandColor (the brand's primary, from custom properties or the most used saturated color), baseColor (the neutral family that matches its grays), font and headingFont (the closest curated Google Fonts to the site's fonts), radius (from its corner radii: 0 sharp … 1 very round), style (the preset whose density and shape fit the site), icons and mode. Call set_design_system with them, then explain each choice in one line and what you could not match.`;

export const HANDOFF_PROMPT = (targets: string, extra: string) =>
  `Prepare developer handoff for ${targets}.${extra ? ` The user adds: ${extra}.` : ""}
1. save_version "Before handoff".
2. audit_design_system with fix: true on each screen, and fix what it reports that is clearly drift.
3. annotate each screen for Dev Mode: behavior of interactive elements (what happens on click, hover, validation), states and where they are, responsive rules, content rules (limits, truncation), and accessibility (focus order, labels for icon buttons, alt text). Use categories Behavior, Interaction, Accessibility, Content; add measured properties (width, padding, itemSpacing, fills, textStyleId) on key layers.
4. export_code (react) for each screen, and export_tokens once (tokens.css, tokens.json and Code Connect files for the components).
5. Build a spec page with render_html on the page "Handoff": per screen, its image (<img src="figma://node/<id>">), the components and tokens it uses, interactions, states and notes; then the export file paths.
6. save_version "Handoff".
Finish with a short summary of what a developer needs to know.`;

export const AUDIT_PROMPT = (scope: string, id?: string) =>
  `Audit ${scope} against the project's design system. Call audit_design_system${id ? ` with nodeId "${id}"` : ""} and fix: true to bind every value that matches a token. Then deal with what is left: colors and text outside the system (move them to the nearest token or text style with update when that keeps the design's intent; otherwise list them), drawn layers that should be component instances (replace them with render_html replaceId using kit markup, which becomes instances), and repeated structures (the repeated list: turn clear repeats such as cards, rows and list items into components with componentize and a good name). Finish with a short report: what was bound, what you changed, and what needs a decision.`;

export const EXPLORE_PROMPT = (what: string) =>
  `Explore design directions for ${what}. Call plan_variants with kind "directions" and 3 genuinely different directions (for example editorial vs. product-led vs. bold graphic), each with a concept brief: layout, typography, color use, imagery, mood, and what makes it distinct. Do not draw in this turn.`;

/** /compare: the design next to the live product (a page the user linked, or a screenshot they attached). */
export const COMPARE_PROMPT = (o: {
  target: string;
  url?: string;
  width: number;
  attachments: number;
  match: boolean;
  extra: string;
}) =>
  `Compare the design ${o.target} with the live product${o.url ? ` at ${o.url}` : " in the attached screenshot(s)"}.${o.extra ? ` The user adds: ${o.extra}.` : ""}
1. Look at the design: screenshot it, and get_selection for its structure and copy.
2. Look at the live product: ${
    o.url
      ? `browse_reference open ${o.url} with viewport ${o.width} (the design's width), scroll through the part that matches the design, and read its text. It is the user's own product: look, never sign in or fill forms.`
      : `view_attachment ${Array.from({ length: o.attachments }, (_, i) => i + 1).join(", ")}.`
  }
3. Compare them block by block: sections present in one and not the other, order, layout, copy (exact wording, prices, labels), colors, type, spacing, components and their states, imagery. Ignore what only differs by real data (names, dates, counts) unless it changes the layout.
4. Report a short table: block · design · live · which to keep (the live one is what ships; the design may be the newer intent). Then list the 3 most important differences.
${
  o.match
    ? "5. Update the design to match the live product where they differ (update, or render_html with replaceId for a block that changed a lot), keeping the design system's tokens and components. Then screenshot to check."
    : "5. Change nothing on the canvas. End by offering to update the design to match (the user can say so, or run /compare with 'match')."
}`;
