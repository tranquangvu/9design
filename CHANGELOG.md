# Changelog

## 0.8.1 (2026-12-08)

- **Fewer tokens per turn.** An unchanged selection is not sent again, `load_skill` does not repeat a skill already loaded, and long tool results (`get_selection`, `render` ids, `check_design` findings, render warnings) are capped. Claude Code and Codex keep one system prompt for every project, so their cache holds; the workspace goes into the conversation and again only when it changes. OpenAI requests carry a prompt cache key.
- **A lighter review.** The automatic review runs once, only after a new design (not after edits or the design system rebuilding its own sheets), with a slim reviewer prompt.
- **Faster layout and canvas tools.** Google Fonts are cached by the companion, breakpoints are laid out in parallel, images download once and the cache stays bounded. Designer edits are read only from the frames that changed. The plugin scans the document once per tool, caches library lookups, swaps components with `getInstancesAsync` and reuses drawn SVGs.
- **Shared rows keep their icons and layout.** A `flex-1` label fills its row instead of turning into a different gap on every row, each instance keeps its own icon, and an existing shared component is reused only while the copies keep its layout. Settings lists and other repeated rows are no longer drawn twice.
- **Smaller references.** Reference screenshots are at most 800 px wide, and research uses at most 10 browser actions.

## 0.8.0 (2026-12-08)

- **The design system is chosen for the product.** There is no neutral default: the model picks every part (style, base and brand color, fonts, icons, radius, light or dark) for the product from the curated lists, the plan shows it with the reason, and a new screen without one is refused until it is set.
- **Graphics need no design system.** Banners and ads, posters, social posts, thumbnails, app store images, illustrations, logos, invitations, cards and other one-off pieces (`render_html` `kind: "graphic"`) get a palette chosen for the piece, with fonts from the curated list. In a project with a design system, they follow it.
- **`/init` asks in an empty file.** Up to five questions (product, audience, platform, brand materials, look), any of which can be skipped. It sets the design system when the answers describe the look; otherwise the brief comes with a **Choose a design system** button.
- **A clearer empty chat.** One next step: **Set up your product** (`/init`), or choose the design system.
- **Applying a design system no longer freezes Figma.** Component properties are bound in under two seconds instead of about ten on the kit. **Save & apply** returns to the chat while it runs, and a prompt sent meanwhile waits for it.
- **Fixes.** Instances and new components keep their bound paint opacities (a `$destructive/10` button no longer turns solid red); `/init` through Claude Code no longer takes the companion down; the New chat item has a plus icon.

## 0.7.0 (2026-12-07)

- **No stock photos when you say so.** A prompt like "don't use Unsplash, draw the images" turns stock photos off for that prompt (or the whole project when you ask), and the companion refuses any photo or stock-site image while it is off, so the agent draws the imagery instead.
- **Start a project from your materials.** A new file opens on the chat instead of the design-system step: describe the product and attach a brand guide (PDF or images), a brief (Word or PDF) or tokens, and 9design reads them, sets the design system up with the guide's exact colors, fonts and radius, records its rules in the project brief, then designs. "Choose design system" opens the panel as before.
- **PDF attachments.** PDFs are read as page images (legible small print, up to 8 images per message) plus their text when they have any.
- **Word attachments.** `.docx` briefs, requirements and meeting notes are read as Markdown text: headings, lists and tables included (images inside them are not sent; attach a PDF export for those).
- Update notices suggest `npm i -g @9design/companion@latest --prefer-online`, which a stale npm cache cannot trip up.
- **A planned site keeps its brand.** When a flow is planned before the design system is set up, its first page now sets it up from your brief and attachments (exact colors, fonts, radius, dark or light) instead of falling back to the neutral light default.
- **Attached files in the chat.** A prompt's files show under its text as chips with an icon for their type (PDF, document, image, sheet, code).
- **Fixes.** The kit's icons (alerts, toasts, accordions, the default icon components) have their real names in Tabler, Hugeicons, Phosphor and Remix, so they no longer turn into placeholders there; a file on Figma's Free plan says plainly that its Theme collection keeps one mode; a design-system warning repeated by several components is shown once.

## 0.6.1 (2026-12-06)

- **Reviews finish the job.** A review that still has a P0 or P1 open after its last round gets one more fix round, and a review card with issues left has a **Fix remaining issues** button that runs another fix round on them.
- **Flows are reviewed whole.** Every screen of a flow is reviewed (in groups of three), and a reviewer never reports a screen of the same request that is outside its batch as missing.

## 0.6.0 (2026-12-06)

- **First-run onboarding.** Once per computer: a model (required), then photo keys and the Figma token (optional). A design that got placeholder photos says so once, with a button to set up photos.
- **Design system panel.** Web and Mobile app tabs, a richer web preview and a phone preview at real proportions, each with a light / dark switch. Radius follows shadcn's scale and shows in px; colors and fonts are explained; "Default appearance". The footer shows unsaved changes, and the save buttons wait for one.
- **App screens with their own look.** App screens are designed freely from the design system's colors, fonts and radius, with shared `App/…` components; the web kit stays on web pages, and the iOS and Material 3 kits are an optional starting point.
- **Illustrations from the prompt's own model.** OpenAI and Gemini API models generate them with their image model; every other model draws editable vector illustrations. New `illustration` skill.
- **Calmer designs.** Layout grid styles are created hidden; gradients are used sparingly and checked by `check_design` and the review.
- **Fixes.** Images in draft previews; a design that is one shared block keeps working after it becomes a component; prototype variables and variant sets inside a render's root (found by `/selftest`); a conditional action Figma's Starter plan refuses no longer drops the layer's other interactions.
- Skill folders are shown as `~/.9design/…`; dimmer placeholder text.

## 0.5.0 (2026-12-05, first public release)

- **Pairing by code.** The plugin asks for the code the companion shows in its terminal; no token to copy.
- **The file's own design system wins.** Files with variables, styles or components are designed with them; files with screens but no system get one learned from those screens. Team libraries: library variables, components and styles (`lib:<key>`), with every library component when a Figma token is set.
- **The file's own conventions.** Spacing, radius and font sizes bind to the file's number variables, screens take its layout grid styles.
- **Flows on their own pages**, reviewed in two rounds, and a recap at the end of every job.
- **Faster turns.** Claude Code stays warm between prompts; the renderer starts while the model thinks.
- **Models.** Claude Code model aliases that follow new models; with an Anthropic key, the live model list.
- **Renderer without Chrome.** Chrome Headless Shell is downloaded when the computer has no Chrome.
- **Lower token use.** Shorter tool schemas, no DSL in selections unless asked, fewer review rounds.
