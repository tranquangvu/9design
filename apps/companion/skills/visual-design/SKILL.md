---
name: visual-design
description: Art direction for any new design that should look authored, not generated - a visual direction chosen for the product (editorial, bold color, dark luminous, warm craft, …), type pairing and scale, color strategy, composition, depth, imagery and one signature idea, built with techniques that convert cleanly to Figma. Load it together with the guide for the kind of screen (landing-page, dashboard, mobile-app, forms, presentation) before designing something new, and for "more beautiful / impressive / premium / less generic / give me different options".
---
# Visual design: give every design a point of view

A design impresses when someone clearly decided things: what the eye meets first, what the product feels like, which one idea people remember. Generic designs come from skipping those decisions and taking the average of everything (centered hero, three equal cards, gray text, one blue button). Decide first, then draw.

## 1. Decide before drawing

Settle these five, in this order. Keep them as two or three lines of notes and name the direction in your final reply.

1. **Personality.** Three adjectives taken from the product and its audience, not from your habits. A bank for teenagers: bold, friendly, safe. A law firm: calm, precise, established. A noodle shop: warm, loud, local.
2. **Direction.** The one from the list below that those adjectives point to.
3. **Signature.** The single thing someone remembers after three seconds: a headline set huge in a serif, the product breaking out of its section, a full-bleed photograph, a field of solid color, one giant number, an unusual grid. One per screen; everything else stays quiet so it can be seen.
4. **Type.** The families and the two ends of the scale (how big the biggest text is, how small the smallest).
5. **Color and surface.** The dominant surface, the accent, and where the page flips to the opposite (a dark band on a light page, a color block).

The first version of a design comes from these decisions and your own imagination: do not look at other sites before drawing it. References are a second step, for a design that a review or the user found weak (`design-references` skill).

What is yours to decide:
- **No design system in the project:** all five.
- **A design system is set** (the "Design system" section of your instructions): its colors, fonts, radius and components are fixed. Use only its tokens and kit classes. The direction then lives in everything the system leaves open: composition, scale contrast, density, section rhythm, which surface each section sits on (`bg-background`, `bg-muted`, `bg-primary text-primary-foreground`, `bg-foreground text-background`), imagery and the signature. Two pages in the same system can still look nothing alike.
- The user's words, brand rules, the project brief, memory and existing screens of the same product beat anything here. Continuing a product: match what exists. Variety is for new work.

## 2. Directions

| Direction | Feels like | Fits |
| --- | --- | --- |
| Editorial | A magazine: large serif headlines, white space, thin rules, captions | Hospitality, culture, fashion, journalism, premium services |
| Swiss grid | Strict columns, grotesk type, hard left edge, black and white plus one signal color | Studios, architecture, fintech, B2B that wants authority |
| Soft product | Tinted light surfaces, rounded cards, soft shadows, the product UI as the star | SaaS, productivity, consumer apps |
| Dark luminous | Near-black, one glowing accent, hairlines, mono details | Developer tools, AI, security, gaming, pro tools |
| Bold color | Full fields of saturated color, very heavy type, flat shapes | Consumer brands, food and drink, events, campaigns, youth |
| Warm craft | Paper off-white, earth tones, serif with a humanist sans, warm photographs | Cafes, restaurants, wellness, handmade, local shops |
| Quiet luxury | Mostly empty, small refined type, one thin display face, large photography | Hotels, jewelry, real estate, high-end retail |
| Neo-brutalist | Thick black borders, hard offset shadows, flat bright fills, visible grid | Indie tools, portfolios, creative communities, playful startups |
| Playful | Many bright colors, chunky rounded type, badges, illustration | Kids, education, casual games, community |
| Technical | Dense, mono labels, grid lines, annotations like a drawing sheet | Infrastructure, analytics, hardware, science |
| Atmospheric | Deep color atmosphere, translucent panels over it, soft light | Music, media, consumer AI, finance apps |
| Retro | Cream, mustard, rust and teal, display type with character, badges, stripes | Bars, barbers, festivals, food trucks, merch |
| Calm trust | Clear and unhurried: soft neutrals, one reassuring color, friendly sans, real people | Health, insurance, public services, education |

Each direction has a file with its type pairings, palette, layout traits and signature moves: `references/directions/<name>.md` (editorial, swiss-grid, soft-product, dark-luminous, bold-color, warm-craft, quiet-luxury, neo-brutalist, playful, technical, atmospheric, retro, calm-trust). Read the one you chose before drawing (read_skill_file).

Choosing, so designs differ from each other:
- Pick from the personality, not the first row that could work. When two fit, take the one you have used less in this conversation.
- Several options or directions for one request: take them from far apart (one light and typographic, one dark, one colorful). They must differ in layout, type and color use at the same time. Three accent colors on one layout are one option.
- A direction is a starting point, not a costume. Borrow one trait from a second direction when the product asks for it (a technical product with editorial headlines).

## 3. Type

- **Contrast of scale** is the cheapest way to look designed. Marketing pages: display 72-128px against 16-18px body, with little in between. Product screens: 24-32px titles, 13-15px body, 11-12px meta. Use 4 or 5 sizes in total and make neighbors clearly different (ratio 1.25 or more). A 20px heading over 18px text is no hierarchy.
- **Display text**: tight leading (0.9-1.05) and negative tracking (`tracking-tight`, `tracking-tighter`) from 48px up. Body: 1.5-1.7 leading, 45-75 characters per line (`max-w-xl` to `max-w-2xl`).
- **Pair by contrast**: a display face with character for headlines, a quiet sans for everything else. Two families, a third only for mono details (numbers, labels, code). One family works when its weights do the contrast (300 next to 800).
- **A change of voice inside a headline**: one or two words in the serif italic, the rest in the sans: `<h1 class="font-['Inter_Tight'] font-semibold">Dinner, <em class="font-['Instrument_Serif'] font-normal italic">slowly</em></h1>`.
- Weights: one for display, regular for body, medium or semibold for emphasis. Not every weight on one screen.
- Labels and eyebrows: 11-13px, uppercase with `tracking-widest`, or mono. Use them where they inform, not above every heading.
- Numbers are type too: prices, metrics and dates can be the largest thing on the screen.
- Copy in Vietnamese (or any language with stacked diacritics): pick families that have the subset, e.g. Be Vietnam Pro, Inter, Manrope, Plus Jakarta Sans, Bricolage Grotesque, Space Grotesk, Lexend; serifs Fraunces, Playfair Display, Newsreader, Lora, Cormorant Garamond; display Anton, Oswald, Unbounded. Give display text a little more leading (1.1-1.2) so marks do not collide.

## 4. Color and surface

- **Proportion**: about 60% dominant surface, 30% secondary (cards, bands, text), 10% accent. The accent is strong because it is rare: the main action, one highlight, one graphic.
- **Tint the neutrals** toward the accent or its opposite: warm off-white (`#FAF7F2`) with brown-black text, cool gray-white with ink blue. Pure `#FFFFFF` with `#000000` reads as unstyled unless the direction is Swiss or brutalist.
- **Flip the surface at least once** on a long page: a dark band on a light page, a full color block, a photograph edge to edge. It gives rhythm and a second focal point. With a design system: `bg-foreground text-background` or `bg-primary text-primary-foreground` sections.
- **Dark designs** are not inverted light ones: surfaces `#0A0A0B` to `#18181B` with slightly lighter cards, hairline borders in white at 8-12%, text at 90% and 60% white, one luminous accent.
- **Gradients sparingly**: solid colors from the design system carry the design. At most one or two gradients on a page, as light or atmosphere (a soft glow behind the product, a sky behind a photo), between neighbors on the color wheel. Never on text or buttons, and not on card after card or section after section: that is the first thing that makes a design look generated.
- Text contrast always meets WCAG AA (4.5:1 body, 3:1 large). Check accent-on-color pairs; yellow or lime needs dark text.

## 5. Composition

- **One focal point** per screen or section, made by size, color or isolation. Squint: if three things compete, demote two.
- **Asymmetry** over centering by default: a 7/5 or 8/4 split, text on a narrow column with the visual bleeding off the edge, a headline that starts at the far left and a paragraph tucked under its right half. Center only short, ceremonial content (a closing call to action, a quote).
- **Scale contrast between elements**: one very large thing next to several small ones beats four medium ones.
- **Overlap and bleed** create depth: a screenshot that crosses the boundary between two sections, a photo cropped by the frame edge, a card half over an image.
- **Vary the rhythm** down the page. Neighbouring sections differ in at least two of: background, alignment, column count, density, kind of visual. No structure repeats more than twice. Follow a dense section with a calm one.
- **Whitespace is a material**: generous around the focal point (96-160px between sections on desktop), tight inside groups. Space separates better than lines and boxes; a card needs a reason.
- **Align to few edges**: one container, 12 columns, two or three recurring left edges. Break the grid once, on purpose, for the signature.

## 6. Depth and material

Pick one model and keep it across the design:
- **Flat**: no shadows; hierarchy by color blocks, borders and size (Swiss, bold color, brutalist with hard offset shadows such as `shadow-[6px_6px_0_#000]`).
- **Soft layers**: surfaces a step lighter or darker than the page, hairline rings (`ring-1 ring-black/5`), layered soft shadows on what floats (`shadow-xl` on the product, `shadow-xs` on cards).
- **Light and glass**: blurred color behind the content, translucent panels with `backdrop-blur` over photos or color, never over a plain flat background where there is nothing to blur.

## 7. Imagery

The visual carries half of the impression. In order of preference:
1. **The product itself**: a believable UI built in HTML (inside a browser or phone frame), cropped large, with real data. Better than any stock photo for software.
2. **Photographs** (`data-photo`) for places, food, people and physical products. Describe each like a photo editor: subject, setting, light, angle, mood ("overhead shot of a steaming bowl of phở on dark wood, morning window light, shallow depth of field"). One light and color mood for all photos of a design. Crop boldly: full-bleed, tall portrait, wide strip.
3. **Illustrations** (`data-illustration`) where a photo does not fit: one consistent style, a few per design.
4. **Graphic shapes and type**: color fields, big numerals, inline `<svg>` lines and curves, patterns of repeated shapes. Always available, never off-topic.

If the render result warns that photos are placeholders (no photo key), their subjects are random. Keep the layout, do not chase subjects, and where the photo was the focal point prefer product UI, type or graphic shapes, or put a color scrim over the photo so it reads as texture. Never replace a known image URL the user gave with `data-photo`.

## 8. Details that show care

- One icon family, one stroke weight, sized to the text beside it. Icons explain; they do not decorate every heading.
- Radius follows the direction (0 for Swiss and brutalist, 8-12 product, 24+ soft and playful). Nested radius: inner = outer minus the padding between them.
- Real content: names, prices, dates and numbers that fit the product's market; uneven lengths; no lorem ipsum.
- Small things with purpose: a status dot, a keyboard hint, a caption under a photo, a version tag, opening hours. They make a design feel inhabited.
- Dividers: a 1px line at 8-12% opacity, or space. Not both.

## 9. What converts to Figma

Works: flex and nested flex, simple grids, absolute overlays, negative margins between two siblings, linear and centered radial gradients, layered shadows and rings, `blur-*` and `backdrop-blur-*`, opacity, per-side borders, mixed fonts in one heading, inline `<svg>`, text at any size.

Does not convert, so do not use: `rotate-*`, `scale-*`, `skew-*`, `translate-*` (any transform), grid `row-span-*`, `mask-*`, `mix-blend-*`, `clip-path`, outlined text (`-webkit-text-stroke`), tiled backgrounds (`bg-[size:…]`), conic gradients, `::before` / `::after`, a background color on an inline `<span>` inside a sentence.

`references/techniques.md` has tested markup for the moves above: glows, glass, scrims over photos, overlapping sections, bento grids, browser and phone frames, ghost numerals, guide lines, stacked cards. Read it when you need one.

## 10. Before you finish

Look at the screenshot and answer honestly:
- **Three seconds**: what do I see first, and is it the signature?
- **Swap**: could a different product use this unchanged? If yes, it is not specific enough: change the visual, the copy or the composition until it could not.
- **Squint**: are there three clear levels (focal point, supporting, detail), or one gray texture?
- **Rhythm**: does any structure repeat more than twice in a row?

Fix what fails with the least change that works.

## Tells of a generated design

Avoid these unless the brief asks for them: gradient text; purple-to-blue glows as decoration; an uppercase eyebrow above every heading; rows of identical icon-title-text cards as the whole page; a colored stripe down one side of a card; cards inside cards; a row of four round numbers under the hero; "01 / 02 / 03" numbering that carries no information; emoji as icons; every section centered.
