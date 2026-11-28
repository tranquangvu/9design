<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/wordmark-dark.png">
    <img src="assets/brand/wordmark-light.png" alt="9design" width="216">
  </picture>
</h1>

AI design agent that draws directly on the Figma canvas. You describe a screen or a change in a Figma plugin. A companion app on your own machine runs the model you pick for each prompt (Claude, GPT, Gemini, any OpenAI-compatible model, or your own signed-in Claude Code or Codex), and the plugin renders the result as real, editable Figma layers: auto layout, text, icons, images, and instances of your own components.

```
┌──────────── Figma (web or desktop) ─────────────┐          ┌──────── your machine ─────────┐
│  Plugin UI (React)   ⇄  Plugin main thread       │  ws://   │  Companion (Node)             │
│  chat, model picker     renderer DSL → nodes     │◄────────►│  provider adapters, CLIs      │──► model APIs
│                         canvas tools             │ localhost│  skills, memory, sessions     │──► icons / images
└──────────────────────────────────────────────────┘          └───────────────────────────────┘
```

- **Any model, per prompt.** Pick the model under the input for every message: Claude (Anthropic API), GPT (OpenAI API), Gemini (Gemini API), anything behind an OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq, Ollama, LM Studio, …), or your own plan through Claude Code or Codex. Switching models keeps the conversation.
- **Bring your own key or plan.** Keys stay in your OS keychain. CLIs use your own login, which 9design never touches. There is no 9design server.
- **Designs in HTML, lands as real Figma layers.** Models design best in HTML and Tailwind, so they do. The companion lays the page out in headless Chrome and converts it to editable auto layout: frames, text with rich styles, gradients, shadows, blur, icons, images, and your own tokens and components ([render_html](docs/html.md)). For exact control the model can also write the [DSL](docs/dsl.md) directly, which maps 1:1 to Figma.
- **Starts from a design system.** Like shadcn/ui's project builder: pick a style (Vega, Nova, Maia, Lyra, Mira, Luma, Sera, Rhea), base color, an accent or your own brand color (any token can be fine-tuned), fonts, radius, icon library and appearance, with a live preview. 9design writes Light/Dark variables, text styles, effect styles, shadcn-style components and a style guide page into the file, every token named like its Tailwind class (`spacing/4`, `rounded/md`, `text-sm/font-medium`, `shadow/md`), and the agent designs with them ([design system](docs/design-system.md)).
- **Whole apps and features, not one screen.** Ask for an app, a feature or a flow and the agent first plans the user journey (every screen, what it holds, where it leads), then builds every page one after another into one Figma section, in one design language, and links them as a clickable prototype (press Present). Progress shows in the plugin; Stop and Continue work at any point.
- **Every screen, every size, every state.** `/responsive` rebuilds selected screens for phone, tablet and desktop (not scaled copies). `/states` adds the states a screen really has: empty, loading, error, success, long content and permissions. `/dark` checks dark mode. `/explore` puts 3 genuinely different directions side by side.
- **A real component library.** 20 shadcn-style component sets with variants. Buttons, tabs, chips, nav, menu and pagination items have hover and pressed states wired as interactive components. `/audit` binds stray values to tokens and finds drift.
- **From reference to handoff.**
  - A second opinion when a design falls short: the first version is always the agent's own idea. When the reviewer finds the structure weak, or you say it is not good enough (or ask for references), the agent opens galleries of shadcn/ui blocks, pages and templates (and animated sites for motion) in a headless browser, compares the weak blocks with them, and rebuilds each as the better of its own idea, the reference or a combination. The reply lists what it chose and which references it used. Add your own galleries or pages under Project → Reference sites, or paste a link in the chat ("like https://…"). A catalog of those galleries is kept on your computer and refreshed weekly in the background (listing pages only, robots.txt honored; switch it off under Project → Reference sites), so the agent finds a design by title without a browser, and pages it has seen are cached for two weeks. It only looks; it never signs in or copies their content.
  - Start from a screenshot (paste it in the chat), a brand's website (`/brand https://…`) or discovery (`/discovery`: brief, personas, sitemap and flow diagrams).
  - Sketch in `/wireframe` first if you like.
  - Finish with `/handoff`: Dev Mode annotations, React/HTML export with your theme, a spec page and a version checkpoint.
- **Content, accessibility, presentation.** `/translate <language>` makes translated copies and checks the layout; `ux-writing` and `accessibility` skills; data charts in your chart colors; `/presentation` builds a deck from the live screens; `/organize` tidies pages and adds a cover; `/snapshot` saves a version.
- **Safe to try, cheap to run.** Every AI turn is one undo step, with an "Undo AI changes" button. Each turn shows its cost (Claude API) against an optional monthly budget. A cheaper model can handle reviews and routine jobs.
- **It learns and it is shared.** Edits you make by hand become the project's preferences. Repeated frames become components. The design system, brief, memory and skills travel with the Figma file to your teammates (`/kit`). `/comments` works through the file's comments and replies. `/usability-test` lets simulated users walk your prototype.
- **Verified.** `/selftest` checks every canvas tool in your Figma. `pnpm eval` scores 13 fixed prompts and compares with the last run. `9design doctor` checks your setup.
- **More than Figma Design.** Generated illustrations with your OpenAI or Gemini key; sticky-note boards and native flow diagrams in FigJam; slides in Figma Slides.
- **Web and apps.** Responsive websites are drawn at every breakpoint from one HTML (desktop, tablet, phone side by side); edits reach every width, and `/responsive sync` carries your hand edits from one width to the others. App screens come on real devices (iPhone, Android, iPad) with status bars, safe areas, fixed tab bars and scrolling content. Present navigates like the platform: iOS push, Android slide, sheets and dialogs over the screen. Turn on iOS or Android in the design system to get native components in your colors.
- **Motion and prototypes.** Ask for animation, transitions, hover states or a clickable prototype. The agent builds state frames with matching layer names and wires them with Smart Animate, overlays, after-delay sequences and interactive components (hover and pressed variants), or animates layers on a Figma Motion timeline (keyframes, Figma animation styles). Press Present or play the timeline to see it.
- **Photos that fit the content.** The agent describes each photo it needs ("barista pouring latte art, warm morning light"); the companion finds a matching one on Unsplash or Pexels with your own key, crops it to the frame at 2× and credits the photographer in the layer name (Models → Photos). Without a key, placeholders are used.
- **Designs get reviewed before you see them as done.** After each design, a reviewer with fresh eyes (no access to the build conversation, read-only tools) screenshots it section by section, measures it on the real Figma layout and scores it against a design rubric. It checks for text cut off, contrast, uneven cards and misaligned buttons, unbalanced columns, blurry or broken images, stragglers, tap targets and template tells. The designer fixes the issues and the reviewer checks again, up to two rounds. The review card shows the score and each issue; `/review` runs it on any selection. Turn it off with the Review switch.
- **Edits, not just generation.** Select something and ask for changes. The agent reads the selection, edits properties in place (`update`) or rebuilds a subtree (`render` with `replaceId`), screenshots the result and fixes what it sees.
- **Works like Claude Code, per project.** Each Figma file is a project with its own brief (`PROJECT.md`), memory, skills and sessions under `~/.9design/projects/<id>/`. Commands: `/init`, `/compact`, `/remember`, `/clear`, `/help`, and `/<skill>`.
- **Skills, including your own.** Design guides in the Claude Code `SKILL.md` format. Install any from GitHub in the Skills panel (e.g. `github.com/leonxlnx/taste-skill`), switch them on or off per project, and the agent loads a matching one by itself, or type `/<skill name> …` to use one on purpose.

## Requirements

- Node.js 22+ and pnpm 10+
- Figma desktop app (needed to load a development plugin; the plugin then also works in Figma on the web)
- A model: an API key (Anthropic, OpenAI, Gemini or an OpenAI-compatible endpoint), or Claude Code / Codex signed in to your plan
- Google Chrome, Chromium, Microsoft Edge or Brave for `render_html` (or run `9design browser install` once)

## Quick start

```bash
pnpm install

# 1. Start the companion (prints a pairing token)
pnpm dev:companion

# 2. Build the plugin (watch mode)
pnpm dev:plugin
```

In Figma desktop:

1. **Plugins → Development → Import plugin from manifest…** and pick `apps/plugin/manifest.json`.
2. Run **9design** and paste the pairing token printed by the companion.
3. Connect a model: an API key, or Claude Code / Codex if you are signed in (see [Models](#models)).
4. Run `/init` once per file so the agent learns its design system, then prompt, e.g. *"A pricing page for a note-taking app with three tiers"*.

## Models

Open **Models** in the plugin (or the setup screen on first run) and connect any of these:

| Provider | Needs | Models |
| --- | --- | --- |
| Anthropic API | API key | Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5, or any id |
| OpenAI API | API key | listed from your account, or any id |
| Gemini API | API key ([AI Studio](https://aistudio.google.com/apikey)) | listed from your account, or any id |
| OpenAI-compatible | base URL + key (optional for local servers) | listed from the endpoint, or any id |
| Claude Code | installed and signed in (`claude`, `/login`) | default, opus, fable, sonnet, haiku, or any id. Uses your Claude plan |
| Codex | installed and signed in (`codex login`) | default, or any id. Uses your ChatGPT plan |

Then pick the model in the picker under the chat input. The choice applies to the next prompt and is remembered as the default. Use **Other … model** to type any model id.

**Switching models mid-session.** Each model keeps its own native thread inside the session (full API transcript, or the CLI's own session). When you come back to a model, it gets a short recap of the turns it missed (user and assistant messages, not tool payloads). The canvas is the shared source of truth, and every model can re-read it with `get_selection` and `screenshot`. A good pattern: draft with a strong model, iterate with a fast one, ask another model for a second opinion.

**Keys** are verified (by listing models) before they are saved, and stored in the OS keychain (fallback `config.json`, mode `0600`). Environment variables win: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `NINEDESIGN_COMPATIBLE_API_KEY`. OpenAI-compatible endpoints must use `https://`, except on `localhost`.

### Claude Code and Codex (your own plan)

The companion runs the CLI you installed on your machine for each message, headless: `claude -p` (stream-json) or `codex exec --json`. Both are locked down the same way:

- No built-in tools: no shell, no file editing, no web. Claude Code: `--tools ""`, `--permission-mode dontAsk`. Codex: `features.shell_tool=false`, read-only sandbox, approval policy `never`, `--ignore-user-config`.
- Only 9design's MCP server, with a token that works for that one turn and only reaches the plugin that sent the message. Codex reads the token from an environment variable.
- 9design's own prompt, brief, memory and skills index. Claude Code: `--system-prompt-file`. Codex: developer instructions.
- API keys held by the companion are removed from the CLI's environment, so the turn runs on your plan.

The companion never reads the CLIs' credentials. It runs `claude auth status` / `codex login status` to show whether you are signed in, and keeps only the sign-in state, the auth method and the plan name. Codex replies arrive as whole messages, not token by token.

> **Terms.** Anthropic and OpenAI do not allow third-party products to offer their consumer login or to handle subscription credentials. 9design does neither: you sign in to the unmodified CLI yourself, and 9design starts it on your own machine. Whether a third-party app may run these CLIs headless like this is not spelled out in their terms ([Claude Code](https://code.claude.com/docs/en/legal-and-compliance.md), [OpenAI](https://openai.com/policies/terms-of-use/)). Check them before you distribute a build. API keys have no such question. **Gemini CLI is not supported**: Google's [terms for Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) say that using its Google-account login from third-party software may get the account suspended. Use a Gemini API key instead.

### Or drive it from a Claude Code terminal

You can also register 9design as an MCP server in Claude Code and work from the terminal (`9design claude-code` prints the command, as does **Project → Drive from a Claude Code terminal**):

```bash
claude mcp add --transport http --scope user 9design http://localhost:7777/mcp \
  --header "Authorization: Bearer <pairing token>"
```

Then ask Claude Code: *"Use 9design to design an onboarding flow in my open Figma file."* Tool calls go to the file you interacted with last.

## Using it

| You type | What happens |
| --- | --- |
| A request with nothing selected | A new design, placed to the right of existing content |
| A request with layers selected | The agent edits only those layers: small changes in place (`update`), restyles by rewriting the selection's HTML in place (it keeps its position, sizing and name). Quick suggestions appear under the input |
| "Give me 3 options for…" | Three variants side by side |
| **Design** button | Choose the project's design system and apply it to the file. A file without one gets one before its first design (the agent picks what fits the request, or the default), so every design is bound to tokens |
| `/init` | Reads pages, styles, variables and components, then writes `PROJECT.md` |
| `/remember Our buttons use sentence case` | Saves to project memory, without a model call |
| `/compact` | Starts a fresh session with the conversation carried over (without tool data and screenshots), to keep long work cheap |
| `/clear` | New session |

The **Project** button opens the brief, your personal instructions and both memories (delete with ×). The **Skills** button lists the skills (built-in, yours, this project's), installs new ones from a GitHub repository, folder or `SKILL.md` link, and switches them on or off for the project.

## Running the companion in the background

```bash
pnpm --filter @9design/companion build             # → apps/companion/dist/9design.mjs
node apps/companion/dist/9design.mjs service install    # macOS: start at login (launchd)
node apps/companion/dist/9design.mjs service uninstall
node apps/companion/dist/9design.mjs token              # print the pairing token
node apps/companion/dist/9design.mjs models             # providers, sign-in status and models
node apps/companion/dist/9design.mjs model openai gpt-5 # set the default model (or: model claude-code opus)
node apps/companion/dist/9design.mjs claude-code        # print the command that registers 9design in a Claude Code terminal
node apps/companion/dist/9design.mjs browser            # which browser render_html uses (browser install: download one)
node apps/companion/dist/9design.mjs convert page.html  # print the DSL render_html would draw for an HTML file
```

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/plugin` | Figma plugin. `src/main` runs in Figma's sandbox (renderer, updater, serializer, canvas tools). `src/ui` is the iframe UI (React, Tailwind CSS v4, shadcn/ui on Base UI, themed with Figma's colors; WebSocket client). |
| `apps/companion` | Local Node server and CLI. Provider adapters (Anthropic, OpenAI/compatible, Gemini), headless CLI runners (Claude Code, Codex), MCP endpoint, HTML → DSL conversion (`src/html`), local tools, asset downloads, sessions, memory, skills. `skills/` holds the built-in skills. |
| `packages/shared` | DSL schemas (Zod), Zod-free constants for the sandbox, and the WebSocket protocol. |
| `docs/` | Architecture, DSL, HTML conversion, protocol, data layout, roadmap. |

## Configuration

`~/.9design/config.json` is created on first run:

| Field | Default | Notes |
| --- | --- | --- |
| `token` | random | Pairing token the plugin must present. Delete it to rotate. |
| `apiKey` | — | Only used when no OS keychain is available. `ANTHROPIC_API_KEY` in the environment takes precedence over both. |
| `defaultModel` | first ready provider | `{ "provider": "openai", "model": "gpt-5" }`. Set from the picker or `9design model`. |
| `model` | `claude-opus-5-5` | Default Anthropic model. |
| `compatibleBaseUrl` | — | OpenAI-compatible endpoint, set from the Models panel. |
| `apiKeys` | — | Only used when no OS keychain is available. |
| `effort` | `high` | `low` \| `medium` \| `high` \| `xhigh` \| `max`. Anthropic effort and OpenAI `reasoning_effort`. Trades quality for cost and latency. |
| `port` | `7777` | Must match `networkAccess` in `apps/plugin/manifest.json`. |
| `compactAtTokens` | none | A conversation is compacted automatically when it nears the model's context window (about 80% of it): the model summarizes it and continues from the summary, in the same chat. Set a number to compact earlier (long threads cost more on every step); `0` never compacts. |

Files the agent reads (all optional, plain Markdown, editable by hand or from the Project panel):

- `~/.9design/INSTRUCTIONS.md`: your preferences for every project.
- `~/.9design/MEMORY.md`: things the agent remembered about you.
- `~/.9design/skills/<name>/SKILL.md`: your own skills.
- `~/.9design/projects/<id>/PROJECT.md`, `MEMORY.md`, `skills/`: the same, for one Figma file.

Environment overrides: `NINEDESIGN_REFERENCE_SYNC=off` (no background sync of the reference library), `NINEDESIGN_HOME` (data dir), `NINEDESIGN_PORT`, `NINEDESIGN_KEYCHAIN=off` (always use the config file), `NINEDESIGN_CHROME_BIN` (browser for `render_html`) and `NINEDESIGN_HTML_FONTS=off` (skip Google Fonts while measuring).

## Scripts

```bash
pnpm dev:companion   # companion with auto-restart (tsx watch)
pnpm dev:plugin      # plugin build in watch mode → apps/plugin/dist
pnpm build           # production builds: plugin + bundled companion CLI
pnpm test            # unit + end-to-end tests (mock model APIs, no network; render_html tests use a local Chrome if present)
pnpm typecheck       # typecheck every package
```

## Documentation

- [Architecture](docs/architecture.md): components, agent loop, tools, context and caching, security model
- [DSL reference](docs/dsl.md): node types, paints, tokens, sizing rules, the update tool
- [Publishing](docs/publishing.md): putting the plugin on the Figma Community (icon, cover, listing copy, blockers)
- [Design system](docs/design-system.md): the setup panel, what is written into the file, and how the agent follows it
- [HTML → Figma](docs/html.md): how `render_html` converts HTML + Tailwind, and how the page is locked down
- [Protocol](docs/protocol.md): WebSocket messages between plugin and companion
- [Data layout](docs/data.md): what is stored where, and why
- [Roadmap](docs/roadmap.md): what's done and what's next

Theme colors and style presets follow [shadcn/ui](https://ui.shadcn.com) (MIT); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
