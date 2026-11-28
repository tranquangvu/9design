---
name: forms
description: Forms and input-heavy screens - sign up and log in, onboarding, checkout, booking, settings, multi-step wizards, surveys, filters. Seven page layouts (split with a brand panel, centered card, wizard, checkout with summary, settings with side navigation, conversational, inline edit), field anatomy and every state, validation, grouping and copy that make forms quick to finish.
---
# Forms

A form is a conversation: ask only what is needed, in the order a person would say it, and show what happens next. The best-looking form is the shortest one that works, on a page that still feels like the product.

For a new screen also load the `visual-design` skill: the form itself stays calm, the page around it (a brand panel, a photograph, a summary) carries the personality.

## 1. Layouts

- **Split with a brand panel** (sign up, log in, onboarding on desktop): the form in a 440-520px column on one side, vertically centered with the logo top-left; the other half is a full-height panel in the brand's strongest surface: a photograph with a quote, a product screenshot rising from a corner, a color field with one large sentence, or a short list of what the account gives. Width 1440, height 900. The panel is where this screen gets its look; never leave it a blank gradient.
- **Centered card** (short forms, dialogs, phones): one card 400-460px wide on a tinted or atmospheric background, logo above, a single secondary link below. Keep it for 2-4 fields.
- **Wizard** (long onboarding, applications): one question group per step, a stepper on top (numbered steps with labels, done ones checked) or a slim progress bar, Back and Continue at the bottom, the step's title large. A side panel can show a live preview or summary of what was entered.
- **Checkout with summary**: the form in a wide left column (contact → delivery → payment as stacked sections, each a numbered heading), a sticky-looking order summary on the right (items with thumbnails, subtotal, shipping, total at 20-24px, the pay button). On phones the summary collapses to a row with the total on top.
- **Settings with side navigation**: a 220-260px list of sections on the left (one active), the selected section on the right as rows: a label and help text in a left column (280-320px), the control in the right column, hairlines between rows, a save bar at the bottom or per section. Destructive actions in their own bordered "Danger zone" at the end.
- **Conversational** (surveys, lead capture, quizzes): one question per screen in large type (32-48px), the answer control big and centered or left, progress as a thin line, Enter hint beside the button.
- **Inline edit** (profiles, records): values shown as text in a detail layout; one group in edit mode with fields and Save / Cancel, to show both states.

## 2. Field anatomy

With a design system use the kit: `ds-label`, `ds-input`, `ds-textarea`, `ds-input ds-select`, `ds-checkbox`, `ds-radio`, `ds-switch`, `ds-btn`, and `ds-state-focus | ds-state-disabled` to draw states. Without one:

- A field is a column with `gap-1.5`: label (14px medium), control, then help or error text (13px).
- Control: 40-44px tall on desktop, 48-52px on phones, `px-3`, radius from the direction (0 / 8 / 12 / full), 1px border at about 3:1 contrast against the page, text 15-16px (16px on phones). Placeholder in muted text shows the format, never the label.
- Leading icon or prefix inside the control when it helps (search, currency, `@`); trailing icon for reveal, clear, a chevron or a calendar.
- Labels above the control. Mark the rare optional fields "(optional)" instead of starring every required one.
- Width matches the answer: postcode and CVC narrow, email and address wide. Two short related fields may share a row (first and last name, expiry and CVC); otherwise one column.
- Choices: 2-4 options visible as radio cards or a segmented control (label, one line of description, selected one with a primary border and a check); 5+ in a select; on/off as a switch with the label on the left; several of many as checkboxes or chips.
- Rich inputs drawn as they look in use: a date field with the calendar open beneath, a card number with the brand icon, a phone field with the country flag and code, a file drop zone (dashed border, icon, "Drop a PDF or browse", limits), a 6-box one-time code, a password with strength bar and rules.

## 3. States

Show the states that matter instead of an all-empty form: it looks real and proves the design.

- **Filled**: most fields hold believable values.
- **Focus**: one field with a 2px ring in the primary color (plus the ring's soft halo, `ring-4 ring-primary/15`).
- **Error**: border and message in the destructive color with an icon; the message says how to fix it ("Enter a date after today"), placed under the field.
- **Success / valid**: a small check where confirmation helps (username available).
- **Disabled** and **read-only**: lower contrast, no border emphasis, still legible.
- **Submitting**: the button with a spinner icon and "Saving…".
- When asked for validation or states, draw them as variants next to the default (plan_variants, kind "states"), or put two or three states in one believable snapshot (one field focused, one with an error after a first submit).

## 4. Grouping and flow

- Group related fields under a short heading (16-18px semibold) with one line of help; 16-20px between fields, 32-40px between groups, a hairline or space, not both.
- Order: easy and expected first, sensitive later, with a reason next to anything surprising ("We text your delivery window").
- One primary button per view, labelled with the outcome ("Create account", "Pay ₫1.250.000", "Book for 2"), full width in narrow columns, right- or left-aligned with the fields in wide ones. Secondary action as a ghost button or link. Destructive actions are never the primary style.
- Social and passkey sign-in as full-width outline buttons with the provider icon (`mdi:google`, `mdi:apple`, `mdi:github`), then a divider with "or", then the fields.
- Close with reassurance where money or data is involved: a lock icon and one line, accepted cards, "Cancel anytime", a link to terms.

## 5. Copy

- Labels are nouns people recognize ("Work email"), help text says why or what format, buttons say what happens.
- Errors: what is wrong and how to fix it, in the field's own words; no codes, no blame.
- Titles speak to the person: "Create your studio account", not "Registration form".
- Realistic sample values from the product's market (names, addresses, phone formats, currency).

## 6. Before you finish

- Could any field be removed or made optional? Is the order natural?
- Left edges of labels and controls align; controls in a row share a height; the button is the most prominent thing after the title.
- Every control has a visible label; text contrast AA; targets 44px+ on phones.
- check_design for cut-off text in narrow fields and contrast of placeholder and help text.
