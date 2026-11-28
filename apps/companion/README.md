# 9design companion

The companion app for **9design**, the AI design agent for Figma. The 9design plugin is a thin client; this app runs on your own computer and does the work: it talks to the model you pick, lays out designs in your local Chrome, downloads icons and photos, and keeps your sessions, memory and skills in `~/.9design`. There is no 9design server and no account.

## Install

Requires Node.js 22 or newer, and Google Chrome, Chromium, Microsoft Edge or Brave (or run `9design browser install` once).

```bash
npm i -g @9design/companion
9design
```

`9design` starts the companion on `localhost:7777` and prints a pairing token. Open the 9design plugin in Figma, paste the token, then connect a model in the plugin: an Anthropic, OpenAI or Gemini API key, an OpenAI-compatible endpoint, or Claude Code / Codex if you have them installed and signed in.

## Commands

```bash
9design                 # start the companion
9design token           # print the pairing token
9design doctor          # check the browser, models, port, keys and version
9design browser install # download a browser for laying out designs
9design service install # start the companion at login (macOS)
```

## Privacy

Prompts, sessions, memory and settings stay on your computer; API keys are kept in your system keychain. The prompt and the design context go only to the model provider you choose. See the privacy notes in the 9design repository.
