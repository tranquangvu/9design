# 9design

AI design agent that draws directly on the Figma canvas. You describe a screen or a change in a Figma plugin. A companion app on your own machine runs Claude with your own API key, and the plugin renders the result as real, editable Figma layers: auto layout, text, icons, images, and instances of your own components.

```
┌──────────── Figma (web or desktop) ─────────────┐          ┌──────── your machine ─────────┐
│  Plugin UI (Preact)  ⇄  Plugin main thread       │  ws://   │  Companion (Node)             │
│  chat, project panel    renderer DSL → nodes     │◄────────►│  agent loop, Claude API       │──► api.anthropic.com
│                         canvas tools             │ localhost│  skills, memory, sessions     │──► icons / images
└──────────────────────────────────────────────────┘          └───────────────────────────────┘
```

- **Bring your own key, or your own Claude subscription.** Either paste an API key (kept in your OS keychain), or drive 9design from your own Claude Code signed in with your Claude plan. In that case 9design is an MCP server and never touches your Claude credentials. There is no 9design server.
- **Real Figma layers.** The model writes a compact [DSL](docs/dsl.md) that maps 1:1 to Figma auto layout. It binds colors to your variables and styles, uses your text styles, and inserts your components.
- **Edits, not just generation.** Select something and ask for changes. The agent reads the selection, edits properties in place (`update`) or rebuilds a subtree (`render` with `replaceId`), screenshots the result and fixes what it sees.
- **Works like Claude Code, per project.** Each Figma file is a project with its own brief (`PROJECT.md`), memory, skills and sessions under `~/.9design/projects/<id>/`. Commands: `/init`, `/compact`, `/remember`, `/clear`, `/help`.

## Requirements

- Node.js 22+ and pnpm 10+
- Figma desktop app (needed to load a development plugin; the plugin then also works in Figma on the web)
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
4. Run `/init` once per file so the agent learns its design system, then prompt, e.g. *"A pricing page for a note-taking app with three tiers"*.

## Use your Claude subscription (via Claude Code)

No API key needed. Your own Claude Code is the agent, and the companion exposes Figma tools to it over MCP.

1. Start the companion and open the 9design plugin in Figma. On the API key screen choose **Use my Claude subscription via Claude Code**.
2. Sign in to Claude Code with your plan (`claude`, then `/login`).
3. Register 9design once. The plugin shows this command with your token filled in, and so does `9design claude-code`:
   ```bash
   claude mcp add --transport http --scope user 9design http://localhost:7777/mcp \
     --header "Authorization: Bearer <pairing token>"
   ```
4. In Claude Code: *"Use 9design to design an onboarding flow in my open Figma file."* The plugin shows the activity, and the canvas updates.

With several files open, tool calls go to the file you interacted with last. The project brief, memory and skills work the same way: Claude Code reads them via `get_project_context` and `load_skill`.

> Why this way? Anthropic does not allow third-party apps to offer Claude.ai login or to use Free/Pro/Max credentials on users' behalf. It does allow you to sign in to the unmodified Claude Code yourself and connect local MCP servers. See [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance.md).

## Using it

| You type | What happens |
| --- | --- |
| A request with nothing selected | A new design, placed to the right of existing content |
| A request with a frame selected | The agent edits that frame |
| "Give me 3 options for…" | Three variants side by side |
| `/init` | Reads pages, styles, variables and components, then writes `PROJECT.md` |
| `/remember Our buttons use sentence case` | Saves to project memory, without a model call |
| `/compact` | Summarizes the session into a fresh one, to keep long work cheap |
| `/clear` | New session |

The **Project** button opens the brief, your personal instructions, both memories (delete with ×) and the available skills.

## Running the companion in the background

```bash
pnpm --filter @9design/companion build             # → apps/companion/dist/9design.mjs
node apps/companion/dist/9design.mjs service install    # macOS: start at login (launchd)
node apps/companion/dist/9design.mjs service uninstall
node apps/companion/dist/9design.mjs token              # print the pairing token
node apps/companion/dist/9design.mjs claude-code        # print the Claude Code connect command
```

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/plugin` | Figma plugin. `src/main` runs in Figma's sandbox (renderer, updater, serializer, canvas tools). `src/ui` is the iframe UI (Preact, WebSocket client). |
| `apps/companion` | Local Node server and CLI. Agent loop (Anthropic SDK), MCP endpoint for Claude Code, local tools, asset downloads, sessions, memory, skills. `skills/` holds the built-in skills. |
| `packages/shared` | DSL schemas (Zod), Zod-free constants for the sandbox, and the WebSocket protocol. |
| `docs/` | Architecture, DSL, protocol, data layout, roadmap. |

## Configuration

`~/.9design/config.json` is created on first run:

| Field | Default | Notes |
| --- | --- | --- |
| `token` | random | Pairing token the plugin must present. Delete it to rotate. |
| `apiKey` | — | Only used when no OS keychain is available. `ANTHROPIC_API_KEY` in the environment takes precedence over both. |
| `model` | `claude-opus-5-5` | Any Claude model id. |
| `effort` | `high` | `low` \| `medium` \| `high` \| `xhigh` \| `max`. Trades quality for cost and latency. |
| `port` | `7777` | Must match `networkAccess` in `apps/plugin/manifest.json`. |

Files the agent reads (all optional, plain Markdown, editable by hand or from the Project panel):

- `~/.9design/INSTRUCTIONS.md`: your preferences for every project.
- `~/.9design/MEMORY.md`: things the agent remembered about you.
- `~/.9design/skills/<name>/SKILL.md`: your own skills.
- `~/.9design/projects/<id>/PROJECT.md`, `MEMORY.md`, `skills/`: the same, for one Figma file.

Environment overrides: `NINEDESIGN_HOME` (data dir), `NINEDESIGN_PORT`, and `NINEDESIGN_KEYCHAIN=off` (always use the config file).

## Scripts

```bash
pnpm dev:companion   # companion with auto-restart (tsx watch)
pnpm dev:plugin      # plugin build in watch mode → apps/plugin/dist
pnpm build           # production builds: plugin + bundled companion CLI
pnpm test            # unit + end-to-end tests (mock Anthropic API, no network)
pnpm typecheck       # typecheck every package
```

## Documentation

- [Architecture](docs/architecture.md): components, agent loop, tools, context and caching, security model
- [DSL reference](docs/dsl.md): node types, tokens, sizing rules, the update tool
- [Protocol](docs/protocol.md): WebSocket messages between plugin and companion
- [Data layout](docs/data.md): what is stored where, and why
- [Roadmap](docs/roadmap.md): what's done and what's next
