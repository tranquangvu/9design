---
name: landing-page
description: Marketing websites and landing pages - home, product, pricing, launch and waitlist pages, sites for a business (restaurant, studio, shop, clinic, hotel), portfolios, events. A page plan by kind of business, twelve hero compositions, a library of section patterns with variants, rhythm rules so no two pages look alike, sizes for desktop and phone, and copy rules.
---
# Landing pages

A landing page is an argument told top to bottom: what this is, why it matters to me, proof, what to do next. Design the argument for this business, then give it one strong visual idea. Do not start from a list of sections.

For a new page also load the `visual-design` skill and choose the direction first. This skill decides structure; that one decides the look.

## 1. Plan the page from the business

Pick the row that fits, then adapt. The order follows the visitor's questions.

| Kind | The hero shows | Then, in order |
| --- | --- | --- |
| Software / SaaS | The product UI, large | Proof (logos or one number) → the 3-5 capabilities, each shown with UI, not icons → how it fits the workflow → one customer story → pricing → FAQ → closing action |
| Consumer app | The phone with the key screen | The 3 moments it improves (screen + sentence each) → social proof (ratings, quotes) → how it works → download |
| Place (restaurant, cafe, salon, gym, clinic, hotel) | The place or the food, as a photograph | What you get (menu / services / rooms with prices) → the people or the story → hours, address, map → booking |
| Physical product / shop | The product, isolated and large | What makes it different (3 details, close-up crops) → in use (lifestyle photos) → specs / sizes → reviews → buy |
| Studio / agency / portfolio | A statement in type, or one piece of work full-bleed | Selected work (large, few) → services → clients → about → contact |
| Event / launch / waitlist | The name, date and place, set as a poster | Why come / what is launching → line-up or agenda → tickets or the email field → practical details |
| Community / nonprofit / education | People, in a real photograph | The need → what we do (3 programs) → impact with sources → how to join or give |

Keep 5 to 8 sections. A section earns its place by answering a question the visitor has at that point. Drop the ones this business has no content for (no testimonials section without testimonials, no logos for a corner bakery).

## 2. Choose the hero

The hero is the signature. Choose the composition that suits the content you have; never default to the first. `references/heroes.md` describes each with its markup skeleton.

1. **Split** - text left (5-6 columns), visual right, bleeding off the edge.
2. **Product stage** - short centered headline, the product window wide beneath it, cropped by the section's bottom edge.
3. **Full-bleed photograph** - the photo fills the first screen, text at a bottom corner over a scrim.
4. **Type poster** - the headline is the image: enormous, filling the width, almost nothing else.
5. **Bento hero** - the headline is one cell in a grid of product fragments, photos and facts.
6. **Framed stage** - an inset rounded container in a bold color or photo holds the whole hero; the page color shows around it.
7. **Editorial masthead** - small labels and rules on top, a wide serif headline, a standfirst pushed to one side, a wide image below.
8. **Offset collage** - two or three overlapping images or cards at different sizes beside a short text block.
9. **Object on color** - one product or phone centered on a flat field of color, text above and below or to one side.
10. **Search / action first** - the main action itself (booking bar, search field, email capture) is the centerpiece under a short headline.
11. **Stat or price lead** - one enormous number or price carries the hero, with the sentence that explains it.
12. **Split screen 50/50** - two full-height halves in contrasting surfaces: one text, one image or color.

Fit: software → 2, 1, 5, 6. Places → 3, 7, 8, 12. Products → 9, 1, 8. Studios → 4, 7, 5. Events → 4, 11, 12. Apps → 9, 1, 6. When the conversation already holds a page with one composition, use another for the next product.

Hero rules:
- One headline, one supporting sentence, one primary action (a second, quieter one at most). No badge above, no stat row below, unless either carries real information.
- The first screen (about 900px on desktop) shows what the business is and gives the next step.
- The visual is specific: the actual product screen, the actual kind of food, the actual place.

## 3. Compose the sections

`references/sections.md` holds the library: several patterns for each job (showing features, proving, pricing, answering, closing, footer) and when to use which. Read it when you plan the page.

Rhythm, the part that keeps pages from looking generated:
- **No two neighbors alike.** Adjacent sections differ in at least two of: background surface, alignment (left / centered / split), column structure, density, kind of visual.
- **One row of equal cards per page, at most.** Other lists become alternating rows, a bento, a table, a numbered timeline, a horizontal strip of photos, or plain typographic lists with rules.
- **Flip the surface** once or twice: a dark band, a color block, a full-bleed photo. The closing action is a natural place; a quote or a number mid-page is another.
- **Alternate calm and dense**: after a full bento, a section with one sentence and lots of space.
- **A second moment**: besides the hero, one more section gets something memorable (a giant number, a full-width photo, a product close-up crossing into the next section).
- Section headings vary in form: a left-aligned headline with the paragraph beside it, a centered short one, a huge one-liner, a small label with a rule. Not a centered eyebrow + heading + subtitle every time.

## 4. Sizes

Design the page responsive in one render_html with `breakpoints: [1440, 768, 390]`, mobile-first classes (the `responsive-web` skill has the patterns). One call holds the whole page.

- Container: `mx-auto w-full max-w-7xl px-5 md:px-8 lg:px-12` (max-w-6xl for text-led pages). Full-bleed elements sit outside it.
- Section padding: `py-16 md:py-24 lg:py-32`; a tight transition (logos, a word band) `py-8 lg:py-12`. Vary it: not every section gets the same padding.
- Navbar: 64-80px. Logo left, 3-5 links, one action. On phones: logo, action, menu button.
- Hero headline: `text-5xl md:text-6xl lg:text-7xl` up to `lg:text-8xl` / `lg:text-9xl` for type-led heroes, leading 0.95-1.05, tracking tight, at most three lines. Supporting sentence `text-lg lg:text-xl`, `max-w-xl`.
- Section headings: `text-3xl md:text-4xl lg:text-5xl`. Body 16-18px. Card titles 18-22px.
- Buttons: 44-52px tall on marketing pages, `px-6`; with a design system use `ds-btn ds-btn-lg`.
- Product window in a hero: 1000-1200px wide on desktop. Phone mockup: 280-320px wide.
- Footer: generous (`py-16`+), not an afterthought: a large wordmark or closing line, link columns, small print.

## 5. Copy

- The headline says what this is or what the visitor gets, in plain words, 3-9 words. A clever line needs a plain sentence under it that names the product and the audience.
- Buttons are a verb plus what happens: "Book a table", "Start a free trial", "See the menu". The main action keeps the same wording in the navbar, the hero and the closing section.
- Specific over superlative: "Invoices paid in 9 days on average" beats "Get paid faster". No filler (seamless, powerful, next-generation, unlock, elevate, revolutionary).
- Use the facts the user gave. What you must invent stays plausible and modest: realistic prices and hours, names that fit the market and the country, uneven numbers (4.8, 1,240), no fake famous logos (use plain wordmarks of invented companies), no "10,000+ happy customers" unless the brief says so.
- Section headings name the thing ("Menu", "Rooms and rates", "Works with your tools") or state one plain claim. Vary sentence shapes; not every heading a two-part slogan.
- Write in the language of the request and the market (a Vietnamese restaurant site in Vietnamese unless told otherwise).

## 6. Photographs

Places, food, people and physical products need photographs; software needs its UI. Describe every `data-photo` concretely and keep one light and mood across the page.

When the render result warns that photos are placeholders (no photo key), subjects are random: keep the layout and treat photos as texture (scrims, crops), let type, color and product UI carry the page, and tell the user once that a photo key gives matching photos. Never swap a specific image URL the user provided for `data-photo`.

## 7. Before you finish

Screenshot each width and check:
- The first screen: is it obvious what this is and what to do, and is there one focal point?
- Scroll the page in your head: does any structure repeat? Is there a surface flip? A second moment?
- lineChecks: fix headings with a stub last line by editing the copy or the width.
- Phone: nothing overflows, the headline is not more than four lines, actions are full width, images keep their crop.
- Could this page belong to a competitor with the logo swapped? If yes, make the hero visual and the copy more specific.
