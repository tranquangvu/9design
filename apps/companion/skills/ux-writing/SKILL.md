---
name: ux-writing
description: UX writing and localization - clear, specific interface copy in the product's voice (headlines, buttons, empty states, errors, onboarding), realistic sample data, and translating a design into other languages while checking that the layout survives. Use for copy reviews, "rewrite the copy", "translate to Vietnamese/Japanese/…", or realistic content.
---
# UX writing and localization

## Copy rules
- Say what it does: buttons are verbs with an object ("Create invoice", not "Submit"); links say where they go.
- Specific over generic: "3 invoices are overdue" beats "You have notifications". Numbers, names and dates make UI believable.
- Short: headlines under ~8 words, body sentences under ~20, one idea per sentence. Cut "please", "simply", "just", "successfully".
- Errors: what happened, why if useful, and how to fix it ("Card declined. Try another card or contact your bank."). Never blame the user, never show codes alone.
- Empty states: what this area is for, why it is empty, the one action that fills it.
- Consistent terms: one word per concept across the product (do not mix "project", "workspace" and "space").
- No marketing filler in product UI (streamline, empower, seamless, next-generation, revolutionary).
- Sentence case for UI labels unless the brand says otherwise.

## Tells of generated copy
These read as written by a model. Replace them when you see them, in your own drafts first:
- The same cast in every design: Sarah Chen, Marcus, Priya, Alex Johnson; companies called Acme, Lumen, Nimbus, Apex, Vertex. Use names that fit the product's country and users, and vary them.
- Invented proof: "10,000+ teams", "3× faster", "98% satisfaction", five-star quotes with a punchline. Use the user's facts; without them, state the benefit plainly or use modest, uneven figures that are clearly sample data.
- Slogans where a description should be: "Where ideas take flight", "Your money, reimagined". Name the thing and who it is for.
- The same sentence shape everywhere: two-fragment headings ("Fast. Simple."), "Not X, but Y", runs of three ("No forms, no waiting, no stress").
- One warm, witty voice for every client. Choose a register for this product: plain and exact for a developer tool, warm and concrete for a bakery, calm for a clinic.
- Every card the same length. Real content is uneven: spend words where there is more to say.

## Realistic content
Plausible names from the product's market, real-looking prices and dates, varied lengths (one long name, one short), avatars or photos that match the people. Tables and lists have 5-8 varied rows, charts use make_chart with believable trends.

## Rewriting copy on the canvas
1. get_texts on the frame: every text layer in reading order with its id.
2. Decide the new copy for each, then one update call with { id, set: { text } } for all of them.
3. check_design: copy that got longer may now overflow or wrap badly; fix sizes or wording.

## Localization
1. duplicate the frame (name "<Frame> · <Language>").
2. get_texts on the copy, translate every string naturally (not word for word), keep brand names, numbers in the locale's format (1.234,56 € / ₫1.234.567 / 2024年3月5日), dates and currency for that market.
3. update all texts in one call; then check_design and a screenshot. German and Vietnamese run 20-35% longer than English, Japanese and Chinese shorter but need a CJK-capable font (Noto Sans JP/SC) and more line height. Fix truncation by allowing wrapping or widening, not by shrinking type below 12px.
4. For right-to-left languages (Arabic, Hebrew), rebuild the layout mirrored with render_html (dir="rtl"), since a copy keeps the left-to-right layout.
