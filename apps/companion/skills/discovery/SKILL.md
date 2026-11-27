---
name: discovery
description: Product discovery before visual design - a product brief, personas, jobs to be done, the information architecture (sitemap) and user flows, laid out on the canvas. Use when starting a new product or feature, or when the request is vague ("an app for…").
---
# Discovery: think before drawing

Goal: a short, concrete foundation on a page named "Discovery" that the designs follow. Ask the user at most one round of questions when the product, audience or main job is unclear; otherwise make sensible assumptions and state them.

## 1. Product brief (one frame, render_html, page "Discovery")
- One-line product statement: who it is for and what it helps them do.
- Problem and why now; 3 goals with a measurable signal each; non-goals.
- Constraints: platforms (web, iOS, Android), brand, accessibility level, languages.
- Assumptions to validate.
Keep it to one screen of reading: headings, short bullets, no filler.

## 2. Personas (2-3 cards)
Name, role and context, the job they hire the product for, pains, what success looks like, devices and moments of use. Real-sounding, specific, no stock clichés. Write the project-level facts into memory with `remember` (audience, tone) and update the brief with `write_project_brief` only when the user agrees.

## 3. Information architecture
Use `draw_diagram` (direction "down") for the sitemap: top-level sections, their screens, and shared surfaces (settings, notifications, search). Keep top-level navigation to 5 items or fewer.

## 4. User flows
Use `draw_diagram` (direction "right") for the 1-3 most important journeys: start, each screen, decisions (kind "decision" with labeled edges such as "new user" / "returning"), success and failure ends. Include empty, error and permission branches where they change the path.

## 5. Hand over to design
End with the list of screens to design in priority order. When the user is ready, `plan_flow` builds them (and `/explore` tries directions first). Wireframes first when the structure is uncertain (the wireframe skill).
