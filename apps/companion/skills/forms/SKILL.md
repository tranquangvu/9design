---
name: forms
description: Forms and input-heavy UI: sign up / log in, checkout, settings pages, field states, validation and accessibility.
---
# Forms

## Field anatomy
- Vertical frame per field, width "fill", gap 6:
  - Label: 14px, 500.
  - Input: horizontal frame, width "fill", height 44 (web) or 48 (mobile), padding [0, 12, 0, 12], radius 8, stroke 1px neutral (#D1D5DB-like), white fill, crossAlign "center", gap 8. Placeholder text 15px muted, or the value in the normal text color. Optional leading icon (lucide:mail, lucide:lock, lucide:search) 18px muted.
  - Helper or error text: 13px. Errors use a red stroke on the input + red helper text + `lucide:circle-alert`.
- Focus state: 2px primary stroke. Disabled: 50% opacity, neutral fill.

## Layout
- One column; group related fields; gap 16–20 between fields, 32 between groups with a group title (16–18px 600).
- Two short fields may share a row (horizontal frame, gap 12, children width "fill"): first/last name, expiry/CVC.
- Primary submit button full width ("fill"), height 44–52. Secondary action as a text link below.
- Auth screens: centered card (width 400, padding 32, radius 16) with logo, title (24px 700), subtitle muted, social sign-in buttons (outline, provider icon via icon nodes like `mdi:google`, `mdi:github`), an "or" divider (two 1px rects + text), then the fields.

## Controls
- Checkbox 18x18 radius 4 (checked: primary fill + `lucide:check` 14px white). Radio 18x18 ellipse. Toggle 40x24 radius 999 with a 20px white knob.
- Selects: input frame with `lucide:chevron-down` trailing.

## Accessibility
- Every input has a visible label (not just a placeholder). Text contrast ≥ 4.5:1. Error messages say how to fix the problem.
