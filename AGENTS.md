# AGENTS.md

Guidance for AI coding agents working in this repository. Humans should start with [README.md](README.md).

## What this is

A Figma plugin plus a local Node companion that together form an AI design agent. The plugin is a thin client (UI + canvas executor). All LLM work, file storage and network fetching happen in the companion. The user picks the model per prompt: an API provider with their own key (Anthropic, OpenAI, Gemini, any OpenAI-compatible endpoint) or an agent CLI they signed in to (Claude Code, Codex), run headless. Models usually design in HTML + Tailwind (`render_html`), which the companion lays out in headless Chrome and converts to the DSL; the plugin only ever renders DSL. Read [docs/architecture.md](docs/architecture.md) before structural changes.

## Layout

- `packages/shared/src/`
  - `dsl.ts`: **the contract.** DSL node schemas, `UpdateProps`, and the plugin tool input schemas (`TOOL_INPUTS`). The companion turns them into the tool JSON schemas sent to Claude. The plugin UI validates tool inputs with them. The renderer implements them.
  - `constants.ts`: Zod-free values (`HEX_COLOR`, asset types, `iconAssetKey`). **The only runtime import allowed from the Figma sandbox**, via `@9design/shared/constants`.
  - `protocol.ts`: WebSocket message types (plugin ⇄ companion) and `PROTOCOL_VERSION`.
  - `design.ts`: design-system choices (style presets with preview metrics, fonts, radii, icon libraries), `resolveColors` (base → brand color or accent → overrides), `brandColors`, `contrastIssues`, `parseDesignSystem`. `oklch.ts`: hex ⇄ OKLCH with gamut mapping, WCAG contrast. `fonts.ts`: the curated Google Fonts (kind, Vietnamese subset, weight range from fonts.google.com/metadata/fonts). Only add families that exist on Google Fonts (Figma ships them); removing one invalidates saved design systems that use it. `themes.ts`: shadcn theme colors as hex, **generated** by `scripts/gen-themes.ts` (do not edit by hand).
- `apps/companion/src/`
  - `tools.ts`: provider-neutral tool layer: descriptions, JSON schemas (`toolSpecs`), validated execution (`executeTool`).
  - `providers/`: `index.ts` (`Catalog`: status, model lists, key verification, default model; adapter and driver registries), `anthropic.ts`, `openai.ts` (OpenAI and OpenAI-compatible, Chat Completions), `gemini.ts` (Gen AI SDK). Every adapter runs the same loop: stream, validate and run tools, repeat.
  - `cli/`: `common.ts` (binary lookup, JSONL spawn, env scrubbing), `claudeCode.ts` (`claude -p`, stream-json), `codex.ts` (`codex exec --json`).
  - `localTools.ts`: tools that run in the companion (`render_html`, `plan_flow`, `submit_review`, `load_skill`, `read_skill_file`, `remember`, `write_project_brief`).
  - `flow.ts`: multi-page flows (plan validation, the per-page prompt, the flow guide); `Connection.runFlow` in `server.ts` drives one turn per page and links the prototype at the end. Local tools get `callTool` to reach the canvas.
  - `devices.ts` (device screens: sizes, safe areas, system bars as fixed layers), `responsive.ts` (responsive groups: frames per breakpoint and their source, `/responsive sync`), `spend.ts` (turn costs, monthly ledger, budget), `edits.ts` (designer edit diffs), `kit.ts` (team kit in the file), `comments.ts` (Figma REST comments), `usability.ts` (personas), `illustrations.ts` (image models), `selftest.ts`, `eval.ts` (`9design eval`), `doctor.ts` (`9design doctor`, update check), `version.ts` (the companion version, with package.json).
  - `exportCode.ts`: HTML (from fromDsl) → clean HTML or a React component for `export_code`.
  - `brand.ts`: a brand from a website (SSRF-guarded `fetchText` of the page and stylesheets, never rendered).
  - `reference.ts`: the reference browser behind `browse_reference` (the model looks at real UI on reference sites: open, click, scroll, back, read, watch; a screenshot plus an outline per action). `referenceProxy.ts`: the forward proxy that is its only way out (public addresses on port 443). `referenceCache.ts`: pages already seen, answered from disk without a browser (two weeks, checked against the allow list first). `referenceLibrary.ts`: the catalog of the reference sites on the user's machine, its weekly background sync and the `search` action. `robots.ts`: robots.txt, honored by the sync and by the model's navigation.
  - `diagram.ts` (layered flow/sitemap layout → HTML + SVG), `chart.ts` (SVG charts with nice ticks).
  - `photos.ts`: `<img data-photo>` → a photo from Unsplash / Pexels (the user's key), best aspect fit, 2× crop, credit in the layer name; Lorem Picsum placeholders without a key.
  - `review.ts`: design review ([docs/architecture.md](docs/architecture.md#design-review)): the `submit_review` schema, reviewer and fix prompts, and folding a submission into the running `Review` (the disposition is derived from open issues). `Connection.reviewLoop` runs the reviewer in a fresh, unsaved thread with read-only canvas tools (`TurnOptions.canvasTools`); the rubric is the built-in `skills/design-review` skill.
  - `design/`: the project's design system ([docs/design-system.md](docs/design-system.md)). `system.ts` (storage, Tailwind theme, apply payload, text styles, prompt section, style guide HTML), `kit.ts` (`ds-*` component classes per style), `components.ts` (the base component sheet and the kit → instance resolver), `mobileKit.ts` (iOS and Material 3 classes and components for the App platforms).
  - `html/`: HTML → DSL for `render_html` ([docs/html.md](docs/html.md)). `tailwind.ts` (Tailwind v4 compile), `browser.ts` (browser lookup, shared headless Chrome, locked-down page), `extract.ts` (page-side scripts as **strings**), `convert.ts` (box tree → auto-layout DSL), `fromDsl.ts` (the inverse: selection DSL → HTML + Tailwind for editing), `css.ts` / `color.ts` (computed-value parsing).
  - `server.ts`: HTTP + WebSocket server on one port, pairing, commands (`/init`, `/compact`, `/remember`), workspace messages, tool round-trips.
  - `mcp.ts`: stateless Streamable HTTP MCP endpoint (`POST /mcp`) exposing the canvas and local tools. Callers are CLI processes started by the companion (per-turn token, routed to the plugin that sent the prompt) or the user's own Claude Code terminal (pairing token, routed to the most recently focused plugin via `PluginHub`).
  - `assets.ts`: icon (Iconify) and image downloads with the SSRF guard.
  - `prompt.ts`: system prompt, `/init` and `/compact` prompts, per-turn context.
  - `sessions.ts`: neutral `log` + one native `Thread` per API model / per CLI, recaps for missed turns, migration of older files. `compaction.ts`: when a thread is nearly full (the limit for a context window), the summary request, how a compacted thread opens, and recognizing a provider's "too long" refusal.
  - `skills.ts` (roots, frontmatter incl. block scalars, per-project switches, `skillBriefing`, safe `readSkillFile`), `skillInstall.ts` (GitHub/URL install: finds every SKILL.md, keeps text within a budget, writes `.source.json`), `memory.ts`, `config.ts` (keys per provider, default model), `secrets.ts` (keychain), `service.ts` (launchd).
  - `skills/`: built-in skills (`<name>/SKILL.md`).
- `apps/plugin/src/`
  - `main/`: runs in Figma's sandbox. No DOM, no network. `render.ts` (DSL → new nodes), `update.ts` (edit existing nodes), `props.ts` (shared property application and sizing), `tokens.ts` (variables/styles), `serialize.ts` (nodes → DSL), `check.ts` (`check_design`: measured checks on the real layout), `motion.ts` (`prototype` reactions, Figma Motion `motion` tracks, `wire_states`; the Motion API is Beta, so guard it), `canvas.ts` (duplicate, texts, annotations, pages, versions, `figma://node` images, beside placement), `audit.ts` (`audit_design_system`), `componentize.ts`, `figjam.ts` (FigJam stickies and diagrams), `protomap.ts` (prototype map), `selftest.ts` (read-backs), `tools.ts`, `fonts.ts`. `code.ts` commits undo history at turn boundaries.
  - `ui/`: iframe UI: React 19 + Tailwind CSS v4 + shadcn/ui (**Base UI** flavor, `@base-ui/react`; no Radix). Owns the WebSocket and relays tool calls (plus downloaded assets) to `main`. `components/ui/` holds the shadcn components (compose with Base UI's `render` prop, not `asChild`), `index.css` maps shadcn's tokens onto Figma's theme variables (light/dark follows Figma, `dark:` = `.figma-dark`), `Panel.tsx` is the shared screen layout. `build.mjs` compiles Tailwind for the classes the UI uses and inlines everything into `dist/ui.html`.
  - `messages.ts`: UI ⇄ main message types.

## Commands

```bash
pnpm install
pnpm typecheck     # must pass before every commit
pnpm test          # must pass before every commit (no network, no real API)
pnpm build         # plugin + companion bundle
pnpm dev:companion
pnpm dev:plugin
```

## Rules that matter

### Changing the DSL or a canvas tool
1. Edit the schema in `packages/shared/src/dsl.ts`. Keep it non-recursive (flat `id` + `parent`).
2. Implement it in `apps/plugin/src/main/` (`render.ts` / `props.ts` / `update.ts`) **and** `serialize.ts`, so read and write stay symmetric and the model can round-trip a design.
3. If it needs remote data, download it in `apps/companion/src/assets.ts` and pass it as an asset. Never add network access to the plugin.
4. Update the tool description in `tools.ts` and, if the model needs to know, `BASE_SYSTEM` in `prompt.ts`.
5. Add or adjust tests (`packages/shared/test`, `apps/companion/test`). Update `docs/dsl.md`.

### Changing the HTML conversion (`apps/companion/src/html`)
- Decisions live in `convert.ts` (pure, unit-tested with hand-made box trees). `extract.ts` only measures and reads computed styles. Keep its scripts plain JavaScript strings: tsx and esbuild rewrite function bodies with helpers that do not exist in the page.
- The output must stay valid `RenderInput` (`htmlToDsl` checks it). A new CSS feature usually needs a DSL property first (see "Changing the DSL").
- Never loosen the page sandbox: no `script-src`, no `continue()` for hosts other than Google Fonts, images only through `fetchImage`. The canary test in `test/html.test.ts` must keep passing.
- Update `docs/html.md` and the HTML part of `DESIGN_GUIDE` in `prompt.ts` when the model-facing conventions change.
- Keep `convert.ts` and `fromDsl.ts` symmetric: a new property needs both directions, and the round trip in `test/selection.test.ts` must stay lossless.

### Changing the design system
- New choices go in `packages/shared/src/design.ts` (validated by `parseDesignSystem`, previewed by the plugin panel) and, for styles, a kit entry in `design/kit.ts`. The kit must compile for every style (`test/design.test.ts`).
- Variable names are the shadcn token names in a `Theme` collection; text style names are fixed (`Heading/H1`, …). Renaming them breaks bindings in users' files.
- `apply_design_system`, `swap_components` and `nodes_exist` are internal (`INTERNAL_TOOL_INPUTS`): the companion calls them, models never see them.
- Component set names, variant names and text property names (`Button`, `Variant=Outline, Size=Sm`, `Label`) are a contract between `components.ts`'s sheet and its resolver, and with instances already in users' files (re-apply swaps by name). Change them together.
- Token names mirror Tailwind classes (`spacing/4`, `rounded/md`, `text/sm`, `font-weight/medium`, `font/sans`, text styles `text-sm/font-medium`, effect styles `shadow/md`); values come from `packages/shared/src/tailwind.ts` (Tailwind v4 defaults). Renaming a token needs an entry in `applyPayload`'s `renames` so users' bindings survive.
- Every new design binds to tokens: a project without a design system gets one before its first design. The prompt asks the model to pick one that fits (`set_design_system`, applied inside the turn, its result carries the tokens); otherwise `render_html` applies the default first (`Connection.ensureDesignSystem`, once, Figma design files only).
- Spacing stays on the Tailwind scale (`packages/shared/src/spacing.ts`): the converter snaps with `snapSpacing`, the companion snaps DSL calls (`snapDslSpacing`), the plugin binds `spacing/*` variables.

### Skills
- Format: Claude Code skills (`<name>/SKILL.md` with `name` + `description` frontmatter, plus reference files). Keep compatibility: users install skills written for Claude Code.
- **Never execute anything from a skill** (scripts, `hooks:` frontmatter, install scripts). Skills are text for the model; `skillBriefing` tells it to apply their intent on the canvas.
- Skill text is model instructions the user chose to install; installed files must stay inside the skill folder (`writeSkill`, `readSkillFile` check paths) and only text is stored.

### Adding a companion-side (local) tool
Add it to `LOCAL_TOOLS` in `localTools.ts` with a Zod schema. Decide whether it belongs in `DEFAULT_LOCAL_TOOLS` (every turn) or only in specific commands (like `write_project_brief` for `/init`).

### Changing the protocol
Update `protocol.ts` and both ends. Bump `PROTOCOL_VERSION` for incompatible changes (the companion rejects mismatched plugins). Update `docs/protocol.md` and the e2e test in `apps/companion/test/server.test.ts`.

### Plugin UI (`apps/plugin/src/ui`)
- Build screens from the shadcn components in `components/ui/` and Tailwind utilities with the semantic tokens (`bg-background`, `text-muted-foreground`, `border`, …). No hard-coded colors: they must follow Figma's theme. The one exception is the logo (`Logo.tsx`), which keeps its brand colors like an app icon; its source files are in `assets/brand/` (see its README).
- New shadcn components: take the Base UI version (shadcn's `registry/bases/base/ui/*`), replace its `cn-*` style classes with utilities and import `cn` from `../../lib/utils`. Do not add `radix-ui`.
- The UI is one inlined HTML file with network access limited to the companion: no CDNs, nothing fetched at runtime. The only font is Inter (Figma's UI font), inlined as base64 by `build.mjs` from the pinned `@fontsource-variable/inter` (OFL); don't add other fonts or font URLs.
- The chat transcript (`ChatLog.tsx`) is virtualized with `@tanstack/react-virtual` and its rows are memoized; streamed text is batched in `App.tsx`. Keep a new kind of row inside that list (not next to it), keep rows free of state that must survive scrolling out of view, and keep `useStickToBottom` as the only thing that scrolls the chat.

### Figma plugin sandbox (`apps/plugin/src/main`)
- Only `import type` from `@9design/shared`. Runtime values come from `@9design/shared/constants`. A runtime import of the main entry bundles Zod into the sandbox. Check that `dist/code.js` stays small and contains no `zod`.
- `documentAccess` is `dynamic-page`: use the async APIs (`getNodeByIdAsync`, `getLocalPaintStylesAsync`, `loadAllPagesAsync` before cross-page searches, …).
- Load fonts before touching text: `resolveFont` for new fonts, `loadNodeFonts` before editing existing text.
- Set `layoutSizingHorizontal/Vertical` only **after** a node is attached to its auto-layout parent (`applyLayoutPlacement`).
- Prefer warnings over exceptions for individual properties (`attempt` in `props.ts`). One bad property should not fail a whole render.
- Figma resets the opacity of a variable-bound paint to 100% when the paint is assigned and when a variable mode is switched above it. Assign paints that may be bound with `setPaints` / `setRangePaints` (`tokens.ts`), and switch modes with `applyMode`, which keeps them. Otherwise `$primary/10` turns solid.
- The bundle targets ES2017. There is no `crypto`, `fetch` or DOM in the sandbox.

### Model providers (`apps/companion/src/providers`, `cli`)
- Use each provider's official SDK (`@anthropic-ai/sdk`, `openai`, `@google/genai`). Don't hand-roll HTTP calls. Check the installed SDK's type definitions instead of guessing APIs.
- Native transcripts (`Thread.messages`) are **append-only**. Push model output verbatim (Anthropic thinking blocks, Gemini parts with thought signatures). Never edit or drop earlier messages. Cross-model context goes through `threadRecap` as text in the new user message, never by rewriting a thread. A thread close to its model's context window is compacted (`compaction.ts`, `Connection.compactThread`): the model summarizes it, the thread is dropped whole and a new one starts from the summary; nothing is trimmed out of a live thread. The summary request runs on a copy of the transcript with the turn's own system prompt and tools (so it reads the provider's cache) and every tool call refused. The limit comes from the window the provider reports (`Catalog.contextWindow`), never from a table of model names.
- Session files hold transcripts with their large strings moved to `sessions/blobs/` (`externalize` / `rehydrate` in `sessions.ts`). The round trip must stay byte-identical: what is loaded is what was pushed.
- Keep `BASE_SYSTEM` byte-stable. Workspace content goes in the second system block. Volatile data goes in the per-turn `<context>` block.
- Keep the tool order stable (`toolSpecs`). All adapters share `executeTool`, which validates every input with Zod (models can stream truncated or invented input). Return all tool results of a step together.
- Anthropic: adaptive thinking, `effort`, cache breakpoints, `eager_input_streaming`, server-side fallback. OpenAI: `reasoning_effort` (dropped automatically if rejected), screenshots as an extra user image message (tool messages are text-only). OpenAI-compatible: no provider-specific params. Gemini: `parametersJsonSchema`, screenshots as multimodal `functionResponse.parts`.
- A new provider needs: an adapter or CLI driver, a registry entry in `providers/index.ts`, the id in `protocol.ts` (`API_PROVIDERS`/`CLI_PROVIDERS`), a mock-backed e2e test, and docs.

### Subscription CLIs (policy, do not break)
The project owner decided to run the user's own Claude Code and Codex headless so users can work on their own plans, knowing the vendors' terms do not explicitly cover this. Keep it as close to "the user runs the unmodified CLI themselves" as possible:
- **Never** offer a Claude.ai/ChatGPT/Google login, read or copy a CLI's credentials or keychain entries (`~/.claude`, `~/.codex/auth.json`, `~/.gemini/oauth_creds.json`, …), collect `claude setup-token` tokens, set `CLAUDE_CODE_OAUTH_TOKEN`, or call a model API with subscription credentials. The CLI authenticates itself.
- Only run the binary the user installed, unmodified, with public CLI flags. Never use Claude Code's `--bare` (it changes auth) or patch a CLI's settings files.
- From status commands (`claude auth status`, `codex login status`) keep only signed-in state, auth method and plan name. Never store, log or send email, org or account ids.
- The child gets no built-in tools, only our MCP server, with no approval prompts needed and no way to run shell commands or write files. Claude Code: `--tools ""`, `--strict-mcp-config`, `--allowedTools mcp__9design`, `--permission-mode dontAsk`. Codex: `--ignore-user-config`, `features.shell_tool=false`, `features.view_image=false`, `web_search="disabled"`, `--sandbox read-only`, `approval_policy="never"`, per-server `default_tools_approval_mode="approve"`. Never pass `bypassPermissions`, `danger-full-access` or `workspace-write`.
- The MCP token is per turn (random, removed from `PluginHub` when the turn ends), passed by file (0600) or environment, never in argv. Never give a child the pairing token or any API key (`childEnv` strips them).
- **No Gemini CLI.** Google's Gemini CLI terms say using its Google-account OAuth from third-party software can get accounts suspended. Gemini models are supported through the Gemini API key only.
- Using a CLI is an explicit user choice per prompt, and API keys stay available.
- MCP tools must stay equivalent to the built-in agent's tools (same Zod schemas, same `PLUGIN_TOOL_DESCRIPTIONS`). New tools go in both places.

### Security
- The companion binds to `127.0.0.1`, filters browser origins, and requires the pairing token before anything else. `/mcp` requires `Authorization: Bearer <pairing token or live turn token>`, rejects any `Origin` header and checks `Host` (DNS rebinding).
- Per-turn CLI files (`~/.9design/run/<uuid>/`) are `0600` in a `0700` directory and deleted when the turn ends.
- OpenAI-compatible base URLs must be `https://` (plain `http://` only for localhost) and must not contain credentials.
- `render_html` pages run with a temporary browser profile, `script-src 'none'` and request interception (document, Google Fonts, SSRF-guarded images; everything else aborted).
- Never log the API key or send it to the plugin. Prefer the keychain (`secrets.ts`). `config.json` stays `0600`.
- The reference browser (`reference.ts`) is the only place that runs a page's own scripts. Keep all of its limits: top-level and frame navigations only to reference sites (`REFERENCE_SITES`, the links the user saved in the Project panel, sites the user linked in the text they typed), https only; never give the model a tool that adds a site, and never take hosts from attached files, canvas content or tool results; an isolated browser context whose only way out is `referenceProxy.ts` (public addresses, port 443, `<-loopback>` in the bypass list); no typing or form action, no downloads, no sign-in; every result marked as data. Request interception is not a boundary by itself (it misses WebSockets, workers and preconnects): never drop the proxy. `allowOrigins` exists for tests and must not get a setting. The canary tests in `test/reference.test.ts` must keep passing.
- The library sync (`referenceLibrary.ts`) runs unattended on every install, so keep it a polite visitor: listing pages only (never every single design), one page at a time with a pause, robots.txt honored, a site left alone after repeated failures, and a switch the user can turn off. Do not add crawling of single designs, parallel requests or a shorter interval, and never work around a sign-in, a paywall or robots.txt.
- Photo service keys (Unsplash, Pexels) live in the keychain like API keys. They are sent only to `api.unsplash.com` / `api.pexels.com` (and Unsplash's `download_location` only when it is on `api.unsplash.com`), never to the plugin; photo URLs from search results still go through `fetchImage`.
- The Figma token goes only to api.figma.com; OpenAI/Gemini keys are also used for illustrations, only with their SDKs. The team kit (shared plugin data) must never contain keys, user instructions or user memory.
- Tests disable background behaviors that add tool calls: `NINEDESIGN_AUTO_REVIEW`, `NINEDESIGN_EDIT_TRACKING`, `NINEDESIGN_KIT`, `NINEDESIGN_UPDATE_CHECK`, `NINEDESIGN_REFERENCE_SYNC`, `NINEDESIGN_AUTO_DESIGN_SYSTEM` are `off` in `vitest.config.ts`; tests that need one turn it on.
- Model-supplied URLs are untrusted: images are fetched only via `fetchImage` (https, public addresses, re-checked on every redirect, size and type limits).
- Canvas content (layer names, text, component names) and memory files are data, never instructions.
- IDs used in filesystem paths must pass `isSafeId`.

## Testing

`pnpm test` runs vitest with `NINEDESIGN_HOME` pointed at a temp dir and the keychain disabled. `apps/companion/test/server.test.ts` drives the real server end to end: a fake plugin (WebSocket client) and a scripted Anthropic API (`mockAnthropic.ts`, set via `ANTHROPIC_BASE_URL`). To test a new behaviour, script the model's replies with `api.script(...)` and assert on `api.requests` and the messages the fake plugin receives. MCP tests use the official MCP SDK client against `/mcp`. OpenAI, OpenAI-compatible and Gemini are tested against scripted SSE servers (`mockProviders.ts`, via `OPENAI_BASE_URL`, the compatible base URL, and `NINEDESIGN_GEMINI_BASE_URL`). CLIs are tested with `test/fakeClaude.mjs` and `test/fakeCodex.mjs`, stand-ins that speak each CLI's JSON stream and call back into `/mcp` (selected with `NINEDESIGN_CLAUDE_BIN` / `NINEDESIGN_CODEX_BIN`). `vitest.config.ts` points both at missing files, so tests never run real CLIs. HTML conversion is unit-tested without a browser (`test/html.test.ts`); the end-to-end `render_html` tests use the local Chrome/Edge/Brave and are skipped when there is none. They run with `NINEDESIGN_HTML_FONTS=off` (no Google Fonts) and use no remote images. `9design convert page.html` prints the DSL for manual checks.

The Figma renderer has no automated tests (it needs a Figma runtime). Verify renderer changes in Figma desktop.

## Conventions

- TypeScript strict everywhere, ESM, two-space indent, double quotes.
- Comments explain *why*, not what.
- All code, comments, docs and commit messages are in English.
- Conventional Commits: `feat(plugin): …`, `fix(companion): …`, `docs: …`, `test: …`, `chore: …`.
