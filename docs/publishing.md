# Publishing

Two things ship: the **companion** (an npm package with the `9design` command) and the **Figma plugin** (Figma Community). Neither is published yet. This is the checklist for when the owner decides to.

## Before any release
- [ ] `pnpm typecheck && pnpm test && pnpm build` clean.
- [ ] `/selftest` passes in Figma desktop (current version). Go through [qa-checklist.md](qa-checklist.md).
- [ ] `pnpm eval` on the default model: the score is not lower than the last release's.
- [ ] Versions bumped together: `apps/companion/package.json`, `apps/companion/src/version.ts`, and `PROTOCOL_VERSION` when the protocol changed incompatibly.
- [ ] Decide the license (none is set) and add `LICENSE` plus the `license` field.

## Companion on npm
The package is `@9design/companion`, with the `9design` binary (`dist/9design.mjs`, one bundled file plus the built-in `skills/`).
1. In `apps/companion/package.json`:
   - remove `"private": true`;
   - add `"files": ["dist", "skills"]`, `"engines": { "node": ">=20" }`, `"publishConfig": { "access": "public" }`, a description, a repository and the license.
2. `pnpm --filter @9design/companion build`, then `npm pack` and inspect the tarball. It must contain no `test/`, no `.tmp/` and no keys.
3. `npm publish` from `apps/companion`.
4. Users install it:
   - `npm i -g @9design/companion` (or `npx @9design/companion`);
   - then `9design` to start;
   - `9design doctor` to check the setup;
   - `9design service install` to start at login (macOS).
5. Update checks. The companion asks the npm registry for the latest version at startup, and `doctor` does too (`NINEDESIGN_UPDATE_CHECK=off` disables both). The plugin shows a banner when a newer one exists.

## Plugin on Figma Community
1. Create the plugin in Figma: Plugins → Development → New plugin. Copy the real `id` into `apps/plugin/manifest.json` (now `9design-dev`).
2. Network access. The plugin only talks to the companion on `localhost:7777`. Check the current review rules for local-server plugins. If `localhost` is not accepted in `allowedDomains` for published plugins, document that the plugin must be used in development mode, or move it to `devAllowedDomains` plus a hosted relay, which is a product decision. Never widen it to arbitrary domains.
3. Listing:
   - name, tagline, description;
   - a cover (1920×960) and 3-5 screenshots: generate, review card, flows, /responsive, handoff;
   - a short video;
   - the requirement: "needs the free 9design companion app on your computer".
4. Privacy and data use. Link [PRIVACY.md](../PRIVACY.md). Figma asks what data leaves the file: designs go to the companion on the user's own computer, and from there to the model provider the user picked.
5. Build `apps/plugin/dist` and publish from Figma desktop: Plugins → Manage plugins → Publish.
6. After publishing, install it from the Community page, pair it with a fresh companion and run `/selftest`.

## Support
- `9design doctor` output and the plugin's chat log are what to ask for in bug reports.
- The data directory is `~/.9design`: projects, sessions, memory, skills, exports, evals, spend.
