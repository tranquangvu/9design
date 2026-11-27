# QA in Figma desktop — 2026-11-28

Setup: `pnpm build`, companion with a temp `NINEDESIGN_HOME` and `NINEDESIGN_KEYCHAIN=off`, new Figma design file, plugin imported from `apps/plugin/manifest.json`, Claude Code + Sonnet 5.5.

Status: all 6 tests run. Nothing fixed yet.

| # | Test | Result |
|---|---|---|
| 1 | /selftest | ✅ 15 pass, 0 fail, 1 skip — but a red plugin error toast (B1) |
| 2 | Habit tracker iPhone screen | ✅ status bar, home indicator, tab bar in "Fixed"; Overflow Vertical; scrolls in Present with bars fixed — ⚠️ transparent status bar (B4) |
| 3 | Responsive yoga landing | ✅ Desktop/Tablet/Mobile; "bigger hero title" on Mobile → 3 updated in place, none added; hand edit + `/responsive sync` → all widths updated in place (slow: U6) |
| 4 | Design system App platforms iOS + Android | ✅ iOS Button/Switch/List row and M3 Button/Chip/Switch/FAB on the Design System page — ⚠️ List row title wraps (B7) |
| 5 | iPhone recipe flow with a sheet | ✅ push from the right, Back, instant tab switch, sheet slides up — ❌ sheet close does nothing / jumps to another tab (B9); ❌ check_design broken in every review (B10); stray "Temp" page (B8) |
| 6 | Undo + check_design safe-area | ✅ Undo AI changes reverts the turn; ✅ safe-area finding — ⚠️ false positives (B11) |

Priority: B10 (check_design dead once a design system exists) → B9 → B2 → B5 → B1, B4, B7, B8, B11 → B3, B6.

## Bugs

### B10 (critical) — check_design fails on every frame that contains a component instance
- Error (verbatim): `in get_mainComponent: Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- Where: `apps/plugin/src/main/check.ts:374` (`interactive()` reads `n.mainComponent` synchronously).
- Impact: once a design system is applied, kit markup becomes instances, so every `check_design` call fails. In test 5 (recipe flow) it failed in every review round on all 4 pages; reviews ran on screenshots only (no contrast, tap-target or safe-area measurements). Test 2 (before the design system) was fine.
- Why selftest missed it: its check_design frame has no instances.
- Fix: resolve main components with `await getMainComponentAsync()` (collect instances first, or make the walk async), and add an instance to selftest's check_design frame. Grep for other sync `mainComponent` reads.

### B1 — Plugin error after /selftest: "in off: The node with id "1:2" does not exist"
- Where: `apps/plugin/src/main/code.ts:62` (`watchPage`).
- Repro: run `/selftest` in a new file. The scratch page becomes the current page, then cleanup removes it. On the next `currentpagechange`, `watched.off("nodechange", …)` runs on the removed page and Figma throws. Red error toast stays on screen.
- Fix: skip or guard the `off` when the page is gone (`if (watched && !watched.removed) watched.off(…)`, or try/catch), and set `watched = null` before deleting the scratch page.

### B2 — Review issues are numbered from 0 for the reviewer, but verdicts are 1-based
- Where: `apps/companion/src/review.ts:99` — `previous.map(issueLine)` passes the array index (0-based) as `n`; `applySubmission` reads `open[v.issue - 1]` and the schema says `issue: min(1)`.
- Seen: round-2 reviewer wrote "The review tool numbers issues from 1, so your issues 0–6 are recorded as 1–7". It compensated this time; a model that doesn't will shift every verdict by one (and verdict 0 fails validation).
- Seen again in tests 3 and 5. In test 5 it caused a wrong result: "The form rejected number 0, so I listed it as an open P1" — a fixed issue was re-filed as open.
- Fix: `previous.map((i, k) => issueLine(i, k + 1))`. Add a test that the prompt's numbers match `verdicts` indices.

### B3 — Markdown not rendered in chat (minor)
- Seen: assistant text shows raw `**ship**`.
- Fix: render basic inline markdown (bold, code) in assistant messages, or tell the model to write plain text.

### B4 — Fixed iOS status bar is transparent; scrolled content collides with time/battery
- Where: `apps/companion/src/devices.ts:54` — the "Status bar" fixed div has no background.
- Repro: test 2 (habit tracker), Present on iPhone 16, scroll: the green progress card slides under "9:41" and the signal/battery icons.
- Fix: give the status bar the screen's background (read the body/root background, or a `--status-bar-bg` var the model can set), or a translucent fill + background blur like iOS. Tab bar already has a fill.

### B5 — Chat stuck on "Working…" forever after the companion restarts mid-turn; Stop does nothing
- Where: `apps/plugin/src/ui/App.tsx:223` (busy is cleared only by `turn_end`); `apps/companion/src/server.ts:367` (`abort` with no running turn sends nothing back).
- Repro: send a prompt, kill/restart the companion while it runs. Plugin reconnects, but the turn is gone: "Working…" spinner stays, Stop is a no-op, New session and the model picker stay disabled. Only closing and reopening the plugin recovers.
- Fix: (a) UI: on socket close/reconnect, end the running turn locally ("Connection lost — the turn was stopped") and clear busy/flow/review state; (b) companion: on `abort` with no turn, reply with `turn_end` (`stopReason: "aborted"`) so Stop always unsticks the UI.

### B6 — Per-turn run directory left behind after the companion is killed (minor, security hygiene)
- Seen: `~/.9design/run/<uuid>/` with `mcp.json` (per-turn token) and `system.md` from the killed turn survived the restart.
- Fix: on startup, delete everything under `run/` (no turn can be live in a fresh process).

### B7 — iOS List row component: "Title" wraps into "Tit / le"
- Where: the component sheet's iOS section (`apps/companion/src/design/components.ts` / `mobileKit.ts:116`); `.ios-row-title` is `flex-1 truncate` (`mobileKit.ts:29`).
- Seen: test 4, Design System page → Components · Vega → iOS: the List row title renders as a narrow text box that wraps after 3 letters, instead of filling the row with an ellipsis. Screens that use `ios-row` instances inherit it.
- Fix: check what `convert.ts` makes of `flex-1` + `truncate` (overflow hidden, nowrap, ellipsis) on a span: it should become a FILL-width, single-line text with `textTruncation: "ENDING"`, not a fixed width with wrapping. Add a convert test for this box.
- Also check: a large empty band under the Button row in the same sheet (≈200px of blank space before "Badge").

### B8 — The agent leaves a scratch page ("Temp") in the user's file
- Seen: test 5 (recipe flow). The model created a page "Temp" for a "photo test" (via `organize`, the only page-creating tool it has) and left it; its own reply says the empty "Temp" page is still in the file. There is no tool to delete a page, so it can't clean up.
- Fix: tell the model in `BASE_SYSTEM`/tool description not to create pages for experiments (render beside the work, then delete the node), and/or have `organize` refuse page names like Temp/Test/Scratch unless the user asked. Optionally let the turn end remove empty pages the turn created.

### B9 — The close button of a sheet/modal is wired as BACK, so it does not close the sheet
- Where: `apps/plugin/src/main/flow.ts:54` — `data-link="back"` always becomes `{ type: "BACK" }`, also on pages with `presentation: "sheet"` or `"modal"` (opened as OVERLAY).
- Repro (test 5, recipe flow, Present on iPhone 16): Restart → Home → filter button → Filters sheet slides up ✓ → tap ✕: nothing happens. After Home → Profile tab → Home tab → Filters → ✕: the prototype jumps to Profile (BACK walks the history under the overlay).
- Fix: on a page whose presentation is not "screen", turn `back` into `{ type: "CLOSE" }`. Related: tab-bar links use NAVIGATE, which pushes history, so a later BACK can land on another tab; consider SWAP (or no history) for tab switches.

### B11 — check_design false positives on device screens
- Test 6 (habit tracker, a scrolling iPhone screen with a fixed tab bar): 5× P1 `text-occlusion` "Covered by the tab bar" for habit rows that are simply below the fold — they scroll into view. Also P3 `off-scale-spacing` for the 59px top / 34px bottom padding, which are the device safe areas.
- Fix: in `check.ts`, skip occlusion by fixed layers for content inside a scrolling frame (or only flag content that can't scroll clear of them), and exempt padding equal to the device safe-area insets.
- The real finding worked: P1 `safe-area` "Saturday, November 28 sits under the status bar".

### B12 — /selftest fails on a Figma Starter file that already has 3 pages
- Seen while re-testing: every `render` step failed with `in createPage: The Starter plan only comes with 3 pages.` (Page 1, Design System and the stray "Temp" page from B8). Selftest reported a wall of ✕ with no explanation in the chat.
- Fix: when `createPage` hits the plan limit, run the selftest in a scratch section on the current page (and remove it afterwards), or report the limit clearly. `organize` and the design-system page hit the same limit.

## UX

### U1 — Long turns show only "Working…"; show the design while it is being written
- Today: Claude Code runs with `--include-partial-messages` (`apps/companion/src/cli/claudeCode.ts:39`), but `claudeCode.ts:88` keeps only `text_delta`; the `input_json_delta` of the `render_html` call (the HTML itself) is dropped. Same for API providers (Anthropic already uses `eager_input_streaming`).
- Proposal: accumulate the partial tool input for `render_html`, extract the `html` string so far, and every ~2–3 s render it in the existing headless Chrome (same locked-down page) to a small JPEG; send it to the plugin as a "draft preview" under the Working… line. Cheaper first step: show progress text (KB written, section names / `data-name`s seen so far).

### U2 — Prototype device stays "No device" for device screens
- After an iPhone screen is designed, the page's prototype device is still "No device"; Present shows a bare frame until the user picks iPhone 16 by hand. Check whether the plugin API can set it; otherwise mention it in the reply.

### U3 — The Figma viewport does not follow the work
- Today: while the agent draws, edits or fixes (render, update, review fix rounds, flow pages, responsive versions), the view stays wherever the user left it. In test 3 the three landing frames appeared at 11% zoom, partly behind the plugin window; the fix round edited layers that were off screen.
- Proposal: after each canvas-changing tool, scroll and zoom to the nodes it touched (`figma.viewport.scrollAndZoomIntoView(nodes)` in the plugin's tool handler), at most once every few seconds so the view doesn't jump on every small update. Skip it when the user has moved the view or changed the selection during the turn, and add a setting to turn it off.

### U4 — Without a photo key, the review spends rounds on photo content it cannot fix
- Test 3 (yoga landing, no Unsplash/Pexels key): 3 review rounds, ended 22→23/32 "fix" with open P2/P3 issues that are all about photo subjects (teacher portraits don't match, a "yoga teacher" holding a camera). Fix rounds swapped placeholders and introduced new photo issues.
- Proposal: when photos are placeholders (no key), tell the reviewer to judge photo slots only by size/crop/placement, not subject, and don't let photo-subject issues block "ship". Mention once in the reply that a photo key gives matching photos.

### U5 — Everything lands on the current page
- By design the agent draws on the open page; jobs go into a Section there, pages only come from `/organize`. After tests 2–3, the habit tracker and the yoga landing share Page 1. Consider a new page per large job (flow, responsive, explore), or asking when the page already holds other designs.

### U6 — `/responsive sync` for a one-line text edit costs a full redraw plus a full review
- Test 3: hand edit of the Mobile hero title → `/responsive sync` passed (all three widths got the new text, stayed in place), but it took ~5 min: one 12.8k-token redraw turn, then 3 review rounds with fix turns.
- Proposal: when the diff between the edited version and the source is text-only (or a few properties), apply it with `update` on the matching layers of the other widths instead of redrawing, and skip the auto review for sync (or review once without fix rounds).

### U7 — Stale review card after a later edit turn
- After "make the hero title bigger" (no new review), the previous turn's Design review card (22→23 · fix) stayed on screen as if it described the new state.
- Proposal: collapse or mark the card "from an earlier turn" once a new turn changes the canvas.

### U8 — The /selftest report is a toast that disappears after 4 seconds
- `server.ts` sends the report as a `notice`; the UI shows notices as a 4s toast, so a long report is easy to miss and is not kept in the chat.
- Proposal: post the report as a chat item (assistant or info) so it stays.

## Fixes on branch `fix/qa-2026-11-28` (not committed)

| Bug | Fix | Verified |
|---|---|---|
| B10 | `check.ts` resolves instance names with `getMainComponentAsync`; selftest gets a check on a frame with instances | ✅ in Figma: check_design runs on the recipe flow section (was an error) |
| B9 | `flow.ts`: `data-link="back"` on a sheet/modal page → `CLOSE` | ✅ in Figma: new 2-screen notes flow; the sheet's Close button is "Tap → Close overlay", and ✕ in Present returns to the list |
| B2 | `review.ts`: issues numbered from 1 in the reviewer and fix prompts | ✅ `test/review.test.ts` |
| B5 | UI ends a running turn when the connection drops; companion answers `abort` with `turn_end` when nothing runs | ✅ server e2e test; UI part not exercised in Figma |
| B1 | `code.ts`: skip `off()` on a removed page | build only (selftest blocked by B12) |
| B4 | `convert.ts` `solidBehind`: on a scrolling screen the status bar takes the solid color behind it at rest | ✅ e2e html tests (white screen → filled; gradient header → transparent) |
| B7 | `convert.ts`: no spacer next to a growing (`flex-1`) item | ✅ e2e html test; `9design convert` shows Title fill, no Spacer |
| B8 | `organize` description: no pages for tests/scratch | prompt only |
| B11 | `check.ts`: occlusion by fixed layers judged per scrolling frame at both scroll ends; safe-area padding exempt from the spacing scale; text beyond a scrolling frame is not "cut off" | ✅ in Figma: habit tracker and recipe flow lose all scroll/safe-area false positives |
| B3 | Chat renders fenced code, tables, **bold** and `code` (`ui/markdown.ts`, React elements only) | ✅ `apps/plugin/test/markdown.test.ts` |
| B6 | Companion removes `run/` once it owns the port | ✅ server e2e test |

Second round:

| Item | Fix | Verified |
|---|---|---|
| B12 | Selftest falls back to the current page when `createPage` hits the plan's page limit and removes only its own "Selftest…" frames (`selftest_cleanup.nodeIds`) | ✅ in Figma (3-page Starter file): 16 passed, 0 failed, 1 skipped; no Selftest frames left; unit test |
| U8 | Multi-line notices (the /selftest report) are kept in the chat; one-line notices stay toasts | ✅ in Figma |
| U7 | Sending a new prompt marks the previous review card "Earlier review" and folds it | build only |
| U4 | Without a photo key the reviewer is told photos are placeholders: judge size/crop/placement, not subject | ✅ `review.test.ts` |
| U3 | After render/update/duplicate the viewport scrolls to the touched top-level frame (at most every 2.5s; stops for the turn once the user moves the view; never switches pages) | ✅ in Figma: the view moved to the new pricing frames while they were drawn |
| U2 | The Plugin API cannot set the prototype device; after the first device screen per project the companion shows "Prototype → Device → iPhone 16" | build only |

Third round:

| Item | Fix | Verified |
|---|---|---|
| U1 | `preview.ts`: follows `render_html` input as it streams (Claude Code stream-json and the Claude API), lays out the HTML so far every ~2.5s in headless Chrome (design-system CSS, device chrome, nothing fetched) and sends a ~420px JPEG as `draft_preview`; the plugin shows it under "Drafting…" until the call is complete | ✅ in Figma: "A pricing page…" showed 2 plans after ~20s, 3 plans and the comparison table 10s later, and cleared when the render started; unit tests + a Chrome e2e test. OpenAI/Gemini: no preview yet |

| U6 | `/responsive sync` for copy-only hand edits: the edited version is compared with its snapshot (`textOnlyEdits`); the same texts are updated in the other versions and in the source (`applyTextEdits`), no model turn. Anything beyond copy still goes to the model. Also: snapshots are read one frame per call (a shared `get_selection` read was cut at 400 nodes, which broke both this and `<designer_edits>`), truncated frames are not snapshotted, tracked frames are refreshed after every turn (the model's own updates were reported as designer edits), the versions of a selected responsive design are tracked, and a snapshot is found in recent sessions when the plugin was reopened | ✅ in Figma: hand edit of the Mobile pricing title → `/responsive sync` → "update 2 changes", no model turn, all 3 widths and the source have the new title; unit + e2e tests |

Not done: U5 (page per job, needs a product decision), U6 (text-only `/responsive sync`), the blank band under the Button row in the component sheet.

## Notes
- "New Design file" from the Recents page created the file in "Team project", not Drafts (Figma's default team). Not a 9design bug.
