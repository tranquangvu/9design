# Development

How the code is organized and how to work on it. Rules for changing it safely are in [AGENTS.md](../AGENTS.md); how it works at runtime is in [architecture.md](architecture.md).

## Commands

```bash
pnpm install
pnpm dev:companion   # companion with auto-restart (tsx watch)
pnpm dev:plugin      # plugin build in watch mode → apps/plugin/dist
pnpm check           # format check + lint + typecheck + tests: must pass before every commit
pnpm format          # Prettier on the whole repo
pnpm lint:fix        # ESLint with fixes
pnpm build           # plugin + bundled companion CLI
```

## Tooling

- **Prettier** (`.prettierrc.json`): two spaces, double quotes, trailing commas, 120 columns. Markdown, skills and the generated `themes.ts` are excluded (`.prettierignore`).
- **ESLint** (`eslint.config.js`, flat config): typescript-eslint, `react-hooks` for the UI, type-aware promise rules (`no-floating-promises`, `no-misused-promises`) on sources, kebab-case file and folder names, and the sandbox import rule (only type imports from `@9design/shared` in `apps/plugin/src/main`). Disable a rule only on one line, with `-- reason`.
- **EditorConfig** for editors without Prettier.

## Conventions

- TypeScript strict, ESM. Files and folders are kebab-case (`chat-log.tsx`); identifiers keep their usual case.
- Comments explain *why*: decisions, invariants, policy. Exported functions get JSDoc when the name doesn't say it all.
- Separate logical blocks with an empty line (guards, setup, work, result).
- Split a module when it holds several responsibilities; keep a stable entry point (`server.ts`, `html/convert.ts`) so imports don't churn.
- English everywhere. Conventional Commits (`feat(plugin): …`, `fix(companion): …`, `docs: …`, `test: …`, `chore: …`).

## Code map

- `packages/shared/src/`
  - `dsl.ts`: **the contract.** DSL node schemas, `UpdateProps`, and the plugin tool input schemas (`TOOL_INPUTS`). The companion turns them into the tool JSON schemas sent to Claude. The plugin UI validates tool inputs with them. The renderer implements them.
  - `constants.ts`: Zod-free values (`HEX_COLOR`, asset types, `iconAssetKey`). **The only runtime import allowed from the Figma sandbox**, via `@9design/shared/constants`.
  - `protocol.ts`: WebSocket message types (plugin ⇄ companion) and `PROTOCOL_VERSION`.
  - `design.ts`: design-system choices (style presets with preview metrics, fonts, radii and shadcn's `RADIUS_FACTORS` / `radiusPx`, icon libraries), `resolveColors` (base → brand color or accent → overrides), `brandColors`, `contrastIssues`, `parseDesignSystem`. `oklch.ts`: hex ⇄ OKLCH with gamut mapping, WCAG contrast. `fonts.ts`: the curated Google Fonts (kind, Vietnamese subset, weight range from fonts.google.com/metadata/fonts). Only add families that exist on Google Fonts (Figma ships them); removing one invalidates saved design systems that use it. `themes.ts`: shadcn theme colors as hex, **generated** by `scripts/gen-themes.ts` (do not edit by hand).
- `apps/companion/src/`
  - `tools.ts`: provider-neutral tool layer: descriptions, JSON schemas (`toolSpecs`), validated execution (`executeTool`).
  - `providers/`: `index.ts` (`Catalog`: status, model lists, key verification, default model; adapter and driver registries), `anthropic.ts`, `openai.ts` (OpenAI and OpenAI-compatible, Chat Completions), `gemini.ts` (Gen AI SDK). Every adapter runs the same loop: stream, validate and run tools, repeat.
  - `cli/`: `common.ts` (binary lookup, JSONL spawn, env scrubbing), `claude-code.ts` (`claude -p`, stream-json), `codex.ts` (`codex exec --json`).
  - `local-tools.ts`: tools that run in the companion (`render_html`, `plan_flow`, `plan_design`, `submit_review`, `load_skill`, `read_skill_file`, `remember`, `write_project_brief`).
  - `reference-platform.ts`: which designs a reference site shows (web or mobile) and whether the work is a mobile app (flow device, plan platform, prompt words); `browse_reference` opens only the sites that fit.
  - `reference-budget.ts`: the research budget for reference browsing (browser actions before a turn's first drawing).
  - `plan.ts`: plans for one screen (`plan_design` schema, plan briefs for the build and review prompts) and `writesCanvas`, the tools the approval gate refuses while a plan waits for the user (`PlanGate`, `server/plan-gate.ts`).
  - `flow.ts`: multi-page flows (plan validation, the per-page prompt, the flow guide); `FlowRunner` (`server/flow-runner.ts`) drives one turn per page and links the prototype at the end. Local tools get `callTool` to reach the canvas.
  - `devices.ts` (device screens: sizes, safe areas, system bars as fixed layers), `responsive.ts` (responsive groups: frames per breakpoint and their source, `/responsive sync`), `spend.ts` (turn costs, monthly ledger, budget), `edits.ts` (designer edit diffs), `kit.ts` (team kit in the file), `comments.ts` (Figma REST comments), `usability.ts` (personas), `illustrations.ts` (image models), `selftest.ts`, `eval.ts` (`9design eval`), `doctor.ts` (`9design doctor`, update check), `claude-plugin.ts` (`9design plugin`: the built-in skills as a Claude Code plugin), `version.ts` (the companion version, with package.json).
  - `export-code.ts`: HTML (from fromDsl) → clean HTML or a React component for `export_code`.
  - `cli/launcher.ts`: what to spawn for a CLI binary. On Windows npm writes a `.cmd` shim that Node will not spawn without a shell, and a shell would mangle arguments holding quotes or newlines, so the shim's own entry script is run with this Node instead.
  - `tokens-import.ts`: a design system that already lives in code (Tailwind v4 / shadcn CSS, W3C design tokens JSON) read into the project's (`import_tokens`); `tokens-export.ts`: the design system as files a codebase uses (`export_tokens`): Tailwind v4 CSS with both modes, W3C design tokens JSON, and a Code Connect file per component (node url from the project's Figma file key).
  - `brand.ts`: a brand from a website (SSRF-guarded `fetchText` of the page and stylesheets, never rendered).
  - `reference.ts` (page scripts in `reference-scripts.ts`): the reference browser behind `browse_reference` (the model looks at real UI on reference sites: open, click, scroll, back, read, watch; a screenshot plus an outline per action). `reference-proxy.ts`: the forward proxy that is its only way out (public addresses on port 443). `reference-cache.ts`: pages already seen, answered from disk without a browser (two weeks, checked against the allow list first). `reference-library.ts`: the catalog of the reference sites on the user's machine, its weekly background sync and the `search` action. `robots.ts`: robots.txt, honored by the sync and by the model's navigation.
  - `diagram.ts` (layered flow/sitemap layout → HTML + SVG), `chart.ts` (SVG charts with nice ticks).
  - `photo-rule.ts`: the user's "no stock photos" rule (`set_stock_photos`, per prompt or per project in `photos.json`); `render_html` refuses `data-photo` and stock-site images while it is off.
  - `photos.ts`: `<img data-photo>` → a photo from Unsplash / Pexels (the user's key), best aspect fit, 2× crop, credit in the layer name; Lorem Picsum placeholders without a key.
  - `review.ts`: design review ([docs/architecture.md](docs/architecture.md#design-review)): the `submit_review` schema, reviewer and fix prompts, and folding a submission into the running `Review` (the disposition is derived from open issues). `ReviewRunner` (`server/review-runner.ts`) runs the reviewer in a fresh, unsaved thread with read-only canvas tools (`TurnOptions.canvasTools`); the rubric is the built-in `skills/design-review` skill.
  - `design/`: the project's design system ([docs/design-system.md](docs/design-system.md)). `system.ts` (storage, Tailwind theme, apply payload, text styles, prompt section, style guide HTML), `kit.ts` (`ds-*` component classes per style), `components.ts` (the base component sheet and the kit → instance resolver), `mobile-kit.ts` (iOS and Material 3 classes and components for the Mobile app tab's platforms).
  - `html/`: HTML → DSL for `render_html` ([docs/html.md](docs/html.md)). `tailwind.ts` (Tailwind v4 compile), `browser.ts` (browser lookup, shared headless Chrome, locked-down page), `extract.ts` (page-side scripts as **strings**), `convert.ts` + `convert-items.ts` / `convert-text.ts` / `convert-visual.ts` / `convert-binder.ts` (box tree → auto-layout DSL, pure), `from-dsl.ts` (the inverse: selection DSL → HTML + Tailwind for editing), `css.ts` / `color.ts` (computed-value parsing).
  - `server.ts`: HTTP + WebSocket server on one port, origin filter, `/mcp` routing. `server/`: `connection.ts` (the `Connection` per plugin: pairing first, message routing, turns, tool round-trips), `pairing.ts` (`PairingGate`: pairing codes, one request at a time, tries, expiry, cooldown), `commands.ts` + `command-prompts.ts` (slash commands), `api-turn.ts` (API turns and compaction), `cli-turn.ts`, `flow-runner.ts`, `plan-gate.ts`, `review-runner.ts`, `design-system.ts` (`DesignSystems`, incl. `ensure`), `kit-sync.ts`, `edit-tracking.ts`, `workspace.ts` (workspace panel and settings messages), `tool-channel.ts`, `usability-test.ts`.
  - `mcp.ts`: stateless Streamable HTTP MCP endpoint (`POST /mcp`) exposing the canvas and local tools. Callers are CLI processes started by the companion (per-turn token, routed to the plugin that sent the prompt) or the user's own Claude Code terminal (pairing token, routed to the most recently focused plugin via `PluginHub`).
  - `assets.ts`: icon (Iconify) and image downloads with the SSRF guard.
  - `prompt.ts`: system prompt, `/init` and `/compact` prompts, per-turn context.
  - `sessions.ts`: neutral `log` + one native `Thread` per API model / per CLI, recaps for missed turns, migration of older files. `compaction.ts`: when a thread is nearly full (the limit for a context window), the summary request, how a compacted thread opens, and recognizing a provider's "too long" refusal.
  - `skills.ts` (roots, frontmatter incl. block scalars, per-project switches, `skillBriefing`, safe `readSkillFile`), `skill-install.ts` (GitHub/URL install: finds every SKILL.md, keeps text within a budget, writes `.source.json`), `memory.ts`, `config.ts` (keys per provider, default model), `secrets.ts` (keychain), `service.ts` (launchd), `browser-setup.ts` (the renderer download in the terminal), `pairing-display.ts` (where a pairing code is shown: the terminal, or a macOS dialog for the login item), `terminal.ts` (the welcome card, the pairing code card and log lines; plain text without a TTY or with `NO_COLOR`).
  - `skills/`: built-in skills (`<name>/SKILL.md`).
- `apps/plugin/src/`
  - `main/`: runs in Figma's sandbox. No DOM, no network. `render.ts` (DSL → new nodes), `update.ts` (edit existing nodes), `props.ts` (shared property application and sizing), `tokens.ts` (variables/styles), `serialize.ts` (nodes → DSL), `check.ts` (`check_design`: measured checks on the real layout), `motion.ts` (`prototype` reactions, Figma Motion `motion` tracks, `wire_states`; the Motion API is Beta, so guard it), `canvas.ts` (duplicate, texts, annotations, pages, versions, `figma://node` images, beside placement), `audit.ts` (`audit_design_system`), `componentize.ts`, `figjam.ts` (FigJam stickies and diagrams), `protomap.ts` (prototype map), `selftest.ts` (read-backs), `tools.ts`, `fonts.ts`. `code.ts` commits undo history at turn boundaries.
  - `ui/`: iframe UI: React 19 + Tailwind CSS v4 + shadcn/ui (**Base UI** flavor, `@base-ui/react`; no Radix). Owns the WebSocket and relays tool calls (plus downloaded assets) to `main`. `components/ui/` holds the shadcn components (compose with Base UI's `render` prop, not `asChild`), `index.css` maps shadcn's tokens onto Figma's theme variables (light/dark follows Figma, `dark:` = `.figma-dark`; placeholders use Figma's tertiary text, `--placeholder`), `panel.tsx` is the shared screen layout. `design-system.tsx` is the design-system panel (tracks unsaved changes against the saved system), `mobile-preview.tsx` its phone preview. `build.mjs` compiles Tailwind for the classes the UI uses and inlines everything into `dist/ui.html`.
  - `messages.ts`: UI ⇄ main message types.

## Provider notes

- Anthropic: adaptive thinking, `effort`, cache breakpoints, `eager_input_streaming`, server-side fallback.
- OpenAI: `reasoning_effort` (dropped automatically if rejected); screenshots go in an extra user image message (tool messages are text-only). OpenAI-compatible: no provider-specific params.
- Gemini: `parametersJsonSchema`; screenshots as multimodal `functionResponse.parts`.
- Compaction: the summary request runs on a copy of the transcript with the turn's own system prompt and tools (so it reads the provider's cache) and every tool call refused; the thread is then dropped whole and a new one starts from the summary.

## Testing

`pnpm test` runs vitest with `NINEDESIGN_HOME` pointed at a temp dir and the keychain disabled. `apps/companion/test/server.test.ts` drives the real server end to end: a fake plugin (WebSocket client) and a scripted Anthropic API (`mock-anthropic.ts`, set via `ANTHROPIC_BASE_URL`). To test a new behaviour, script the model's replies with `api.script(...)` and assert on `api.requests` and the messages the fake plugin receives. MCP tests use the official MCP SDK client against `/mcp`. OpenAI, OpenAI-compatible and Gemini are tested against scripted SSE servers (`mock-providers.ts`, via `OPENAI_BASE_URL`, the compatible base URL, and `NINEDESIGN_GEMINI_BASE_URL`). CLIs are tested with `test/fake-claude.mjs` and `test/fake-codex.mjs`, stand-ins that speak each CLI's JSON stream and call back into `/mcp` (selected with `NINEDESIGN_CLAUDE_BIN` / `NINEDESIGN_CODEX_BIN`). `vitest.config.ts` points both at missing files, so tests never run real CLIs. HTML conversion is unit-tested without a browser (`test/html.test.ts`); the end-to-end `render_html` tests use the local Chrome/Edge/Brave and are skipped when there is none. They run with `NINEDESIGN_HTML_FONTS=off` (no Google Fonts) and use no remote images. `9design convert page.html` prints the DSL for manual checks. `pnpm bench:convert` times HTML → DSL (cold start, per width, and the most a parallel conversion of a responsive group could save), so a change to `html/` can be measured instead of guessed at.

The canvas code (`apps/plugin/src/main`) runs in tests against a fake Figma, `apps/plugin/test/fake-figma.ts`: it models the node tree, the properties the renderer writes, plugin data, reactions, bound variables, styles and the async lookups. It does no layout and no text measurement, so tests assert what the code wrote, never a size Figma would compute (`renderer.test.ts` for render / get_selection / keeping a prototype across a replace, `canvas-tools.test.ts` for find_layers, update and prototype variables). Anything visual, and anything that depends on Figma's own layout, still needs a check in Figma desktop (`/selftest`).

The Figma renderer has no automated tests (it needs a Figma runtime). Verify renderer changes in Figma desktop.
