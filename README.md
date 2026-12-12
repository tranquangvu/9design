<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/wordmark-dark.png">
    <img src="assets/brand/wordmark-light.png" alt="9design" width="216">
  </picture>
</h1>

**An AI design agent for Figma.** Describe a screen, a flow or a whole app, and 9design builds it as real, editable Figma layers on your design system: auto layout, variables, text styles and instances of your own components.

[Website](https://9design.vercel.app) · [Setup guide](https://9design.vercel.app/setup) · [Docs](docs) · [Privacy](https://9design.vercel.app/privacy)

## Features

- **Any model, your keys.** Claude, GPT, Gemini, any OpenAI-compatible endpoint, or your signed-in Claude Code or Codex. Pick per prompt. Keys stay in your OS keychain; there is no 9design server or account.
- **Real layers.** The model designs in HTML + Tailwind, and the companion converts the layout into auto layout bound to your tokens and components.
- **Design system first.** Colors, type, spacing and 25 component sets written into the file, or learned from your existing screens.
- **Whole flows.** Multi-page apps wired as a clickable prototype, plus responsive breakpoints, states, dark mode and motion.
- **Reviewed before it's done.** A second pass measures the real layout and fixes what it finds.

See [docs/features.md](docs/features.md) for the full list.

## How it works

```
Figma plugin (UI + canvas renderer)  ⇄  ws://localhost  ⇄  Companion on your machine  →  model APIs, icons, images
```

The plugin only renders and reads the canvas. All model calls, files and network access happen in the companion, a local Node app. Details in [docs/architecture.md](docs/architecture.md).

## Installation

9design is not on the Figma Community (Figma did not approve it), so you build the plugin from source and import it as a development plugin.

**Requirements:** Node.js 22+, Git, Figma desktop, and an API key or a signed-in Claude Code / Codex.

```bash
# 1. The companion: keep it running
npm i -g @9design/companion
9design
```

```bash
# 2. The plugin, in a second terminal
git clone https://github.com/tranquangvu/9design.git && cd 9design
corepack enable && pnpm install
pnpm --filter @9design/plugin build
```

3. In Figma desktop: **Plugins → Development → Import plugin from manifest…** and pick `apps/plugin/manifest.json`.
4. Open the plugin, enter the pairing code the companion shows, and connect a model.
5. Run `/init` once per file, then describe what to design.

To update, run `git pull && pnpm install && pnpm --filter @9design/plugin build` and `npm i -g @9design/companion@latest`. The plugin and companion must be on the same release. The [setup guide](https://9design.vercel.app/setup) covers every step in detail.

> Running Claude Code or Codex headless is not explicitly covered by those vendors' terms. Read the [note](docs/models.md#claude-code-and-codex-your-own-plan) before distributing a build that uses them.

## Development

```bash
pnpm install
pnpm dev:companion   # companion in watch mode
pnpm dev:plugin      # plugin in watch mode
pnpm check           # format, lint, typecheck and tests; run before every commit
```

| Path | Contents |
| --- | --- |
| `apps/plugin` | Figma plugin: sandbox renderer (`src/main`) and React UI (`src/ui`) |
| `apps/companion` | Local server and CLI: providers, MCP endpoint, HTML → Figma, sessions, skills |
| `apps/landing` | The website |
| `packages/shared` | The contract: DSL and tool schemas, protocol, design-system choices |

Start with [docs/development.md](docs/development.md). AI coding agents follow [AGENTS.md](AGENTS.md).

## Documentation

- [Features](docs/features.md) and [Models](docs/models.md)
- [Configuration](docs/configuration.md): `config.json`, environment variables, the CLI
- [Architecture](docs/architecture.md), [Protocol](docs/protocol.md), [Data layout](docs/data.md)
- [DSL](docs/dsl.md), [HTML → Figma](docs/html.md), [Design system](docs/design-system.md)
- [Roadmap](docs/roadmap.md)

## License

[MIT](LICENSE). Theme colors and style presets follow [shadcn/ui](https://ui.shadcn.com) (MIT); see [CREDITS.md](CREDITS.md).
