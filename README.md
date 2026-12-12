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

- **Any model, per prompt**: Claude, GPT, Gemini, any OpenAI-compatible endpoint, or your own Claude Code / Codex plan. Switching models keeps the conversation.
- **Your keys, your machine**: keys live in the OS keychain, CLIs use your own login, and there is no 9design server. Read the [terms note](docs/models.md#claude-code-and-codex-your-own-plan) before distributing a build that runs the CLIs.
- **HTML in, real layers out**: the model designs in HTML + Tailwind; the companion lays it out in headless Chrome and converts it to editable auto layout bound to your tokens and components.
- **Design system first**: shadcn-style styles, colors, fonts and components written into the file as variables, text styles and component sets.
- **Whole flows**: plans a user journey, builds every screen in one language and wires them as a clickable prototype; responsive breakpoints, device screens, states, dark mode and motion.
- **Reviewed before it's done**: a fresh-eyed reviewer measures the real layout, scores it against a rubric, and the designer fixes what it finds.
- **Per-project, like Claude Code**: brief, memory, skills (`SKILL.md`) and sessions per Figma file; every AI turn is one undo step.

Full list: [docs/features.md](docs/features.md).

The site is at <https://9design.vercel.app> (get started, docs, [privacy](https://9design.vercel.app/privacy)). 9design is not on the Figma Community: Figma did not approve it (its review guidelines turn down bring-your-own-key AI chat plugins and plugins that expose an MCP server). Build the plugin from this repository and import it in Figma desktop as a development plugin; the companion comes from npm. The [setup guide](https://9design.vercel.app/setup) walks through it:

```bash
git clone https://github.com/tranquangvu/9design.git && cd 9design
corepack enable && pnpm install
pnpm --filter @9design/plugin build   # then in Figma desktop: Plugins → Development → Import plugin from manifest… → apps/plugin/manifest.json
npm i -g @9design/companion
9design                               # the companion; keep it running and type the code it shows into the plugin
```

To update, `git pull && pnpm install && pnpm --filter @9design/plugin build` and `npm i -g @9design/companion@latest`: the plugin and the companion must be on the same release.

## Requirements

- Node.js 22+ and pnpm 10+
- Figma desktop (to load a development plugin; it then also runs in Figma on the web)
- An API key (Anthropic, OpenAI, Gemini or OpenAI-compatible), or Claude Code / Codex signed in
- Nothing else: `render_html` uses Chrome, Chromium, Edge or Brave if you have one, and otherwise downloads Chrome Headless Shell once (about 100 MB, into `~/.9design/browsers`)

## Quick start

```bash
pnpm install
pnpm dev:companion   # starts the companion; it shows a pairing code the first time the plugin connects
pnpm dev:plugin      # builds the plugin in watch mode
```

In Figma desktop:

1. **Plugins → Development → Import plugin from manifest…** → `apps/plugin/manifest.json`.
2. Run **9design** (or `npx @9design/companion`), open the plugin and type the six-digit code the companion shows in its terminal.
3. Connect a model in **Models** ([docs/models.md](docs/models.md)).
4. Run `/init` once per file, then prompt, e.g. *"A pricing page for a note-taking app with three tiers"*. `/help` lists the commands.

## Development

```bash
pnpm check           # format check, lint, typecheck and tests (run before every commit)
pnpm format          # Prettier
pnpm lint:fix        # ESLint with fixes
pnpm build           # plugin + bundled companion CLI
```

Code map, conventions and testing: [docs/development.md](docs/development.md). Rules for AI coding agents: [AGENTS.md](AGENTS.md).

| Path | What it is |
| --- | --- |
| `apps/plugin` | Figma plugin: `src/main` runs in Figma's sandbox (renderer, canvas tools), `src/ui` is the React UI |
| `apps/companion` | Local Node server and CLI: model providers, MCP endpoint, HTML → DSL, local tools, sessions, skills |
| `packages/shared` | The contract: DSL and tool schemas (Zod), protocol, design-system choices |

## Documentation

| Doc | Covers |
| --- | --- |
| [Features](docs/features.md) | Everything the agent does, and the commands |
| [Models](docs/models.md) | Providers, keys, Claude Code / Codex, driving 9design from a terminal |
| [Configuration](docs/configuration.md) | `config.json`, environment variables, the `9design` CLI and background service |
| [Architecture](docs/architecture.md) | Components, agent loop, tools, caching, security model |
| [Development](docs/development.md) | Code map, conventions, testing |
| [DSL](docs/dsl.md) · [HTML → Figma](docs/html.md) · [Design system](docs/design-system.md) | The rendering contract and how designs are built |
| [Protocol](docs/protocol.md) · [Data layout](docs/data.md) | Plugin ⇄ companion messages, what is stored where |
| [Publishing](docs/publishing.md) · [QA checklist](docs/qa-checklist.md) · [Roadmap](docs/roadmap.md) | Shipping and what's next |

## License

[MIT](LICENSE). Theme colors and style presets follow [shadcn/ui](https://ui.shadcn.com) (MIT); see [CREDITS.md](CREDITS.md).
