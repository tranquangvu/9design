# Layout: one section per screen, equal edges, the hero, type

## 1. What the good sites do

On figma.com and x.ai the hero fills the first screen and nothing of the next section shows;
each later section reads alone on its screen. The look comes from heights and padding, not from
decoration: every section is exactly one or two screens.

## 2. One section per screen (desktop frame, 1440 wide, 900 per screen)

- The hero is exactly the first screen: `h-[900px]` at `lg:`, content between y 120 and ~836.
- Every later section is `lg:h-[900px]` or `lg:h-[1800px]`, padding about 120 top and 72 bottom,
  its h2 first and top-aligned. A footer may be shorter.
- Content height (h2 top to last content bottom) decides the screens:

| Content at 1440 | Screens |
|---|---|
| under 360 | merge into the section above, or give it the picture it lacks |
| 360–495 | one screen, but add its picture |
| 495–708 | one screen |
| 708–1,320 | does not fit: cut to 708, or split into two sections with their own h2 |
| 1,320–1,608 | two screens |
| over 1,608 | split |

- Tablet (768) and phone (390): no fixed heights; sections grow with their content
  (`min-h-*` at most), padding about 96 top and 48 bottom on a phone. Nothing overlaps, nothing is
  cut.
- The page shell is only: nav, sections, footer. No pop-ups, chat bubbles, cookie bars, badges or
  "back to top" buttons.

## 3. The hero

- **Content:** the h1, the sub-line, at most two buttons (one on a place), and the picture. An
  optional one-line notice above the h1 only for a real fact (changed hours, a launch date).
- **The h1** at the top (about y 120), at most three lines at every width.
- **The picture ends inside the hero:** a full-bleed layer behind the words, beside them in a
  split, or below them only if everything ends before the fold. Never a first screen that ends on
  a picture cut in half.
- **Hero types:** a full-bleed photograph behind the words; the product whole on the page's own
  background (no box, no grey panel); an inset frame (the app window, a photo) beside the text; a
  large statement followed by the work. Tech only: a dark hero.
- **Docked strip** (software and product only, optional): one row under the hero content, 96px at
  most: real customer logos or a rating the brief gives, or three plain facts.
- **Phone:** text first, the picture after it; buttons full width, stacked.

## 4. Equal edges and the grid

- One container for nav, every section and footer: `mx-auto w-full max-w-[1280px]` with `lg:px-0`
  inside a 1440 frame (lines at x 80 and 1360), `px-5` on a phone (24 and 366 at 390). A place may
  use `max-w-[1200px]`.
- 12 columns, 24px gutter (`grid-cols-12 gap-6`). Every block starts on the left line or a column
  start; a row's last block ends on the right line. Anything wider than half the container runs
  the full container.
- **Card rows** (6+6, 4+4+4, 3+3+3+3): first card on the left line, last on the right, equal
  heights, every row full.
- **Splits:** text left, visual right, top-aligned, on every split of the page, with the same split
  column each time (7/5 or 6/6). Never mirrored, never alternating. Headings and the hero h1 start on
  the left line; centred text only in a short centred hero.
- **Pictures:** a photograph is either a full-bleed layer behind a section or spans whole columns,
  one ratio per row (4:5, 4:3, 3:2 or 1:1), never taller than ~708px outside the hero.
- **Nothing** crosses a section edge, is cut off with an ellipsis in a heading, staggered, tilted
  or peeking out behind another element; no dead space beside a short text.
- **Tablet:** splits stack (text first), cards two-up or full width, no half-empty rows. **Phone:**
  one column, two tiles at most side by side (165px each), nothing scrolls sideways.

## 5. Type

- With a design system: its fonts and text styles. Without one: one family, or a display face plus
  a text face with fixed jobs, never three; avoid the default look (Inter, Roboto, Open Sans,
  Montserrat, Poppins as the only face) for a page that should feel made for this client.
- **Weights:** headlines at 400 (product, service, place) or 500 (tech), carried by size and tight
  tracking (-0.5% to -4.5% at 40px and up), never bold-and-big 700–800. Text at 400 and 500.
- **Sizes** desktop / phone: h1 72 / 38, h2 48 / 30, h3 and quotes 28 / 24, lead and card titles
  20 / 18, body 16 / 26 line height, small 14, labels 13 in sentence case. A place: h1 48, h2 32.
  Each level at least 1.3× the next; nothing under 13px; lines at most ~62 characters.
- Display text of 40px and up counts as a heading.

## 6. Colour

- With a design system: its tokens. Without one: a palette made for the trade (a bakery is warm
  flour and crust, a clinic clean and light, a developer tool near-black or near-white with one
  sharp accent). One accent used sparingly for the main action and highlights.
- Flat backgrounds on place, product and service pages, with one contrasting band (a dark or brand
  section) at most. Tech pages may use a dark section and one lit background.
- Never violet or lavender as the page's own accent unless the brand has it.
- Text contrast at least 4.5:1, large text 3:1.
