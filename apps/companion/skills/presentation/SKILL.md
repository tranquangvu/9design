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

## Style
- Use the project's design system: its fonts, primary color as the accent, background and foreground tokens. One slide template: title 56-64px, body 24-28px, generous margins (96px).
- One message per slide in the title ("Checkout now fits on one screen"), not a topic label ("Checkout").
- Few words: no paragraphs; numbers and the screens carry the story.
- Add a prototype so Present plays the deck: prototype with click → navigate to the next slide (dissolve or smart animate), and startFrames on the title slide.
