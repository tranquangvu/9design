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

### B13 — "Undo AI changes" is offered after /selftest and would bring its frames back
- Where: `apps/plugin/src/main/code.ts` — every tool outside `READ_ONLY` sets `turnChanged`, so `turn_end` offers Undo; /selftest draws and then removes its own frames in the same turn.
- Seen: after /selftest the chat shows "Undo AI changes". Pressing it runs `figma.triggerUndo()` on the last commit, i.e. it undoes the cleanup and the "Selftest…" frames reappear.
- Fix: commands that leave the canvas as they found it (/selftest) end the turn without offering Undo (e.g. `turn_boundary` with `changed: false`, or the companion tells the UI the command restored the canvas).

### B14 — Non-image attachments are dropped without a word
- Where: `apps/plugin/src/ui/App.tsx:616` (`addFiles` skips anything that is not `image/*`); the picker is `accept="image/*"` and at most 4 images are kept, also silently.
- Repro: drop a PDF, a .md file or a folder on the composer: nothing happens, no message.
- Fix: say what was skipped and why ("Only images can be attached (PNG, JPEG…); skipped spec.pdf"), and say when the 4-image limit drops some.

### B15 — "Undo AI changes" stays visible after switching to a new (or another) session
- Where: `apps/plugin/src/ui/App.tsx:288` — `newSession()` (and loading another session) resets items, flow and review but not `undoAvailable`.
- Seen: a fresh "New session" with an empty chat shows "Not what you wanted? · Undo AI changes". Pressing it undoes the last turn of the previous session, which the user cannot see.
- Fix: hide the bar when the session changes (the Figma undo step stays available with Cmd+Z), or keep it but name the turn it undoes ("Undo "A pricing page…"").

### B16 — White scrollbar track on hover in Figma's dark theme
- Where: `apps/plugin/src/ui/index.css` sets no `color-scheme` and no scrollbar styling, so the iframe is treated as a light page and Chromium draws light scrollbars.
- Seen: dark theme, chat log: hovering or scrolling shows a white/light-gray scrollbar track beside the messages (screenshot from the owner).
- Fix (decided: shadcn's scroll area):
  - Add shadcn's `ScrollArea` in its Base UI version (`@base-ui/react/scroll-area`, already in `@base-ui/react` 1.9.0) as `components/ui/scroll-area.tsx`, with `cn-*` classes replaced by utilities and the thumb in theme tokens (e.g. `bg-border`, hover `bg-muted-foreground/40`); thin, overlaid, shown on hover and while scrolling.
  - Use it for the four scroll containers: the chat log (`App.tsx:423`), the panel body (`Panel.tsx:17`, covers Design system, Skills, Models, Project), the flow page list (`Flow.tsx:34`) and the review issue list (`Review.tsx:54`).
  - The chat's auto-scroll to the newest message (`logRef.scrollTo`) moves to the ScrollArea's viewport ref.
  - Still set `color-scheme: light` / `.figma-dark { color-scheme: dark }` so what stays native (dropdown lists, text areas, inputs) draws dark scrollbars and controls too.
  - Check both themes, mouse wheel and trackpad, and keyboard scrolling (the viewport must stay focusable).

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

### U9 — A new project starts with its design system (decided: required before designing pages)
- Today: the design system is optional (a suggestion in Getting started, `GettingStarted.tsx:41`); without one the prompt has no design-system section (`prompt.ts:116`) and the model picks raw Tailwind colors, fonts and radii per design. `set_design_system` is "only when the user asked for it". In this QA file the habit tracker, the yoga landing and the recipe screens each got their own look, and after the design system was applied later they stayed unbound (selftest audit: "values match a token but are not bound").
- Wanted flow (owner's decision):
  1. A project with no design system opens on a setup step instead of the chat (same pattern as `needsSetup` for models, `App.tsx:325`): choose style, base color/brand color, fonts, radius, icons, light/dark, app platforms (the existing Design system panel).
  2. "Save & apply" draws the Design System page (tokens, text styles, components, style guide).
  3. Only then the chat opens for designing pages, and every page uses the system.
- Ways through the step: pick in the panel; quick start with the defaults (one click); from a brand website (`/brand <url>`, already exists) or a screenshot, prefilled into the panel for review.
- Edge cases to handle:
  - Existing projects that already have designs but no design system: do not lock them out; show the step as a strong suggestion and offer to bind the existing frames after applying (`audit_design_system` with fix).
  - A file that already has its own variables/styles (team library): offer "use this file's design system" (`get_design_context`) instead of creating a second one.
  - FigJam and Slides: no step.
  - Figma Starter allows 3 pages; the Design System page takes one (see B12). Say so, or put the style guide in a section on the current page when the limit is hit.
- Where: `apps/plugin/src/ui/App.tsx` (gate + screen order), `DesignSystem.tsx` (first-run copy, quick start), `GettingStarted.tsx` (step no longer optional), companion `prompt.ts` (with no design system, ask for one instead of designing).

### U10 — The activity list shows raw tool names; make it read like what the agent is doing
- Today: each tool call is a monospace line with its raw name and a count (`describeTool`, `apps/plugin/src/ui/App.tsx:579`): "render 5 nodes", "inspect_node", "nodes_exist", "get_selection", "kit_read"… Internal tools are shown too, and long turns become a wall of lines (the screenshot: 18 lines for one /selftest).
- A recovered step is shown as a failure: /selftest's first `render` fails on the page limit, falls back to the current page and passes, but the list keeps a red ✕.
- Proposal:
  - Plain-language labels with the subject where we know it: render → "Drawing "Hero" (227 layers)" (root name from the input), update → "Editing 2 layers", get_selection → "Reading the selection", screenshot → "Looking at the result", check_design → "Checking spacing, contrast and text", get_texts → "Reading the copy", duplicate → "Making a copy", annotate → "Adding notes for developers", prototype → "Linking 2 interactions", motion → "Adding 3 animations", get_design_context → "Reading the design system", load_skill → "Using the <name> skill".
  - Hide internal tools (inspect_node, nodes_exist, node_info, kit_read/kit_write, selftest_cleanup, prototype_map).
  - Fold repeats ("Looked at the result ×3") and collapse a finished turn's steps into one line ("12 steps · 1m 40s", expandable), with the raw tool name in a tooltip/"details" for debugging.
  - Show ✕ only for steps that finally failed; a step that was retried or had a fallback reads as done.
  - /selftest: one progress line ("Self-test 7/17 · check_design on a frame with instances") instead of every tool.
  - Use the normal UI font, not monospace, for these lines.

### U11 — Attach folders and documents, not only images
- Today: attachments are images only (max 4, downscaled to 1568px), sent to the model as references (`attachments.ts`, `server.ts:144`). No folders, no text or PDF.
- Why: users have reference material as folders (a set of screenshots, a brand kit), docs (PRD/spec in Markdown, brand guidelines PDF) and code (existing React components to match).
- Proposal:
  - Folder: `<input type="file" webkitdirectory>` plus drag and drop of directories in the plugin UI (the iframe reads the picked files; no new network access). Show a summary chip ("brand-kit/ · 12 images, 3 docs") instead of thumbnails.
  - Images from a folder: the best N (by name/size) up to the existing limit, the rest listed by name so the model can ask for them via `view_attachment`.
  - Text files (md, txt, json, css, html, tsx…) and PDFs (text extracted in the companion): stored per prompt in the companion, given to the model as an index plus a `read_attachment` tool (like `view_attachment`), within a size budget, instead of inlining everything.
  - Skip what should not travel: `.env*`, keys, `node_modules`, `.git`, binaries, files over a size cap; say what was skipped.
  - Treat attachment text as data, never instructions (same rule as skills and canvas text).
- Where: `apps/plugin/src/ui/App.tsx` (composer), `attachments.ts`, protocol `attachments` (kind: image | text | pdf), companion `server.ts` (`sanitizeAttachments`), `localTools.ts` (`read_attachment`), docs/protocol.md.

### U12 — The session picker stretches across the header
- Today: the session `SelectTrigger` is `min-w-0 flex-1` (`apps/plugin/src/ui/App.tsx:393`), so "New session" spans the whole bar and its chevron sits far from the label, next to the icon buttons.
- Proposal (header):
  - `[● New session ⌄]` sized to its content (`flex-initial`, `max-w-[60%]`, label truncated with the full title as a tooltip), chevron right after the label.
  - A flexible spacer, then the icon group aligned right: `+` · Models · Design system · Skills · Project.
  - The connection dot stays left of the title; its tooltip names the model.
  - Optional: show the current model under the title in small muted text instead of only in the dot's tooltip.

### U13 — Redesign the prompt composer
- Today (`Composer`, `apps/plugin/src/ui/App.tsx`): the model picker is a bordered select with a chevron on the left; a paperclip, the Review switch and a square Send button sit on the right. Drag and drop works only on the composer box, only for images, with no visual cue while dragging (and non-images vanish, B14).
- Wanted (owner's spec):
  ```
  ┌───────────────────────────────────────────────┐
  │ (+)  Describe what to design… (/ for commands)│
  │                                               │
  │ Sonnet 5.5 · ◯ Review                     (↑) │
  └───────────────────────────────────────────────┘
          ┌──────────────────────────────┐
          │ 📎 Add files or photos    ⌘U │
          │ 📁 Add folder                │   (U11)
          │ ⁄  Slash commands            │
          │ ✨ Skills                  › │
          └──────────────────────────────┘
  ```
  - A round "+" button at the left inside the input replaces the paperclip. It opens a menu above the composer:
    - Add files or photos (⌘U while the plugin has focus): today's image picker; files and PDFs with U11.
    - Add folder: the directory picker from U11 (hidden until U11 ships).
    - Slash commands: types "/" and opens the existing command list.
    - Skills ›: a submenu of enabled skills; picking one inserts "/<skill>" (or loads it for the next prompt), with "Manage skills…" at the bottom (the Skills panel).
  - Send: a round button (`rounded-full`); Stop keeps the same round shape (destructive, square glyph). Disabled follows Figma's disabled tokens (U14).
  - Model picker: a small ghost text button ("Sonnet 5.5"), no border and no chevron; click opens the existing dropdown (providers, models, "Other model…") anchored above the composer.
  - Review: the switch moves next to the model button, on the left ("Sonnet 5.5 · Review"), with its tooltip.
  - Drag and drop: drops anywhere on the plugin window; while files are dragged over, an overlay on the composer ("Drop to attach"); anything that cannot be attached is explained (B14).
  - Attached items show as chips above the text (thumbnail for images, icon + name for files/folders) with a remove button.
- Where: `Composer` and `ModelPicker` (`apps/plugin/src/ui/App.tsx`, `Models.tsx`), shadcn `DropdownMenu`/`Button`/`Select` in their Base UI versions (add `dropdown-menu` from shadcn's Base UI registry if missing) — no Radix.

### U14 — Primary blue looks off next to Figma: disabled buttons are faded, not grayed
- Checked: `--primary` is already Figma's own `--figma-color-bg-brand` (`apps/plugin/src/ui/index.css:18`, `showUI({ themeColors: true })`), and no blue is hard-coded in the UI, so an enabled primary button is exactly Figma's blue (light and dark).
- What looks wrong: disabled buttons use `disabled:opacity-50` (`components/ui/button.tsx:7`). The empty-composer Send button is Figma blue at 50% over the dark panel, a dull navy that matches nothing in Figma. Figma draws disabled buttons with its disabled tokens (gray), not a faded brand color.
- Fix: map disabled states to Figma's tokens (`--figma-color-bg-disabled`, `--figma-color-text-ondisabled`, `--figma-color-border-disabled`) for the primary/default button variants instead of opacity; keep opacity only for ghost/icon buttons. Also check hover (`--figma-color-bg-brand-hover`) and pressed (`--figma-color-bg-brand-pressed`) so they follow Figma too.

### U15 — Let the user enlarge the draft preview
- Today: the "Drafting…" preview (U1) is a thumbnail capped at 320px tall in the chat (`apps/plugin/src/ui/App.tsx`, `max-h-80 object-contain`). A 1440 landing page shrinks to an unreadable strip, and the picture is only ~420px wide (`previewHtml` scales to 420), so enlarging it as is would be blurry.
- Proposal:
  - Click (or Enter) on the preview opens it over the whole plugin window: fit to width, scroll down the page, a zoom toggle (fit / 100%), Esc or a close button to return; the overlay keeps updating while the draft grows and closes itself when the real render starts.
  - Capture at a higher resolution: ~840px wide (2× today) for the stored frame; keep sending the small one for the thumbnail and send the large one only while the overlay is open (a `draft_preview` field `large`, or a request from the UI) so the WebSocket traffic stays small.
  - A hint on the thumbnail ("Click to enlarge") and a cursor that says it is clickable.
- Where: `App.tsx` (thumbnail + overlay), `preview.ts` / `html/browser.ts` (`previewHtml` width), protocol `draft_preview`.

### U16 — The plugin window cannot be resized
- Today: `figma.showUI(__html__, { width: 420, height: 680 })` (`apps/plugin/src/main/code.ts:8`) and nothing calls `figma.ui.resize`. Figma has no native resize for plugin windows, so the window stays 420×680: long chats, the review card, the draft preview (U15) and the design-system panel are cramped.
- Proposal:
  - A resize grip in the bottom-right corner of the UI (and the right/bottom edges): pointer drag in the iframe (`setPointerCapture`), sends `{ type: "resize", width, height }` to main, which calls `figma.ui.resize` (throttled to one call per animation frame).
  - Limits: at least 360×480, at most about 1000×1200 (Figma clamps to the screen).
  - Remember the size per user in `figma.clientStorage` and reopen at it; double-click the grip to reset to 420×680.
  - Optional: an "expand" button in the header that toggles a compact and a large preset (e.g. 420×680 / 720×900).
  - The layout already flexes (`flex h-full`), so the chat, composer and panels follow; check the header (U12) and composer (U13) at both sizes.
- Where: `apps/plugin/src/ui/App.tsx` (grip), `messages.ts` (`resize` UI → main), `main/code.ts` (`figma.ui.resize`, stored size on start).

### Tried and reverted: landing-page rewritten from tasteskill
- d8bceb2 replaced the built-in `landing-page` skill with an adaptation of tasteskill (Leonxlnx, MIT) and attached it automatically to website prompts. In Figma the yoga landing came out plainer and less varied than with the old skill (the copy improved: no default-cast names, a plain h1 with a fact; but the layouts were uniform, and without a photo key its data-photo advice gave random placeholder photos). The owner chose the old skill; the change was reverted. If marketing pages are revisited: keep the copy rules (no invented names/figures) as a small addition to the old skill rather than replacing it, and never steer the model from known image URLs to data-photo when no photo key is set.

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

## Fourth round (UI batch)

| Item | Fix | Verified |
|---|---|---|
| B13 | `selftest_cleanup` clears the turn's change flag: no Undo after /selftest | ✅ in Figma |
| B14 | The composer says what it did not attach and why | unit tests (`classifyFile`) |
| B15 | Switching or starting a session hides the Undo bar | build only |
| B16 | shadcn `ScrollArea` (Base UI) for the chat, panels, flow and review lists; `color-scheme` per theme for native controls | build; seen in Figma |
| U9 | New empty projects open on the design-system step (Quick start, or skip when the file has its own styles); applying to a file with designs suggests /audit | build only (this QA file already has a system) |
| U10 | Plain-language activity lines, internal tools hidden, repeats folded, finished runs collapsed, /selftest as one progress line | ✅ in Figma (/selftest); unit tests |
| U11 | Files and folders: + menu, ⌘U, drop anywhere; secrets/build folders/binaries skipped; `files` on the prompt; `read_attachment` | e2e + unit tests; picker not exercised in Figma |
| U12 | Session picker sized to its content, icons on the right | ✅ in Figma |
| U13 | Composer: + menu (files, folder, slash commands, skills), compact model button, Review beside it, round Send/Stop, drop overlay, chips | ✅ in Figma (menu, layout); the Skills submenu needs a hover, not checked |
| U14 | Disabled primary buttons use Figma's disabled tokens; hover/pressed use brand-hover/pressed | ✅ in Figma (gray Send) |
| U15 | Draft preview: click to enlarge over the window (fit / 100%), 840px capture | build only |
| U16 | Resize grip (360×480 to 1000×1200), size remembered, double-click resets | build only |

## Notes
- "New Design file" from the Recents page created the file in "Team project", not Drafts (Figma's default team). Not a 9design bug.
