# 9design

AI design agent that draws directly on the Figma canvas. You describe a screen or a change in a Figma plugin. A companion app on your own machine runs Claude, either with your own API key or through your own Claude Code signed in with your Claude plan, and the plugin renders the result as real, editable Figma layers: auto layout, text, icons, images, and instances of your own components.

```
┌──────────── Figma (web or desktop) ─────────────┐          ┌──────── your machine ─────────┐
│  Plugin UI (Preact)  ⇄  Plugin main thread       │  ws://   │  Companion (Node)             │
│  chat, project panel    renderer DSL → nodes     │◄────────►│  agent loop or `claude -p`    │──► api.anthropic.com
│                         canvas tools             │ localhost│  skills, memory, sessions     │──► icons / images
└──────────────────────────────────────────────────┘          └───────────────────────────────┘
```

- **Bring your own key, or your own Claude plan.** Either paste an API key (kept in your OS keychain), or let the companion run your own Claude Code, signed in with your Claude Pro/Max plan, behind the chat in the plugin. 9design never touches your Claude credentials. There is no 9design server.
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
3. Paste your Anthropic API key (verified, then saved by the companion), or choose **Use my Claude plan** (see below).
4. Run `/init` once per file so the agent learns its design system, then prompt, e.g. *"A pricing page for a note-taking app with three tiers"*.

## Use your Claude plan instead of an API key

You still chat in the Figma plugin. The companion runs your own Claude Code on your machine for each message (`claude -p`, headless), so usage counts against your Claude Pro or Max plan.

1. Install [Claude Code](https://claude.com/claude-code) and sign in: run `claude`, then `/login`.
2. Start the companion and open the plugin. On the API key screen choose **Use my Claude plan (via Claude Code)**. The plugin checks that Claude Code is installed and signed in.
3. Chat as usual. Switch back and forth in **Project → Who answers chats**, or with `9design engine api|claude-code`.

What the companion gives Claude Code:

- No built-in tools (`--tools ""`): no shell, no file access. Only the 9design MCP tools, allowed via `--allowedTools mcp__9design` with `--permission-mode dontAsk`.
- Only 9design's MCP server (`--strict-mcp-config`), with a token that works for that one turn and only reaches the plugin that sent the message.
- 9design's own system prompt, brief, memory and skills index (`--system-prompt-file`). Sessions are Claude Code sessions with the same id, continued with `--resume`.

The companion never reads Claude Code's credentials. It only runs `claude auth status` to show whether you are signed in, and keeps just `loggedIn`, the auth method and the plan name. Set `claudeCodeModel` in the config to pick a model (`opus`, `sonnet`, …); otherwise Claude Code's default is used.

> **Terms.** Anthropic does not allow third-party products to offer Claude.ai login or to handle Free/Pro/Max credentials for their users. 9design does neither: you sign in to the unmodified Claude Code yourself, and 9design starts it on your own machine. Whether a third-party app may run Claude Code headless this way is not spelled out in the [terms](https://code.claude.com/docs/en/legal-and-compliance.md). Check them before you distribute a build. The API key mode has no such question.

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
node apps/companion/dist/9design.mjs engine claude-code # chats use your Claude Code (or: engine api)
node apps/companion/dist/9design.mjs claude-code        # print the command that registers 9design in a Claude Code terminal
```

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/plugin` | Figma plugin. `src/main` runs in Figma's sandbox (renderer, updater, serializer, canvas tools). `src/ui` is the iframe UI (Preact, WebSocket client). |
| `apps/companion` | Local Node server and CLI. Agent loop (Anthropic SDK), headless Claude Code runner, MCP endpoint, local tools, asset downloads, sessions, memory, skills. `skills/` holds the built-in skills. |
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
| `engine` | auto | `api` or `claude-code`. Auto: API key if one is saved, otherwise Claude Code if it is signed in. |
| `claudeCodeModel` | — | Model for the `claude-code` engine (`opus`, `sonnet`, a full id). Default: Claude Code's own. |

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
