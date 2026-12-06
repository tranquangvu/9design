# QA in Figma

The renderer and every canvas tool run in Figma's sandbox, which unit tests cannot reach. Two layers of checking:

1. **`/selftest`** (automatic). It runs every canvas tool on a scratch page in the open file and checks what Figma stored:
   - render, render_html, update, screenshot, check_design (planted problems), duplicate, get_texts, find_layers ("make the header dark on every screen"), annotate;
   - prototype reactions, component variants with wire_states, Figma Motion, the audit, `figma://node` images, link_flow and organize.

   It reports pass, fail or skip per check. It removes the scratch page unless something failed. Run it after every plugin change and on new Figma versions.
2. **This checklist** (by eye). For what only a person can judge. Use a new file, a design system applied (Project → Design system), and Claude Code or an API model.

Tick each item and note the Figma version. On a failure, paste the plugin's chat log and a screenshot into the issue.

## Rendering
- [ ] A landing page from a one-line prompt: layout matches the HTML (spacing, alignment, wrapping), fonts load, icons and photos appear, layers are named, auto layout everywhere it should be.
- [ ] A phone screen (390): nothing touches the screen edges, tab bar inside the frame.
- [ ] An iPhone app screen (`device`): status bar and home indicator on top, content below the safe area. In Present on an iPhone 16 device, a long feed scrolls while the status bar and tab bar stay put (the layers panel shows them in the "Fixed" section).
- [ ] A horizontal carousel (`overflow-x-auto`) drags sideways in Present.
- [ ] An iPhone flow: in Present, rows push the next screen from the right, back buttons go back, tab bar items switch without animation, a "sheet" page slides up over its screen.
- [ ] Design system with Mobile app → Native kit iOS + Android: the component sheet has iOS Button/Switch/List row and M3 Button/Chip/Switch/FAB; an app screen with `ios-btn` / `md-chip` markup gets instances of them.
- [ ] An app screen (render_html with `device`) in a project without a native kit: no `ds-*` classes or web Button instances; its buttons, cards and bars become `App/…` components on the Design System page and are reused on the next screen.
- [ ] Design system panel footer: with no changes both buttons are disabled; change the radius → "Radius changed" appears bottom left and both buttons enable; pick the old value again → disabled. The preview's light / dark switch is not a change.
- [ ] Edit a responsive version (e.g. the Mobile hero title) by hand, then `/responsive sync`: the other widths get the change and stay in place.
- [ ] A responsive landing page (`breakpoints`): Desktop, Tablet and Mobile frames side by side, the same content, the mobile one stacked with a menu button.
- [ ] Select a card, "make it more compact": it is replaced in place and keeps its position in the parent's auto layout.
- [ ] Kit markup becomes instances of the design system's components (check the layer panel), with the right variant.

## Review and checks
- [ ] After a design, the review card shows a score. The issues point to real layers (click one: it is selected). After the fix round, resolved issues are crossed out. With issues still open, "Fix remaining issues" runs one more fix round and verdict pass.
- [ ] check_design on a page with long text in a fixed box, light gray text, uneven cards and a tiny photo stretched large: the matching findings appear, and no obvious false positives show up on a clean design.

## Motion and prototypes
- [ ] /selftest's prototype check: in Present, A → B on click animates in about **0.3s** and B → A comes **1.5s** later. If the speeds look 1000× off, the transition duration unit is wrong (see `motion.ts`).
- [ ] An expand/collapse card with Smart Animate: the shared layers morph instead of cross-fading.
- [ ] Buttons from the design system: hover and press states play in Present (interactive components).
- [ ] Figma Motion (if available): an opacity/position entrance plays on the frame's timeline with the right easing; scale and rotation values look right (1 = 100%, degrees).

## Files and handoff
- [ ] Undo: after a turn, "Undo AI changes" reverts exactly that turn; after a manual edit the button disappears.
- [ ] /dark: the copy uses the Dark mode of the Theme variables.
- [ ] /audit with fix: bound colors, text styles, spacing and radius show as variables/styles in the right panel.
- [ ] /handoff: annotations show in Dev Mode with categories and measured properties; the export folder has a TSX file that compiles in a Vite + Tailwind v4 app with theme.css; the spec page shows the screens as images.
- [ ] /organize: pages created in order, frames moved, nothing lost; a cover page.
- [ ] /snapshot: the version appears in the file's version history.

## Jobs
- [ ] Ask to change a selected responsive version ("bigger hero"): all widths are redrawn in place, none added.
- [ ] /responsive on a desktop page: the mobile version is rebuilt (stacked, smaller type, menu), placed to the right.
- [ ] /states on a list screen: states sit below the screen, with the same layer names as the screen.
- [ ] /explore: 3 directions side by side in one section, clearly different.
- [ ] A flow ("design the onboarding for …"): the user-flow diagram comes first in the section, the pages follow, Present clicks through.

## References and content
- [ ] Paste a screenshot into the chat and ask for "something like this": the agent looks at it and follows it.
- [ ] /brand with a real website: the brand color, fonts and radius are plausible.
- [ ] /translate Vietnamese: copies with translated text; nothing overflows (or check_design reports it).
- [ ] A prompt that says "no stock photos, draw the images": no Unsplash/Pexels photo or placeholder in the design, drawn illustrations instead; the next prompt may use photos again (unless the rule was set for the project).
- [ ] With an Unsplash or Pexels key: photos match their descriptions, are sharp, and credit the photographer in the layer name.
