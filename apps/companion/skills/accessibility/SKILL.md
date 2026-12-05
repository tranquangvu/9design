---
name: accessibility
description: Accessibility review and annotations - contrast, text size, touch targets, focus order, labels for icon buttons, alt text, states that do not rely on color - checked on the canvas and documented for developers in Dev Mode. Use for "accessibility", "a11y", "WCAG", or before handoff.
---
# Accessibility (WCAG 2.2 AA)

## Check
`/a11y` runs this whole pass on the selection (or the last design).
1. check_design on each screen: every finding whose kind is "a11y" is an accessibility problem — low-contrast (text), non-text-contrast (a control's border or an icon under 3:1), touch-target, reading-order (layer order against the reading order), control-name (icon-only controls to annotate), color-only-link, tiny-text and safe-area. Fix them, P1 first. text-on-image and tight-leading are readability and belong in the same pass.
2. Look at screenshots for what checks cannot see:
   - Color is never the only signal: errors also have an icon and text, links are underlined or otherwise distinct, charts have labels or patterns.
   - Every state is visible: focus (a 2-3px ring with 3:1 contrast against its surroundings), hover, pressed, disabled (still readable), selected.
   - Forms: visible labels (not placeholder-only), required markers explained, errors next to the field.
   - Text can grow: nothing breaks at 200% (allow wrapping instead of fixed heights).
3. Dark mode: /dark copies a screen into the Dark mode and measures contrast; fix what fails.

## Annotate for developers (annotate, category "Accessibility")
- Focus order: number the interactive elements of each screen in the order Tab should visit them ("Focus 1: Search", "Focus 2: Filters", …), especially where the visual order differs from the layout order.
- Names: icon-only buttons get the label a screen reader says ("Close dialog", "Open menu").
- Images: alt text for meaningful images, "decorative" for the rest.
- Landmarks and headings: which element is the main heading (h1) and the heading levels of sections.
- Behavior: what is announced on changes (toast messages, form errors, loading), where focus goes when a dialog opens and closes, Escape to close, keyboard shortcuts.
- Motion: anything that moves has a reduced-motion alternative.

Finish with a short list of what passes, what you fixed, and what needs a product decision.
