# Roadmap

## Phase 0: vertical slice ✅

- Monorepo: plugin, companion, shared schemas
- Pairing token + origin check, BYOK key verified and stored locally
- Streaming agent loop (Claude Opus 5.5, adaptive thinking, prompt caching, server-side fallback)
- Tools: `render`, `get_selection`, `screenshot`, `get_design_context`
- Flat auto-layout DSL with in-place replace
- Per-project sessions on disk, session list and resume in the UI
- Optional `INSTRUCTIONS.md` / `PROJECT.md`

## Phase 1: quality and editing

- Bind to the file's paint/text styles and variables instead of raw hex values
- Insert component instances (`createInstance`) from the file's library
- Images: `image` node type (Unsplash search or user-provided URLs)
- Icon library lookup (Iconify / Lucide) instead of model-written SVG
- Granular `patch` tool (change properties of existing nodes without re-rendering a subtree)
- Render progressively while the tool input streams
- Design variants: N options side by side
- Few-shot reference frames ("save as example")

## Phase 2: Claude Code-style project tooling

- Skills: `SKILL.md` folders under `~/.9design/skills` and `projects/<id>/skills`, loaded on demand via a `load_skill` tool
- Memory: `remember` tool writing to user/project memory files, with a review UI
- `/init` to draft `PROJECT.md` from the file's pages, styles and components
- `/compact` with summaries, and pruning of old screenshots from long sessions
- Edit `PROJECT.md` / `INSTRUCTIONS.md` from the plugin

## Phase 3: distribution

- Store the API key in the OS keychain
- Packaged companion (single binary or npm `npx 9design`), autostart, tray icon
- Signed and notarized macOS build, Windows build
- Confirm Figma Community rules for localhost `networkAccess` and publish the plugin
- Optional providers (OpenAI, Gemini) behind a provider interface

## Known limitations

- No automated tests for the renderer. It needs a Figma environment (consider a mocked `figma` global).
- The plugin UI bundle includes full Zod (~460 KB). Switch to `zod/mini` if size matters.
- One running turn per plugin connection.
- `fill` on the primary axis of a `hug` parent depends on Figma's resolution behaviour. Such cases surface as warnings.
