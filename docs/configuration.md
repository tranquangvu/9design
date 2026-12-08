# Configuration and CLI

## The `9design` command

```bash
pnpm --filter @9design/companion build             # → apps/companion/dist/9design.mjs
node apps/companion/dist/9design.mjs service install    # macOS: start at login (launchd)
node apps/companion/dist/9design.mjs service uninstall
node apps/companion/dist/9design.mjs token              # print the pairing token (to paste when the companion cannot ask)
node apps/companion/dist/9design.mjs models             # providers, sign-in status and models
node apps/companion/dist/9design.mjs model openai gpt-5 # set the default model (or: model claude-code opus)
node apps/companion/dist/9design.mjs claude-code        # print the command that registers 9design in a Claude Code terminal
node apps/companion/dist/9design.mjs browser            # which browser render_html uses (browser install: download one)
node apps/companion/dist/9design.mjs convert page.html  # print the DSL render_html would draw for an HTML file
```

## `~/.9design/config.json`

`~/.9design/config.json` is created on first run:

| Field | Default | Notes |
| --- | --- | --- |
| `token` | random | Pairing token the plugin must present (sent to a plugin the user allowed, or pasted). Delete it to rotate. |
| `apiKey` | — | Only used when no OS keychain is available. `ANTHROPIC_API_KEY` in the environment takes precedence over both. |
| `defaultModel` | first ready provider | `{ "provider": "openai", "model": "gpt-5" }`. Set from the picker or `9design model`. |
| `model` | `claude-opus-5-5` | Default Anthropic model. |
| `compatibleBaseUrl` | — | OpenAI-compatible endpoint, set from the Models panel. |
| `apiKeys` | — | Only used when no OS keychain is available. |
| `effort` | `high` | `low` \| `medium` \| `high` \| `xhigh` \| `max`. Anthropic effort and OpenAI `reasoning_effort`. Trades quality for cost and latency. |
| `modelEffort` | — | Effort per model (`"provider/model": "low"`), set under Models → Thinking effort. Overrides `effort`; also Gemini's thinking level and Codex's `model_reasoning_effort`, which otherwise keep their own default. |
| `port` | `7777` | Must match `networkAccess` in `apps/plugin/manifest.json`. |
| `onboarding` | — | The version of the first-run steps (model, photo keys, Figma token) you finished. Delete it to see them again. |
| `compactAtTokens` | 200000 | A conversation is compacted automatically at this many tokens, or earlier when it nears the model's context window (about 80% of it): the model summarizes it and continues from the summary, in the same chat. Long threads cost more on every step; raise it to keep more of the conversation verbatim (up to the window's limit). `0` never compacts. |

Files the agent reads (all optional, plain Markdown, editable by hand or from the Project panel):

- `~/.9design/INSTRUCTIONS.md`: your preferences for every project.
- `~/.9design/MEMORY.md`: things the agent remembered about you.
- `~/.9design/skills/<name>/SKILL.md`: your own skills.
- `~/.9design/projects/<id>/PROJECT.md`, `MEMORY.md`, `skills/`: the same, for one Figma file.

Environment overrides: `NINEDESIGN_REFERENCE_SYNC=off` (no background sync of the reference library), `NINEDESIGN_HOME` (data dir), `NINEDESIGN_PORT`, `NINEDESIGN_KEYCHAIN=off` (always use the config file), `NINEDESIGN_CHROME_BIN` (browser for `render_html`), `NINEDESIGN_AUTO_BROWSER=off` (no automatic download of Chrome Headless Shell when there is no browser) `NINEDESIGN_HTML_FONTS=off` (skip Google Fonts while measuring), `NINEDESIGN_CLI_KEEPALIVE=off` (a new Claude Code process for every prompt) and `NINEDESIGN_BROWSER_PREWARM=off` (do not start the render browser when a prompt starts).

What is stored where, and why: [data.md](data.md).
