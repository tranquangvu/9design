# 9design

AI design agent that draws directly on the Figma canvas. You describe a screen or a change in a Figma plugin. A companion app on your own machine runs Claude with your own API key, and the plugin renders the result as real, editable Figma layers: auto layout, text and vectors.

```
┌──────────── Figma (web or desktop) ─────────────┐          ┌──────── your machine ────────┐
│  Plugin UI (Preact)  ⇄  Plugin main thread       │  ws://   │  Companion (Node)            │
│  chat, pairing, key     renderer DSL → nodes     │◄────────►│  agent loop, Claude API      │──► api.anthropic.com
│                         canvas tools             │ localhost│  ~/.9design (config, sessions)│
└──────────────────────────────────────────────────┘          └──────────────────────────────┘
```

- **Bring your own key.** The key stays on your machine (`~/.9design/config.json`, mode `0600`). Requests go straight from the companion to Anthropic. There is no 9design server.
- **Real Figma layers.** The model writes a compact [DSL](docs/dsl.md) that maps 1:1 to Figma auto layout. You don't get screenshots or flattened vectors.
- **Edits, not just generation.** Select a frame and ask for changes. The agent reads the selection, re-renders that subtree in place, screenshots the result and fixes problems it sees.
- **Per-project memory, like Claude Code.** Sessions and project briefs live under `~/.9design/projects/<projectId>/`, keyed by an id stored in the Figma file.

## Requirements

- Node.js 22+ and pnpm 10+
- Figma desktop app (required to load a development plugin; the plugin then also works in Figma on the web)
- An Anthropic API key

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
3. Paste your Anthropic API key. It is verified, then saved by the companion.
4. Prompt, e.g. *"A pricing page for a note-taking app with three tiers"*.

To print the pairing token again: `pnpm --filter @9design/companion start token`.

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/plugin` | Figma plugin. `src/main` runs in Figma's sandbox (renderer, canvas tools). `src/ui` is the iframe UI (Preact, WebSocket client). |
| `apps/companion` | Local Node server. Runs the agent loop with the Anthropic SDK, stores config and sessions in `~/.9design`. |
| `packages/shared` | DSL schema (Zod) and the WebSocket protocol, shared by both apps. |
| `docs/` | Architecture, DSL, protocol, data layout, roadmap. |

## Configuration

`~/.9design/config.json` is created on first run:

| Field | Default | Notes |
| --- | --- | --- |
| `token` | random | Pairing token the plugin must present. Delete it to rotate. |
| `apiKey` | — | Set from the plugin. `ANTHROPIC_API_KEY` in the environment takes precedence. |
| `model` | `claude-opus-5-5` | Any Claude model id. |
| `effort` | `high` | `low` \| `medium` \| `high` \| `xhigh` \| `max`. Trades quality for cost and latency. |
| `port` | `7777` | Must match the plugin's `networkAccess` in `manifest.json`. |

Optional instruction files are added to the system prompt:

- `~/.9design/INSTRUCTIONS.md`: your personal preferences for every project.
- `~/.9design/projects/<projectId>/PROJECT.md`: brief for one Figma file (product, audience, brand rules).

Environment overrides: `NINEDESIGN_HOME` (data dir) and `NINEDESIGN_PORT`.

## Scripts

```bash
pnpm dev:companion   # companion with auto-restart (tsx watch)
pnpm dev:plugin      # plugin build in watch mode → apps/plugin/dist
pnpm build           # production plugin build
pnpm typecheck       # typecheck every package
```

## Documentation

- [Architecture](docs/architecture.md): components, agent loop, context and caching, security model
- [DSL reference](docs/dsl.md): node types, sizing rules, edit semantics
- [Protocol](docs/protocol.md): WebSocket messages between plugin and companion
- [Data layout](docs/data.md): what is stored where, and why
- [Roadmap](docs/roadmap.md): what's next

## Status

Phase 0 is a working vertical slice: pairing, BYOK, streaming agent loop, render, selection, screenshot and design-context tools, and persisted sessions. See the [roadmap](docs/roadmap.md) for known limitations.
