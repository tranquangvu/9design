# Publishing the plugin to the Figma Community

> **Status:** Figma did not approve 9design (December 2026). Its review guidelines generally turn down general-purpose AI chat with the user's own API key and plugins that expose an MCP server or programmatic AI access to Figma files. Until the product changes, people build the plugin from the repository and import it as a development plugin (see the [setup guide](https://9design.vercel.app/setup)). Publishing privately to an organization (Organization or Enterprise plan) skips the Community review. The rest of this page is kept for a future submission.

Figma shows a development plugin (imported from `manifest.json`) with a placeholder `</>` icon in the Tools list and on the plugin window, and the manifest has no field for an icon. The icon and the cover image are set in Figma's publish dialog. This page is the checklist and the copy for that dialog.

Publishing is done by the owner, from the Figma desktop app, with two-factor authentication on the Figma account. On the Starter and Professional plans a plugin can only be published to the Community (public, reviewed by Figma; the review can take up to two weeks). Sharing privately inside an organization needs the Organization or Enterprise plan.

## Release check

Run `pnpm release:check` before every release. It builds everything, then checks what would ship: the companion's version (package.json, `src/version.ts` and `9design --version` agree), the npm tarball (bundle, license notices, skills, README, LICENSE, CREDITS; no sources, tests, source maps or secrets; size), the plugin build (Zod-free `code.js` without `fetch`, network access only to localhost, the publish dialog's icon and cover). It ends with what still needs you.

## Before publishing: blockers

1. **People must be able to install the companion.** The plugin does nothing without the companion on `localhost:7777`, and Figma's reviewers test the plugin. The companion is on npm as `@9design/companion` (`npm i -g @9design/companion`, then `9design`), so a reviewer can install it; see [Publishing the companion to npm](#publishing-the-companion-to-npm).
2. **Subscription CLIs.** Running the user's own Claude Code or Codex headless is not explicitly covered by those vendors' terms (see the README's Terms note). Decide whether the published build keeps that option.
3. ~~**Privacy policy.**~~ Done: the policy is at <https://9design.vercel.app/privacy>. `PRIVACY.md` carries the same text; change both. The landing site is a Vercel project (`vercel.json` at the repository root builds `apps/landing` and serves its static export), connected to the GitHub repository, so a push to `main` redeploys it.

## In the publish dialog

Open a file in Figma desktop, then Figma menu → Plugins → Manage plugins → `…` next to 9design → Publish.

The dialog has four steps, and it says at the bottom what still blocks the Publish button. Without two-factor authentication on the Figma account it reads *"You must enable two-factor authentication to publish."*: every step can be filled in, and only the last button is refused.

### Plugin id

Figma issued `1710959209351547653`, and `apps/plugin/manifest.json` carries it: every later update is published to that id, so leave it alone.

It came from the last step of the publish dialog, which shows the manifest's placeholder as *"Invalid ID in manifest.json"* next to a **Generate ID…** button. The button only prints the id for you to copy; it does not touch the file, so paste it into the manifest yourself and rebuild (`pnpm build`) before publishing.

### Describe your resource

- **Name:** 9design
- **Tagline:** Describe a screen. Get real Figma layers, built on your design system.
- **Category:** Design tools → Content generation. "Design tools" is a parent with a submenu; the plugin generates designs, so Content generation fits it better than Product and brand or Prototyping & animation.
- **Description:**

  > Describe a screen, a flow or a change, and 9design draws it on your canvas as real, editable Figma layers: auto layout, text styles, variables and instances of your own components.
  >
  > - **Your design system, not a lookalike.** It sets up a design system for the file (colors, spacing, radius and type as variables named like Tailwind classes, text styles, components) and binds every design to it. Controls are instances of your components, icons are icon components, and repeated blocks such as headers, cards and rows become components reused on every page.
  > - **Web and app screens.** Responsive pages at every breakpoint, app screens on iPhone, Android and iPad with real system bars, multi-page flows wired as a prototype.
  > - **Reviewed before you see it.** A second pass screenshots and measures each design and fixes cut-off text, contrast, uneven cards and misaligned buttons.
  > - **Edits, not just generation.** Select layers and ask for a change.
  > - **Your model, your keys.** Use your own Anthropic, OpenAI or Gemini API key or an OpenAI-compatible endpoint. Everything runs through a small companion app on your own computer; there is no 9design server or account.
  >
  > **Setup:** install and start the companion (`npm i -g @9design/companion`, then `9design`), open the plugin and type the pairing code the companion shows, then add a model.

### Choose some images

- **Icon:** `assets/brand/figma-icon-128.png` (128×128)
- **Thumbnail:** `assets/brand/figma-cover.png` (1920×1080)
- **Carousel (optional, up to nine):** screenshots of the plugin next to designs it made, e.g. the chat with a finished design, the design system page, a responsive page at three widths.
- **Playground file (optional):** a Figma file with a design system already applied, so people can try edits right away.

### Data security (draft answers, to check against the final build)

| Question | Answer |
| --- | --- |
| Does the plugin access the network? | Only the companion app on the user's own computer (`http://localhost:7777`, `ws://localhost:7777`), as declared in `networkAccess`. |
| Does the plugin collect or store user data on a server you control? | No. There is no 9design server. Prompts, sessions, memory and settings stay on the user's computer (`~/.9design`); keys are in the OS keychain. |
| Is data sent to third parties? | Only by the companion, and only for what the user asks: the prompt and design context to the model provider the user picked (with the user's own key or CLI), fonts and icons (Google Fonts, Iconify), photos (Unsplash or Pexels with the user's key), the website named in `/brand`, reference sites the agent looks at, Figma comments (with the user's Figma token), and an npm version check. See <https://9design.vercel.app/privacy>. |
| Is file content read? | Yes, the layers the agent works on (selection, page structure, screenshots) are read and sent to the model the user chose. |
| Is anything stored in the Figma file? | A project id and the team kit (design system, project brief, project memory, project skills) in the file's plugin data. Never keys or personal instructions. |

### Add the final details

- **Network access** shows as *Restricted network access* (two localhost entries). The manifest's `reasoning` explains them.
- **Permissions:** `teamlibrary`, to read the variables of the team libraries enabled for a file, so designs bind to a team's own library tokens.
- **Privacy policy:** <https://9design.vercel.app/privacy>.
- **Support contact:** the owner's choice.
- **Comments:** the owner's choice (allowed by default).
- **Publish to:** Community (Public) is the only choice on this plan.
- **Community profile handle:** the first publish also asks for `figma.com/@handle` (up to 15 characters), the owner's public Community profile. It is the owner's to pick.
- **Author (Share as):** the owner picks the individual account or the team; the listing carries that name.
- **Community Terms of Service:** the owner ticks it. So is the "I agree to share this information" box that opens the data security questions in step 3.

## After approval

- Put the Community link in the README.
- Updates: bump the version, `pnpm build`, then Manage plugins → `…` → Publish new version.

## Publishing the companion to npm

`apps/companion` is a publishable package: everything is bundled into `dist/9design.mjs` (only the native keychain module stays an optional dependency), the bundled packages' licenses travel in `dist/9design.mjs.LEGAL.txt`, and `prepack` builds it. The bundle is minified. `npm pack` gives a tarball with the bundle, the built-in skills, `README.md`, `LICENSE` (MIT) and `CREDITS.md`.

`@9design/companion` is published (latest 0.8.1): the `9design` organization exists on npm and the package is public. Publishing made the companion's code readable (minified JavaScript, under the MIT license) even though the repository stays private.

Publish (from the repository root; npm asks for the one-time code of your npm account):

```bash
npm login
pnpm --filter @9design/companion publish --access public
```

Both steps wait at `Press ENTER to open in the browser…` and the login session expires after about a minute, so press it right away: a timeout ends with `404 … /-/v1/done` and nothing is published.

`pnpm publish` (unlike `npm publish`) refuses a dirty working tree and checks the branch; run it on `main` after committing. It also substitutes `workspace:*`, which needs every workspace package it reads to carry a `version` — `pnpm release:check` does not exercise that path, so a `pnpm publish --dry-run` is the way to catch it before a release. Later releases: bump `version` in `apps/companion/package.json` and `apps/companion/src/version.ts`, add the release to `CHANGELOG.md`, run `pnpm release:check`, commit, publish again.
