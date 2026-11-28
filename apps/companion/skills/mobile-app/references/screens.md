# App screen types

How each kind of screen is composed, top to bottom, on a phone. Use the platform bars and controls from the skill (or the `ios-*` / `md-*` kit when the design system lists them); these describe what goes between them. Every screen: `flex flex-col min-h-(--screen-height)`, content clear of `--safe-top` and `--safe-bottom`.

## Home / today

The answer to "what now?" for this user, today.
- A greeting row: date or "Good morning, Linh" (large title), avatar or a bell at the right.
- **Lead card**, full width, 160-220px tall, the product's strongest surface (primary fill, gradient or photo): the main value or progress at 40-64px, a label, a small ring, bar or sparkline, one action.
- A two-up row of smaller metric or shortcut cards (different tints or icons).
- A titled section with a horizontal carousel (`flex gap-3 overflow-x-auto`, cards `w-64 shrink-0`, the next card peeking).
- A short list (3-5 rows) of what is next or recent, rows 60-72px with a leading icon or thumbnail, title, meta, trailing value or chevron.
- Tab bar.

## Feed

Content first; chrome almost invisible.
- Compact top bar: wordmark or title, two icon actions.
- Optional stories or filter chips row.
- Posts: author row (avatar 36-40, name, time, more button), media edge to edge or in a rounded-2xl card with a fixed aspect (4:5, 1:1), actions row with counts, 1-3 lines of text. Vary posts: photo, text-only, a link card.
- Tab bar with a central create action.

## List and search

- Large title, then a search field (44-48px, rounded-xl, leading search icon), then filter chips in a horizontal scroller (first selected).
- Results as rows with thumbnails (56-72px, rounded-xl), two lines of text and a trailing price, rating or time; or as a 2-column grid of cards for visual items (photo 4:5, name, price).
- Section headers (sticky-looking, 13px muted) when grouped. A count ("128 places") and a sort control.
- A floating "Map" or "Filter" pill above the tab bar is a good custom touch.

## Detail

One item, shown generously.
- **Hero image** edge to edge under the status bar, 320-420px tall (`systemBars: "light"`), with circular translucent buttons over it (back at left; share and save at right): `size-10 rounded-full bg-black/30 backdrop-blur text-white`.
- A content sheet overlapping the image by 24px with a 24-32px top radius, or the content simply following the image.
- Title 24-28px bold, key facts in one row (rating, time, distance) with small icons, price or status.
- Sections: a short description, a horizontal row of attributes or people, a small map, reviews (one or two cards).
- **Fixed bottom bar** (`fixed inset-x-0 bottom-0 pb-(--safe-bottom)`): price or summary at the left, the primary button at the right. Pad the content so the last section clears it.

## Onboarding

3-4 screens, each one idea.
- Top 55-60%: an illustration, a product fragment cropped by its frame (never rotated: transforms do not convert), or a photograph in a large rounded frame, on a tinted or gradient surface that differs per screen.
- Bottom: a headline of 28-34px (max 2 lines), one sentence, page dots, the primary button full width, "Skip" as a text button at the top right.
- Alternative: full-bleed photo with a scrim and the text and buttons at the bottom over it.
- The last screen asks for the one permission or account step, with the reason.

## Sign in / sign up

- Top third: logo and a short welcome on the brand surface (color, gradient, photo), or just generous space.
- Fields 52-56px tall with labels, the primary button full width, then "or" and provider buttons (Apple first on iOS, Google first on Android), then the link to the other mode.
- One-time code: 6 boxes of 48×56, the first filled, a resend timer.

## Player / tracker / timer

A single object and its controls.
- Dark or deeply tinted screen. Artwork, ring or map large and centered (280-320px), title and subtitle beneath, a progress bar with times.
- Controls in a row with the main one largest (72-80px circle), secondary ones 44-48px.
- For a workout or timer: one giant number (72-96px, tabular look), a ring around it, 2-3 small stats in a row below, a wide Pause / Finish bar at the bottom.

## Map

- The map fills the screen (a `data-photo` of a map-like aerial view, or a tinted surface with a few inline-SVG roads and a route line) with pins as small rounded labels (price, name) and one selected in the primary color.
- Floating search bar at the top (rounded-full, shadow), filter chips beneath it.
- A bottom sheet (grabber, 24-28px top radius) with the selected place: photo, name, facts, the action; or a horizontal carousel of place cards over the bottom of the map.

## Cart / checkout

- Items with thumbnails, name, options, a quantity stepper and price.
- Grouped rows for address, delivery time and payment, each with the current choice and a chevron.
- A promo row, then the totals (subtotal, delivery, discount in green, total bold and larger).
- Fixed bottom: the pay button with the amount in the label ("Pay ₫185.000"), wallet button above it if relevant.

## Profile / account

- Header: avatar 72-96px, name 22-24px, a line of meta, an "Edit" pill; optionally 3 stats in a row separated by hairlines; a membership or level card in the primary color.
- Grouped lists of settings below (the platform's list style), destructive "Sign out" last, alone.

## Chat

- Compact bar with avatar, name and status. Messages as bubbles (max 75% width, 18-20px radius, own messages in the primary color at the right, others in a neutral surface at the left), timestamps as centered meta, one image or link-preview bubble, typing dots.
- Fixed composer above the keyboard area: attach, field (rounded-full), send.

## Empty, loading and error states

- Empty: an illustration or a large tinted icon in a circle (96-120px), a title that says what will appear here, one sentence, one action. Centered in the space, not at the very top.
- Loading: skeleton blocks in the exact shapes of the content (`ds-skeleton` or `rounded-lg bg-black/5`), no spinners over blank screens.
- Error / offline: what happened in plain words, "Try again", and what still works.
