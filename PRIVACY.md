# Privacy (draft)

> Draft for the owner to review before publishing. Not legal advice.

9design has two parts: a Figma plugin, and the 9design companion app that runs on your own computer. There is no 9design server and no 9design account. We collect nothing.

## What stays on your computer
- Your designs, prompts and chat sessions, project briefs, memory, skills, exports, evals and spend totals are stored in `~/.9design` on your computer.
- API keys, the Figma token and photo service keys are stored in your operating system's keychain, or in `~/.9design/config.json` (readable only by you) when there is no keychain.
- The plugin talks only to the companion on `localhost`. It has no other network access.

## What leaves your computer, and only when you use it
- **The model you pick for a prompt.** It receives the prompt, the context the agent needs (the selected layers, screenshots of the design, the project brief, your memory and instructions, attached images) and the tool results.
  - With an API key, this goes directly from the companion to that provider (Anthropic, OpenAI, Google, or the OpenAI-compatible endpoint you set), under your agreement with them.
  - With Claude Code or Codex, the CLI you installed sends it, under your plan with that vendor.
- **Fonts and icons.** Google Fonts (fonts.googleapis.com, fonts.gstatic.com) and Iconify (api.iconify.design), fetched to draw designs.
- **Images in designs.** Images are downloaded from the public https URLs in the design. When you add a key, photos come from Unsplash or Pexels, which receive the search terms; Unsplash is notified when a photo is used, as its terms require.
- **Brand import (`/brand`).** The companion fetches the website you name.
- **Figma comments (`/comments`).** The companion reads and replies to the file's comments through the Figma API with your token.
- **Update checks.** The companion asks the npm registry for the latest version. Turn this off with `NINEDESIGN_UPDATE_CHECK=off`.

## In the Figma file
- The plugin stores a project id and, for your team, the team kit (design system, project brief, project memory, project skills) in the file's plugin data. Everyone with access to the file can read it.
- Your keys, personal instructions and personal memory are never stored in the file.

## Deleting your data
Delete `~/.9design`, and remove the keys from your keychain (entries named like `anthropic-api-key`, `figma-token`, `unsplash-photo-key`).
