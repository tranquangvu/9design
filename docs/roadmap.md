# Roadmap

## Phase 0: vertical slice ✅

- Monorepo: plugin, companion, shared schemas
- Pairing token + origin check. BYOK key verified and stored locally
- Streaming agent loop (Claude Opus 5.5, adaptive thinking, prompt caching, server-side fallback)
- Flat auto-layout DSL with in-place replace. Selection, screenshot and design-context tools
- Per-project sessions on disk, session list and resume

## Phase 1: quality and editing ✅

- Color tokens (`$name`) bound to local variables and paint styles. Text styles on text nodes. Bindings survive round trips
- Component instances with variant/text/boolean properties. Components listed by `get_design_context`
- Icon nodes (Iconify, downloaded and cached by the companion)
- Image nodes (https URLs fetched by the companion with an SSRF guard)
- `update` tool for in-place property edits and deletions
- `get_page_overview` tool
- Variants guidance (separate renders placed side by side), wrap support, skill-aware prompting

## Phase 2: Claude Code-style project tooling ✅

- Skills: built-in (`mobile-app`, `landing-page`, `dashboard`, `forms`) plus user and project `SKILL.md` folders, loaded on demand with `load_skill`
- Memory: `remember` tool and `/remember`, user and project scopes, shown in the system prompt and editable in the Project panel
- `/init` drafts `PROJECT.md` from the file. `/compact` summarizes into a new session. `/clear`, `/help`
- Project panel: brief, personal instructions, memories, skills

## Claude subscription support ✅

- MCP endpoint on the companion (`POST /mcp`, bearer token, origin/host checks) so users can drive 9design from their own Claude Code signed in with their Claude plan, without an API key
- The plugin's "Use my Claude subscription via Claude Code" mode with a copyable `claude mcp add` command, and MCP activity shown in the log
- Routing to the most recently focused file. `get_project_context` for brief, memory and skills

## Chat on your Claude plan ✅

- `claude-code` engine: the companion runs the user's own Claude Code headless (`claude -p`, stream-json) for chats in the plugin
- No built-in tools, strict MCP config, `dontAsk` permissions, per-turn MCP token routed to the prompting plugin
- Install and sign-in check (`claude auth status`), engine switch in the plugin and `9design engine`
- Sessions resume Claude Code's own session. `/init`, `/compact` and `/remember` work on both engines

## Any model, per prompt ✅

- Provider adapters: Anthropic, OpenAI, Gemini (official SDKs) and any OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq, Ollama, LM Studio, …)
- CLI providers: Claude Code and Codex on the user's own plan, locked to the 9design MCP tools
- Model picker per prompt, default model, model lists from each provider, custom model ids, Models panel with key verification
- Sessions with one native thread per model and recaps across models. Model-free `/compact`
- Gemini CLI deliberately left out (its terms forbid third-party use of its Google login)

## HTML → Figma ✅

- `render_html`: the model writes HTML + Tailwind v4, the companion lays it out in headless Chrome (the user's own Chrome/Edge/Brave, or `9design browser install`) and converts it to editable auto-layout DSL
- Flex, grid and block flow → auto layout; measured gaps, padding and hug/fill sizing; rich text spans; gradient text; Google Fonts loaded before measuring
- Locked-down page: CSP without scripts, request interception (document, Google Fonts, SSRF-guarded images only)
- Richer DSL for every model: gradients and image fills, fill lists, shadow lists and inner shadows, layer/background blur, per-corner radius, per-side and dashed strokes, negative gaps, absolute children, italic, decoration, text case, max lines, spans
- `9design convert` and `9design browser` for debugging
- `::before`/`::after` become real layers; rotation for absolutely positioned layers; CSS grids of rows and columns become Figma grid auto layout; a CSS variable named after a file token binds to it

## Design system setup ✅

- Design panel modelled on shadcn/ui's project builder: 8 styles, 7 base colors, 17 accents, 91 fonts, 7 radii on shadcn's scale, 5 icon libraries, default appearance (Light/Dark), Web and Mobile app tabs with live web and phone previews, an unsaved-changes status
- 91 curated Google Fonts (sans, serif, display, mono) with Vietnamese support recorded
- Custom brand color (OKLCH-generated primary, foreground, ring, charts, sidebar for light and dark), per-token overrides, WCAG contrast warnings
- Applying writes a `Theme` collection (Light/Dark color tokens, radius scale), text styles and a style guide page
- render_html compiles against the project's theme and a `ds-*` component kit per style; converted colors and type bind to the variables and text styles
- The system prompt carries the design system for every provider and for MCP clients
- Base components (Button, Badge, Input, Checkbox, Switch, Avatar, Kbd, Separator, Alert) as real component sets with variants and text properties; kit markup becomes instances; re-applying swaps instances to the new sets
- Tailwind spacing scale: `spacing/*` variables, snapping, gap/padding/radius bound to variables, border-box strokes
- Layout grid styles (`grid/desktop` 12 col, `grid/tablet` 8, `grid/mobile` 4, `grid/baseline` 8px) written with the system, on the Tailwind spacing scale; screens carry the grid for their width
- Every token named like its Tailwind class (colors, `spacing/4`, `rounded/md`, `text/sm`, `font-weight/medium`, `font/sans`, text styles `text-sm/font-medium`, effect styles `shadow/md`) with CSS variables as Dev Mode code syntax

## Editing selections ✅

- Prompts with a selection carry its HTML + Tailwind (`<selected_layers>`), produced by the canvas → HTML converter (`from-dsl.ts`); `get_selection` returns it too
- Edits: `update` for small changes, edited HTML through `render_html` + `replaceId` for restyles; the replacement keeps the layer's place, fill sizing, absolute position, width and name
- Lossless round trip (HTML → canvas → HTML → canvas), image URLs kept on read-back, quick suggestions for the selection in the plugin
- `get_selection` reports what the selected layers already do in the prototype (trigger, action, destination), and the prompt's selection block carries them, so a restyle keeps the wiring and "make this open the sheet instead" has something to go on

## Plugin UI on shadcn/ui ✅

- React 19 + Tailwind CSS v4 + shadcn/ui components on Base UI (no Radix), compiled and inlined by the build
- shadcn tokens mapped to Figma's theme variables, so the UI follows Figma's light/dark mode
- Icon toolbar with tooltips, Select-based session and model pickers, cards and badges for providers, quick suggestions for selections

## Skills from anywhere ✅

- Install Claude Code-format skills from a GitHub repository, folder or `SKILL.md` link (all projects or one project); every SKILL.md in a repo becomes a skill; text kept within a budget, binaries skipped, nothing executed
- Skills panel: on/off per project, update from source, remove; `/<skill>` in the chat applies one to the prompt (selection included); slash suggestions list skills
- `load_skill` explains how a skill applies in 9design and lists its files; `read_skill_file` reads references
- `9design plugin` packages the built-in skills as a Claude Code plugin (marketplace + plugin manifest, `skills/<name>/SKILL.md` with its references); Markdown only, `hooks:` stripped, no credentials in the folder

## Web and app platforms ✅

- Responsive web from one HTML at every breakpoint (`breakpoints`, also per flow)
- Device screens (iPhone, Android, iPad) with system bars, safe areas, fixed bars and prototype scrolling
- `mobile-app` (HIG, Material 3) and `responsive-web` skills; safe-area check
- Responsive groups redrawn in place, `/responsive sync`; platform navigation (push, slide, tabs, back, sheets, modals); app screens designed freely with their own shared `App/…` components; optional iOS and Material 3 kits

## Trust, verification, learning, team, distribution ✅

- Undo per AI turn; turn cost, monthly budget, routine model
- `/selftest` in Figma, QA checklist, `pnpm eval` with scores over time, `9design doctor`
- Learning from the designer's edits; repeated frames → components
- Team kit in the file, `/comments`, `/usability-test`
- Update checks, onboarding checklist, publishing and privacy docs
- Windows: the CLIs' npm `.cmd` shims are found and run as their own entry script (no shell, so arguments with quotes and newlines survive). Untested on Windows by the owner
- Plugin UI without Zod (445 KB of the bundle): the companion validates every tool input against the DSL schemas, so the UI only checks the tool name and that the input is an object
- Canvas code tested against a fake Figma (`apps/plugin/test/fake-figma.ts`): render, get_selection, update, find_layers, prototype variables and the prototype kept across a replace
- Generated illustrations; FigJam boards and diagrams; Figma Slides
- `import_tokens`: the design system a product already has in code (Tailwind v4 / shadcn CSS, W3C design tokens JSON) becomes the project's, in its own token names; the export round-trips back token for token
- Design system for a codebase (`export_tokens`, `/handoff`): Tailwind v4 `tokens.css` in both modes, W3C `tokens.json`, and a Code Connect file per component with its variants mapped to props. The files are written to the project's exports folder; copying them into a repository stays the user's move

## A whole product ✅

- Jobs: `/responsive`, `/states`, `/dark`, `/explore` (directions), built one per turn with review
- 25 component sets with interaction states (interactive components), `/audit` to bind drift to tokens
- `/handoff`: annotations, React/HTML export with theme.css, spec page, versions
- References: image attachments, `/brand <url>`; discovery and wireframe skills; flow diagrams and charts
- `/translate`, `/organize`, `/snapshot`; ux-writing, accessibility and presentation skills

## Motion ✅

- `prototype`: Smart Animate state changes and screen transitions, overlays, after-delay sequences, interactive components (change-to between variants), scrolling frames, starting points
- `motion`: Figma Motion timelines (Beta): keyframe tracks and animation styles
- Built-in `motion` skill; flow pages linked with Smart Animate
- Next: verify units and Motion value types in Figma

## Design review ✅

- `check_design`: measured checks on the real Figma layout (overflow, contrast, uneven cards, misaligned actions, unbalanced columns, occlusion, blurry/broken images, tap targets, spacing scale, type hierarchy, template tells); stragglers and unbalanced headings measured in Chrome
- Accessibility beyond contrast: findings marked `kind: "a11y"`, with reading order (layer order against the reading order), non-text contrast of a control's border and its icon (WCAG 1.4.11), icon-only controls to name, and inline links set apart by colour alone (1.4.1); `/a11y` runs the pass and leaves Dev Mode annotations
- Fresh-context reviewer with read-only tools and the `design-review` rubric (8 criteria 0-4, P0-P3, specificity, evidence), fix rounds with a verdict pass; per flow page; `/review`; Review switch
- Content-aware photos: `<img data-photo="…">` → Unsplash / Pexels (user keys), best aspect fit, 2× crop, photographer credit
- A second opinion from another vendor's model (`/second-opinion`), and every width of a responsive design reviewed in the same pass

## Whole apps and features ✅

- `plan_flow`: the agent plans every screen of an app, feature or flow (purpose, content, links) before drawing
- The companion builds every page, one turn each (any provider), into one Figma section, in one design language
- data-link → prototype connections and a flow starting point: Present clicks through the app
- Flow card in the plugin: progress, Stop/Continue, failed pages retried, click a page to show it

## Phase 3: distribution (in progress)

- ✅ API key in the OS keychain, with automatic migration and file fallback
- ✅ Bundled companion CLI (`dist/9design.mjs`) with `start`, `token`, `service install|uninstall` (macOS login item)
- ✅ `networkAccess` limited to `localhost:7777`, with a reasoning for review
- ✅ The companion on npm: `@9design/companion` (0.8.1), public (`npm i -g @9design/companion`, then `9design`)
- ✅ The landing site on Vercel (https://9design.vercel.app), with the privacy policy at /privacy
- ❌ Publish the plugin to Figma Community: submitted on 2026-12-05, not approved (Figma's AI guidelines turn down bring-your-own-key AI chat and plugins that expose an MCP server). The plugin is built from the repository and imported as a development plugin; the setup guide on the site says how
- ⬜ Signed/notarized standalone binaries (Node SEA or similar), Windows/Linux autostart
- ⬜ Tray icon with status and quick actions

## Project examples ✅

- `/example [name]` and `save_example` keep an approved design as the HTML + Tailwind that would draw it again (`projects/<id>/examples/<name>.md`, editable by hand)
- The system prompt lists names, titles and notes; `load_example` hands one over in full, so later designs of the same kind follow the project's own language instead of the model's taste

## Next

- What is left is distribution: the ⬜ items of [Phase 3](#phase-3-distribution-in-progress). Nothing else is planned yet.

## Known limitations

- **Progressive rendering is not worth it** (measured with `pnpm bench:convert`): converting a five-section landing page takes ~60 ms per width once Chrome is up, and the cold start (~500 ms) is already paid while the model thinks (`BrowserPool.warm`). Drawing nodes while the render input still streams would hide tens of milliseconds, against a streaming JSON parser, partial-render semantics in the plugin and a protocol change. A design turn's wall clock is model tokens, not conversion.
- **Codex starts a process per prompt**, unlike Claude Code, which stays warm between the turns of a chat. `codex exec` is one-shot by design, and OpenAI's own `@openai/codex-sdk` (0.173.0) — whose `Thread` looks like consecutive turns — spawns `codex exec --experimental-json … resume <thread>` on every `run()`, so it keeps no process either. `codex app-server` exists but its JSON-RPC protocol is neither public nor stable, and the CLI policy (AGENTS.md) is to run the user's binary with public flags only. Revisit when Codex ships a documented long-lived interface.

- Only one running turn per plugin connection.
- `fill` on the primary axis of a `hug` parent depends on Figma's resolution behaviour. Such cases surface as warnings.
- Image fetching does not prevent DNS rebinding between the address check and the request.
- `9design service install` run from `pnpm dev:companion` records the dev (tsx) command line. Run it from the built bundle instead.
