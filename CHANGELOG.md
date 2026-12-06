# Changelog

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
