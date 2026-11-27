---
name: landing-page
description: >-
  Load for every website page that sells or presents something: home page, landing page, product,
  pricing, about, company, studio, shop, cafe, hotel, SaaS, app or game site, launch or waitlist page,
  or when a page looks generic or "AI-made". Plain copy that says what is sold, one section per
  screen, equal edges, real photographs and the real product, no template tells.
---
# Websites that sell: home, landing and marketing pages

Design the page a good company would ship: it says plainly what is sold and to whom, shows the
real thing on every screen, and looks made for this client, not assembled from a template.
figma.com and x.ai are the bar. Adapted from tasteskill by Leonxlnx (MIT, see NOTICE.md) for a
Figma canvas: you draw with render_html, there is no browser gate, motion or hover, so the resting
page has to carry everything.

Read `references/copy.md` before writing a word, `references/layout.md` before the first
render_html, and the plan for the page's kind in `references/sections.md`.

## House rules (they win over everything below)

1. **The first screen says what is sold, for whom or where, with one hard fact** (a price, a count,
   a place, a date from the brief). The h1 names the category: "Payroll for restaurant teams",
   "Bakery on Mill Street, Leith". Never a riddle, a slogan or a mood.
2. **One section per screen.** At 1440 the hero alone fills the first 900px; every later section
   is exactly one screen (900) or two (1800) tall, its h2 at the top, nothing of the next section
   showing. On tablet and phone sections grow with their content instead.
3. **Equal left and right edges.** One content column (`max-w-[1280px]` with `px-20` at 1440, so
   lines at x 80 and 1360); every block starts on the left line or a column and ends on a column or
   the right line. Headings left-aligned on the left line. Nothing pokes out on one side.
4. **No caption under any picture.** Photo credits are one line in the footer.
5. **Every visual is the real thing:** the client's product, place, people or work. Software shows
   its own UI drawn as HTML (its real screen, data and actions), never a generic dashboard or a
   grid of floating fragments. A physical product is shown big, in photographs. A place leads with
   photographs. Never a colour field, a mood picture or an abstract blob where the product belongs.
6. **One system.** One button pair (primary + secondary), one card style, one radius scale, one
   link look, cards at most two boxes deep. With a design system, use its tokens, text styles, kit
   classes (`ds-btn`, `ds-card`…) and fonts: it wins over the type and colour advice here.
7. **Copy comes from the brief.** No invented testimonials, customer logos, review counts,
   "10,000+ teams", "3× faster" or awards. No default-cast names (Priya, Daniel Okafor, Maya Chen,
   Acme, Northwind… see copy.md). Without proof from the brief there is no proof section.
8. **Addresses** as street and district only (no house number or postcode), no real-format phone
   numbers, contact emails on `@example.com`.
9. **No violet or lavender** in the page's own colours unless the design system or the brand uses it.

## 1. The kind of business decides the page

Decide it first and write it in your plan:

| Brief | Kind |
|---|---|
| App, SaaS, AI, developer tool, fintech app, a studio selling its software | software |
| A game | gaming |
| Hardware, a tech device | hardware |
| Any other physical product or brand sold online | product |
| People are hired: clinic, law firm, agency, creative studio, trade | service |
| People come to it: cafe, bar, bakery, restaurant, guesthouse, hotel, shop, gym, local studio | place |

A maker that also opens its door or teaches (a bakery with a web shop) is a **place**.

- **Place:** photographs lead (12–20 on a full page), flat backgrounds, square or gently rounded
  photos, the visit block (hours, street, how to get there) on screen two, the offer (menu, rooms,
  classes) with prices, booking or orders. One section where the name or address is set very large.
  No gradients, glows, dark tech sections, diagrams or UI cards.
- **Product and service:** photographs lead: the product big, in use, its parts close up, the
  people and rooms, two or more per screen; a different picture each section, never the same view
  twice. Flat backgrounds and one coloured band. Prices as "from" prices or "Price on request"
  unless the brief gives them.
- **Software:** the product's own UI is the hero visual and returns in one large app window
  (sidebar list + the open item) as section 2 or 3, showing what it works on (a code-review tool: a
  red and green diff with its Accept action). Real icons for the tools it connects to
  (`logos:slack`, `logos:github-icon`…). 60–80 words per screen outside the UI.
- **Gaming:** the h1 is the game's name and genre; full-bleed key art (or photographs of its
  setting) carries the world; platforms with real store icons.
- **Hardware:** its photographs (stand-ins of the same kind of device when none are given), shown
  big; use at the bench; parts close up.

## 2. The run in 9design

1. **Read the brief:** the kind, what is sold, who buys it, the one main action (Book a room,
   Order a cake, Start a free trial; a place without bookings: Get directions) and the real
   material: name, prices, address, hours, screens. What the brief does not give stays out or is
   plainly generic.
2. **Write the copy first** (`references/copy.md`), all of it, before any layout.
3. **Plan the page as screens** (`references/sections.md`): one line per section with its id, its
   one idea, its picture and its height in screens (1 or 2). Sections in different compositions;
   never the same "heading + three cards" shape twice.
4. **Build** with one render_html and `breakpoints: [1440, 768, 390]` unless the user asked for one
   width. Photographs with `<img data-photo="concrete description" alt="…">` and explicit sizes, one
   light and grade across the page. Icons from Iconify: brand marks from `logos:` in their own
   colours; interface icons from the design system's icon set.
5. **Check** with screenshots at each width and check_design, against the checklist below. Fix
   with update for small changes, render_html with replaceId for layout.

## 3. Checklist (read your screenshots against it)

- **First screen:** the h1 names the category and buyer or place; one hard fact; at most two
  buttons (one on a place), both visible; the hero picture ends inside the first 900px; nothing of
  section two shows.
- **Screens:** every section 900 or 1800 tall at 1440, its h2 first and top-aligned, no section half
  empty (merge or add its picture), no third screen.
- **Edges:** every block on the left line or a column, the last block of a row on the right line;
  splits are text left, visual right, every time (no alternating sides); card rows full, equal height.
- **Visuals:** the product, place or work itself, big; photographs where they fit, none twice; no
  captions; brand icons in their own colours.
- **Type:** one family or a display + text pair, never three; headings at 400–500 weight carried by
  size and tight tracking (not 700–800 bold); h1 72 / h2 48 / h3 28 / body 16 (phone 38/30/24/16);
  labels in sentence case, never all-caps eyebrows over every section; lines at most ~62 characters.
- **Copy:** headings name things; buttons are a verb plus what you get; one main action, worded the
  same everywhere; no slop words, no default-cast names, no invented figures (copy.md).
- **Phone (390):** one column, text before its picture, buttons full width, a menu button instead of
  links, tap targets 44px, nothing overlapping or past the edge.

## Never

- A logo strip, testimonials, ratings or press quotes the brief did not give.
- "Most popular" badges, eyebrow labels over every heading, numbered steps for features that are
  not steps, a stats strip of round numbers.
- Alternating text/visual sides, staggered or tilted cards, a card that peeks behind another.
- Gradient text, glows, glassmorphism, dark sections or diagrams on a place, product or service page.
- A product page that never shows the product; a software page whose UI is a generic dashboard.
- Copying a reference site's copy, pictures or signature look.
