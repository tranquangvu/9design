# Data layout

9design follows Claude Code's model: things about the **project** travel with the project, and things about **you** stay on your machine.

## On your machine: `~/.9design/` (override with `NINEDESIGN_HOME`)

```
~/.9design/                         mode 0700
├── config.json                     mode 0600: token, apiKey, model, effort, port
├── INSTRUCTIONS.md                 optional: your preferences for every project (≈ ~/.claude/CLAUDE.md)
└── projects/
    └── <projectId>/
        ├── PROJECT.md              optional: brief for this Figma file
        └── sessions/
            └── <sessionId>.json    full API transcript + title + timestamps
```

- Sessions are written atomically (temp file + rename).
- Session files hold the verbatim transcript, including thinking blocks, so a resumed session continues exactly where it stopped.
- Screenshots are part of tool results and are therefore stored in the session file. Long sessions with many screenshots can get large (see roadmap).

## In the Figma file

| Key | Where | Purpose |
| --- | --- | --- |
| `9design:projectId` | `figma.root` plugin data | Maps the file to `~/.9design/projects/<projectId>`. Collaborators see the same id |
| `9design:generated` | root node of each render | Marks layers created by 9design |

Plugin data is visible to anyone who opens the file with this plugin, so nothing private is stored there.

## In Figma's client storage

`figma.clientStorage` (per user, per machine) holds only the **pairing token**. It is never synced and never written to the file.

## Not stored anywhere by 9design

- Your API key never leaves `config.json` except in requests to `api.anthropic.com`.
- 9design runs no server and collects no telemetry.
