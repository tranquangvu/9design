# Privacy

Last updated 5 December 2026.

> The published copy of this policy is <https://9design.vercel.app/privacy> (`apps/landing/src/app/privacy/page.tsx`), which is the URL the
> Figma Community listing and its data security form point to. The two say the same thing: change both.

9design has two parts: a Figma plugin, and the 9design companion app that runs on your own computer. There is no 9design server and no 9design account. We collect nothing.

## In short
- **No server, no account.** Everything 9design keeps is on your computer or in your Figma file.
- **No analytics or telemetry.** Neither the plugin, the companion nor the website counts, tracks or reports how you use them.
- **You choose who sees your work.** Prompts go only to the model you pick, with your own API key or your own Claude Code or Codex plan.
- **Open source.** Every request listed below can be checked in the source code.

## Where your data goes

### Kept on your computer
- Your designs, prompts and chat sessions, project briefs, memory, skills, exports, evals and spend totals are stored in `~/.9design` on your computer, as plain files you can read.
- API keys, the Figma token and photo service keys are stored in your operating system's keychain, or in `~/.9design/config.json` (readable only by you) when there is no keychain. They are never sent to the plugin or written to logs.
- The plugin talks only to the companion on `localhost`, after you pair them with a code. It has no other network access. Its pairing token, window size and preferences are kept in Figma's own storage for the plugin, on your device.
- When you use Claude Code or Codex, the files a turn needs are written to `~/.9design/run`, readable only by you, and deleted when the turn ends.

### Sent out, only when you use it
- **The model you pick for a prompt.** It receives the prompt, the context the agent needs (the selected layers, screenshots of the design, the project brief, your memory and instructions, attached images) and the tool results.
  - With an API key, this goes directly from the companion to that provider (Anthropic, OpenAI, Google, or the OpenAI-compatible endpoint you set), under your agreement with them.
  - With Claude Code or Codex, the CLI you installed sends it, under your plan with that vendor.
- **Fonts and icons.** Google Fonts (fonts.googleapis.com, fonts.gstatic.com) and Iconify (api.iconify.design), fetched to draw designs.
- **Images in designs.** Images are downloaded from the public https URLs in the design. When you add a key, photos come from Unsplash or Pexels, which receive the search terms; Unsplash is notified when a photo is used, as its terms require. Without a key, placeholder photos come from Lorem Picsum (picsum.photos).
- **Illustrations.** They are made by the model you chose for the prompt. With an OpenAI or Gemini model, an illustration's description is sent to that provider's image model, with the same key. Any other model draws them itself as vectors, so nothing extra is sent.
- **Brand import (`/brand`).** The companion fetches the website you name and its stylesheets.
- **Design references.** When the agent looks at real UI for reference, the companion opens pages of the built-in reference sites (shadcnspace.com, shadcnblocks.com, motionsites.ai) and of sites you saved or linked yourself, in a separate headless browser that keeps no cookies and signs in nowhere. Once a week it also reads the listing pages of the built-in sites to keep a local catalog, one page at a time and honoring robots.txt; turn this off in the Project panel or with `NINEDESIGN_REFERENCE_SYNC=off`. Pages already seen are kept in `~/.9design` for two weeks.
- **The Figma API, with your token.** Only when you add a Figma token: to read and reply to the file's comments (`/comments`) and to list the components and styles of the team libraries your file uses. The token goes only to api.figma.com.
- **Skills from GitHub.** When you install a skill from a GitHub link, the companion downloads its files from api.github.com and raw.githubusercontent.com. Skills are text: nothing in them is ever run.
- **The layout browser.** 9design lays designs out in Chrome, Edge or Brave if you have one. If not, it downloads Chrome Headless Shell once (about 100 MB) from Google's Chrome for Testing servers into `~/.9design/browsers`.
- **Update checks.** The companion asks the npm registry for the latest version. Turn this off with `NINEDESIGN_UPDATE_CHECK=off`.

Code you export (React or HTML) loads its icons from Iconify when you open it; that happens in your own browser or app, not through 9design.

## In the Figma file
- The plugin stores a project id and, for your team, the team kit (design system, project brief, project memory, project skills) in the file's plugin data. Everyone with access to the file can read it.
- The design system 9design sets up lives in the file as ordinary variables, styles and components, like anything you make by hand.
- Your keys, personal instructions and personal memory are never stored in the file.

## This website
- No analytics, no tracking scripts and no cookies.
- Your light or dark theme choice is saved in your browser's local storage, and nowhere else.
- The site is hosted on Vercel, which, like any web host, handles the requests your browser makes to load it.

## Deleting your data
- Delete `~/.9design`. That removes your sessions, projects, memory, skills, exports and the downloaded layout browser.
- Remove the keys from your keychain (entries named like `anthropic-api-key`, `figma-token`, `unsplash-photo-key`).
- On a Mac where you set the companion to start at login, run `9design service uninstall` first.
- Remove the plugin in Figma to clear its saved pairing token and preferences. The team kit stays in each Figma file until you delete those layers or the file.

Questions, or something here that does not match what you see? Open an issue on GitHub. Every change to this file is public in its history.
