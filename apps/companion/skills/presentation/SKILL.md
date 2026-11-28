---
name: presentation
description: Present designs to stakeholders - slide decks and case studies built on the canvas from the actual screens (shown as images), with the problem, the decisions and the flow. Use for "make a presentation", "slides", "case study", "pitch the design".
---
# Presentations from the design

Build slides as 1920×1080 frames with render_html on a page named "Presentation" (each slide beside the previous one: besideId). Screens appear as images of the real frames: <img src="figma://node/<frame id>" class="…object-contain">, so the deck always shows the current design. Get ids from get_page_overview or the flow.

## Structure (8-12 slides)
1. Title: product, what this deck covers, date.
2. The problem and who it is for (one persona quote or a number).
3. Goals and how success is measured.
4. The user flow: the flow's diagram (draw_diagram or the frame drawn with the flow) as an image.
5-8. Key screens: one idea per slide, the screen large (60-70% of the slide) with 2-3 short callouts on the decisions that matter (why this layout, what changed, what it solves).
9. States, responsive versions or the design system, if relevant: a row of 3-4 screen images.
10. Before / after or the directions explored, with the reason for the choice.
11. Next steps and open questions.

## Slide layouts
A deck where every slide is a title above a centered picture is a slideshow of screenshots. Use different layouts for different jobs, and never the same one three times in a row:
- **Statement**: one sentence at 96-144px on a full color or dark surface. For the title, the problem and section breaks.
- **Big number**: one figure at 240-360px with a sentence beside it that says what it measures.
- **Screen left, argument right** (and mirrored): the screen at 60-70% of the slide's height in a phone or browser frame, cropped by the bottom edge; a short title and 2-3 callouts on the other side.
- **Annotated screen**: the screen centered and large, with numbered markers on it and a legend of the same numbers at the side.
- **Close-up**: a crop of one part of a screen at 150-200% (the frame's image in a box with `object-cover`), filling half the slide edge to edge, for a single detail.
- **Row of screens**: 3-5 phones or cards in a row on a tinted band, each with a one-word caption, for a flow, states or responsive widths. The middle one may be larger.
- **Before / after**: two halves with contrasting surfaces, labelled.
- **Quote**: a user's words at 56-72px with name and role, one portrait.
- **Grid of evidence**: 2×2 or 3×2 cells with hairlines for principles, risks or next steps: a short title and one line each.

## Style
- Load the `visual-design` skill for the look. Use the project's design system: its fonts, primary color as the accent, background and foreground tokens. Two or three slide surfaces that alternate with purpose (light for content, dark or primary for statements), one type scale: statement 96-144px, title 56-72px, body 28-32px, labels 20-22px. Margins 96-120px.
- One message per slide, written as the title ("Checkout now fits on one screen"), not a topic label ("Checkout").
- Few words: no paragraphs. Numbers and the screens carry the story.
- Screens sit in frames with a shadow on a surface that contrasts with them (light screens on a tinted or dark slide), large enough to read. Let them bleed off an edge rather than float small in the middle.
- A quiet footer on content slides: project name left, section in the middle, slide number right, 18-20px muted.
- Add a prototype so Present plays the deck: prototype with click → navigate to the next slide (dissolve or smart animate), and startFrames on the title slide.
