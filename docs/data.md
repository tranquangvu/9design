# Data layout

9design follows Claude Code's model: things about the **project** travel with the project, and things about **you** stay on your machine.

## On your machine: `~/.9design/` (override with `NINEDESIGN_HOME`)

```
~/.9design/                         mode 0700
├── config.json                     mode 0600: token, model, effort, port (+ apiKey only without a keychain)
├── INSTRUCTIONS.md                 your preferences for every project   (≈ ~/.claude/CLAUDE.md)
├── MEMORY.md                       what the agent remembered about you
├── skills/<name>/SKILL.md          your skills, available in every project
├── companion.log                   when installed as a login item
├── run/                            per-turn files for the claude-code engine (0600, deleted after each turn)
└── projects/
    └── <projectId>/
        ├── PROJECT.md              brief for this Figma file (written by /init or the Project panel)
        ├── MEMORY.md               decisions for this project
        ├── skills/<name>/SKILL.md  project-only skills
        └── sessions/<sessionId>.json   title, timestamps, engine; api: full transcript; claude-code: display history
```

- All of these are plain files. Edit them by hand, sync them, or put them in git.
- Memory files are Markdown bullet lists (`- item (YYYY-MM-DD)`), capped at 100 entries each.
- Skills follow the Claude Code shape: a folder with `SKILL.md` carrying frontmatter `name` (lowercase, dashes) and `description`. Precedence: built-in → user → project (same name overrides).
- `claude-code` sessions keep their real transcript in Claude Code's own store (`~/.claude/projects/<encoded ~/.9design/projects/<id>>/<sessionId>.jsonl`, same id). The 9design file only holds what the chat shows and whether the Claude Code session has started.
- Sessions are written atomically (temp file + rename) and hold the verbatim transcript, thinking blocks included, so a resumed session continues exactly where it stopped. Screenshots are part of tool results, so image-heavy sessions get large. `/compact` starts a smaller one.

## OS keychain

The Anthropic API key is stored under service `9design`, account `anthropic-api-key` (macOS Keychain, Windows Credential Manager, Linux Secret Service). Keys saved by older versions in `config.json` move there automatically on start. Without a keychain (or with `NINEDESIGN_KEYCHAIN=off`) the key stays in `config.json` (mode `0600`).

## In the Figma file

| Key | Where | Purpose |
| --- | --- | --- |
| `9design:projectId` | `figma.root` plugin data | Maps the file to `~/.9design/projects/<projectId>`. Collaborators see the same id |
| `9design:generated` | root node of each render | Marks layers created by 9design |

Plugin data is visible to anyone who opens the file with this plugin, so nothing private is stored there.

## In Figma's client storage

`figma.clientStorage` (per user, per machine) holds only the **pairing token**.

## Network traffic

| Destination | When | What is sent |
| --- | --- | --- |
| `api.anthropic.com` | every built-in agent turn | prompts, canvas data, screenshots, with your key |
| your Claude Code (local) | `claude-code` engine turns, or when you drive 9design from a Claude Code terminal | prompts, system prompt and tool results over stdin and `localhost` MCP. Claude Code then talks to Anthropic with your own login |
| `api.iconify.design` | renders with icon nodes | icon names only |
| image hosts (e.g. `picsum.photos`) | renders with image nodes | an HTTPS GET to the URL |

9design runs no server and collects no telemetry.
