# Data layout

9design follows Claude Code's model: things about the **project** travel with the project, and things about **you** stay on your machine.

## On your machine: `~/.9design/` (override with `NINEDESIGN_HOME`)

```
~/.9design/                         mode 0700
├── config.json                     mode 0600: token, model, effort, port (+ apiKey only without a keychain)
├── references.json                 the user's design reference links: { "links": [{ "url", "note?" }] }
├── reference-library.json          catalog of the reference sites (designs by title and address), refreshed weekly in the background
├── reference-cache/<hash>.json     reference pages the agent has seen (screenshot, text, outline): kept two weeks, 1200 at most
├── INSTRUCTIONS.md                 your preferences for every project   (≈ ~/.claude/CLAUDE.md)
├── MEMORY.md                       what the agent remembered about you
├── skills/<name>/SKILL.md          your skills, available in every project
├── companion.log                   when installed as a login item
├── run/<uuid>/                     CLI run files (0600, deleted after each turn, or when a warm Claude Code exits)
├── browsers/                       Chrome Headless Shell, only on a computer without Chrome, Edge or Brave
└── projects/
    └── <projectId>/
        ├── PROJECT.md              brief for this Figma file (written by /init or the Project panel)
        ├── MEMORY.md               decisions for this project
        ├── design-system.json      the chosen design system (+ when it was applied, style guide frame id)
        ├── file-design-system.json the project keeps the file's own design system (chosen or detected)
        ├── learned-design-system.json  a design system learned from the file's screens (no system yet)
        ├── skills.json             skills switched off for this project
        ├── skills/<name>/SKILL.md  project-only skills
        ├── assets/<name>.(svg|png|jpg|gif)  brand assets the user saved (logo, app icon), placed with <img src="asset:<name>">
        └── sessions/<sessionId>.json   title, timestamps, log (what the chat shows), threads (per model: transcript, context size, the summary a compacted thread starts from)
            sessions/blobs/<sha256>     large strings of the transcripts (screenshots, rendered HTML), stored once and referenced as "9design-blob:<sha256>"
            sessions/.index.json        session summaries by id, so the list does not open every session
```

- All of these are plain files. Edit them by hand, sync them, or put them in git.
- Memory files are Markdown bullet lists (`- item (YYYY-MM-DD)`), capped at 100 entries each.
- Installed skills keep a `.source.json` (repository, ref, commit, path, file counts) next to their `SKILL.md`, used by Update.
- Skills follow the Claude Code shape: a folder with `SKILL.md` carrying frontmatter `name` (lowercase, dashes) and `description`. Precedence: built-in → user → project (same name overrides).
- A session file holds a neutral `log` and one `thread` per API model (the verbatim native transcript: Anthropic, OpenAI or Gemini format) or per CLI (only its session/thread id; the transcript lives in the CLI's own store, e.g. `~/.claude/projects/…` or `~/.codex/sessions/…`). Older files (v0.3/v0.4) are migrated on load.
- Sessions are written atomically (temp file + rename) and hold the verbatim transcript, thinking blocks included, so a resumed session continues exactly where it stopped. Screenshots are part of tool results, so image-heavy sessions get large. `/compact` starts a smaller one.

## OS keychain

API keys are stored under service `9design`, accounts `anthropic-api-key`, `openai-api-key`, `gemini-api-key`, `compatible-api-key` (macOS Keychain, Windows Credential Manager, Linux Secret Service). Keys saved by older versions in `config.json` move there automatically on start. Without a keychain (or with `NINEDESIGN_KEYCHAIN=off`) keys stay in `config.json` (mode `0600`).

## In the Figma file

| Key | Where | Purpose |
| --- | --- | --- |
| `9design:projectId` | `figma.root` plugin data | Maps the file to `~/.9design/projects/<projectId>`. Collaborators see the same id |
| `9design:generated` | root node of each render | Marks layers created by 9design |
| `Theme` variable collection, text styles, "Design System" page | the file | Written when the user applies a design system. Ordinary Figma content that collaborators see and can edit |

Plugin data is visible to anyone who opens the file with this plugin, so nothing private is stored there.

## In Figma's client storage

`figma.clientStorage` (per user, per machine) holds the **pairing token** (sent by the companion after you typed its pairing code, or pasted), the window size and per-user preferences. Nothing from it goes into the file.

## Network traffic

| Destination | When | What is sent |
| --- | --- | --- |
| `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, your compatible endpoint | turns on that provider (and model listing) | prompts, canvas data, screenshots, with your key |
| your Claude Code / Codex (local) | turns on a CLI provider, or when you drive 9design from a Claude Code terminal | prompts, system prompt and tool results over stdin and `localhost` MCP. The CLI then talks to its vendor with your own login |
| `api.iconify.design` | renders with icon nodes | icon names only |
| `api.github.com`, `raw.githubusercontent.com` | only when you install or update a skill | the repository path you entered (unauthenticated, or with `GITHUB_TOKEN` if set) |
| image hosts (e.g. `picsum.photos`) | renders with image nodes or image fills, and `render_html` layout | an HTTPS GET to the URL |
| `fonts.googleapis.com`, `fonts.gstatic.com` | `render_html` (headless Chrome loads the fonts the HTML uses) | font family names |
| `storage.googleapis.com` (Chrome for Testing) | once, when the computer has no Chrome, Edge or Brave (or `9design browser install`) | a download of Chrome Headless Shell |

9design runs no server and collects no telemetry.
