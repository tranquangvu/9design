---
name: wireframe
description: Low-fidelity wireframes - grayscale structure, real content priorities, no visual styling - and turning approved wireframes into high-fidelity designs. Use for "wireframe", "lo-fi", "sketch the layout", or when the structure is still uncertain.
---
# Wireframes

Wireframes decide structure, hierarchy and content, cheaply. They must not look finished.

## Drawing (render_html)
- Grayscale only: white background, neutral-100/200 blocks, neutral-300 borders, neutral-900 and neutral-500 text. No brand colors, shadows, gradients or radius above 4px.
- One system font (Inter), sizes from a simple scale (32 / 20 / 16 / 14 / 12), weights 400 and 600 only.
- Images: a neutral-200 box with a diagonal cross (an inline SVG of two lines) and a short label of what it shows ("Photo: team at work"). No photos, no data-photo.
- Icons: a 20px neutral-300 rounded square or a simple lucide outline, never colored.
- Real headings and labels, realistic lengths; body copy as 2-3 gray bars (h-2 rounded) when the words do not matter yet.
- Buttons: outlined rectangles with the real label; the primary one filled neutral-900.
- Name every section with data-name; add a short annotation (annotate, category "Content") for anything a block stands for.
- Same widths as the final design (1440 / 390), so the layout transfers.

## Flows
Wireframe whole flows with plan_flow like any app; prototype links work the same, so the flow can be clicked through before visual design.

## Wireframe → high fidelity
When the user approves a wireframe: read it (get_selection), keep its structure, order, content and data-names, and rebuild it with the project's design system (kit classes, tokens, real photos, icons) beside the wireframe (render_html with besideId). Do not change the structure silently: if the visual design needs a structural change, say so.
