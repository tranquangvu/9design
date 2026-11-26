---
name: landing-page
description: Marketing and landing pages for desktop web: section structure, hero, features, social proof, pricing, CTA, footer.
---
# Landing pages

## Frame
- Root: width 1440, height "hug", vertical, gap 0, background fill. Each section is a full-width frame (width "fill") with horizontal padding 120 (content max ≈ 1200) and vertical padding 96–128.
- Render one section per render call into the root when the page is long: first render the root with the navbar + hero, then use update/replaceId or additional renders for further sections. Keep total nodes per call under ~150.

## Sections (typical order)
1. **Navbar**: height 72, horizontal, mainAlign "space-between", crossAlign "center". Logo (wordmark text 20px 700 or icon + text), 4–5 links (15px, muted), primary button (height 40, radius 8).
2. **Hero**: headline 56–72px, 700, letterSpacing -1 to -2, max ~12 words; subheadline 18–20px muted, width ~640; two CTAs (primary filled + secondary outline); product visual (image node or a mock UI frame) below or to the right.
3. **Logos / social proof**: "Trusted by teams at" + 5–6 company wordmarks in muted gray.
4. **Features**: section title + 3 or 6 cards in rows (horizontal frames, children width "fill"). Card: icon in a 40–48px tinted square (radius 10), title 18–20px 600, description 15–16px muted.
5. **Detail / alternating rows**: text block + visual side by side, alternating sides.
6. **Testimonials**: quote 20–24px, avatar (image, circle) + name + role.
7. **Pricing**: 3 tiers, middle one highlighted (primary stroke or filled background, "Most popular" badge). Price 40–48px 700 with "/month" muted.
8. **Final CTA**: bold colored band, centered headline + button.
9. **Footer**: columns of links (14px muted), copyright row.

## Rules
- One primary color used sparingly for CTAs and highlights; everything else neutral.
- Strong contrast between headline and body sizes; generous whitespace between sections.
- Copy must be specific to the product the user described — concrete benefits, real-sounding numbers, no lorem ipsum.
- Buttons: primary height 48–52, padding [0, 24, 0, 24], radius 10–12, 16px 600 label.
