---
name: dashboard
description: Product and web-app screens that work with data - dashboards, analytics, admin panels, CRMs, tables, kanban boards, inboxes, settings inside an app, detail pages. Six screen layouts beyond "sidebar plus four KPI cards", how to give a screen one clear story, accurate charts (make_chart), tables, density, navigation, states and realistic data.
---
# Dashboards and app screens

A good app screen answers one question fast ("how is the store doing today?", "what needs my attention?") and lets the user act. A weak one lists every number at the same size. Decide the question first, then give its answer the most space.

For a new product also load the `visual-design` skill: app screens have personality too (density, type, how color is used, dark or light), within calmer limits than marketing pages.

## 1. Decide

1. **Who and what for**: the role (owner, analyst, support agent) and the one question this screen answers.
2. **The lead**: the single element that answers it. It gets a third to a half of the first screen: a large chart, a table, a board, a map, a number with its trend.
3. **Support**: 2-4 secondary blocks that explain or qualify the lead. Everything else goes to another tab or screen.
4. **Actions**: the one or two things users do most from here, in the page header.

## 2. Layouts

Choose by the job; do not default to the first.

- **Sidebar + canvas** - a 240-264px sidebar (logo, 5-8 items in 2 groups, account at the bottom), the page in the rest. The standard for apps with many areas. Variations: a 64px icon rail; a rail plus a secondary list column.
- **Top navigation + wide canvas** - a 56-64px bar with tabs or links; the content uses the whole width. For products with few areas and wide data (analytics, finance).
- **List-detail** - a list column (320-400px) with one row selected, the detail beside it, optionally a third column for context. Inboxes, CRM, tickets, orders.
- **Overview bento** - an unequal grid in which the lead takes a large cell and smaller cells hold the supporting blocks. Home dashboards and personal tools (finance, health, smart home).
- **Board or timeline** - columns of cards (kanban), a calendar, a gantt. The header holds filters and views; the board fills the rest.
- **Focused workspace** - one object fills the screen (a document, a canvas, a map) with slim tool panels left and right and a compact top bar.

Frame: width 1440, height 900 for a screen that fits (or let it grow for a long page). Root `flex h-[900px]`, sidebar `w-64 shrink-0`, main `flex-1 flex flex-col`, content padding 24-32px, gaps 16-24px. With a design system use the kit: `ds-nav-item` (sidebar), `ds-tabs`, `ds-card`, `ds-table`, `ds-badge`, `ds-btn`, `ds-input`, and `bg-sidebar` for the sidebar surface.

## 3. Page header

One row: the page title (20-28px semibold) with a one-line status or date range beside or under it, and on the right the controls: search, a date-range button, filters, the primary action. Breadcrumbs above the title on detail pages. Tabs under the header for views of the same object.

## 4. Numbers

- Not every metric is a card. Options: one **lead metric** set at 48-72px with its trend and a sparkline; a **strip** of 3-5 figures separated by hairlines in one surface; **cards** only when each needs its own chart or action.
- A metric has four parts: a plain label, the value, the change against a stated period ("+12.4% vs last week"), and context where it helps (target, sparkline). Up is not always good: color the change by meaning (green good, red bad), with an arrow icon so it does not rely on color.
- Format like the product's market: `₫12.480.000`, `$48,290`, `1.2M`, `3m 42s`, `Mar 14`. Right-align numbers in columns.

## 5. Charts

Use `make_chart` for every data chart (bar, stacked-bar, horizontal-bar, line, area, donut, pie): it returns HTML with an accurate SVG in the design system's chart colors. Put the returned HTML inside a card in your render_html. Do not draw charts by hand with divs.

- Pick by the question: change over time → line or area; comparing categories → bar (horizontal when labels are long); parts of a whole (up to 5) → donut or stacked bar; one value against a target → a progress bar.
- Give it shape: seasonality, a dip, a recent rise. Flat or perfectly linear data looks fake. 7-12 points for a trend, 4-8 categories for bars.
- Around the chart: a title that states the finding or the measure ("Revenue, last 30 days"), the total or current value large above it, a range control (7d / 30d / 90d as a small segmented control) at the right.
- The lead chart is wide (700-1000px, 280-360px tall). Small supporting charts 280-400px wide. Pass `width` and `height` to fit the card.
- Sparklines and tiny bars inside tables or metric cards: an inline `<svg>` polyline, 80-120px wide, one color.
- One or two colors carry most charts; more only when series must be told apart.

## 6. Tables and lists

- Columns: the identifying column first (name with an avatar or thumbnail and a muted second line), then 4-6 columns, numbers right-aligned, status as a badge, the row action (a "more" icon button) last. Hide what is not needed to decide.
- Rows 44-56px (36-40px in dense tools), hairline between rows, no vertical lines, no zebra unless very wide. Header 12-13px medium, muted.
- Above: a toolbar with search, 2-3 filter chips, view options, count ("128 orders"). Below: pagination or "Showing 1-8 of 128".
- 6-10 rows with varied, plausible data: different name lengths, a mix of statuses, one row in an attention state. One row hovered or selected shows interaction.
- Cards instead of a table when items are visual (products, files, people): a grid of 3-4 per row.

## 7. Density and hierarchy

- Type: page title 20-28, section titles 15-16 semibold, body 13-14, meta 12. Leading 1.4-1.5. With the design system's compact styles follow their sizes.
- Three levels of surface at most: page, card, inset (an input, a table header). Hairline borders or a faint shadow, not both heavy.
- Color only for meaning: the primary action, the selected navigation item, status, the data. A large tinted area needs a reason.
- Align card edges to a grid (12 columns: 8 + 4, 4 + 4 + 4, 3 + 3 + 6). Equal heights in a row; push footers and buttons down with `mt-auto`.
- Give the eye a rest: one area of the screen is clearly the lead, margins are consistent, groups have titles.

## 8. Make it this product's

- The sidebar names real areas of this product in the user's words ("Orders", "Kitchen display", "Suppliers"), with a workspace or store switcher on top and the signed-in person at the bottom.
- Data tells a believable story for one business on one day: names from the market, real-looking products and prices, dates that agree with each other, totals that add up.
- Add the small live details: a status dot ("Syncing"), unread counts, a keyboard hint (⌘K) in the search field, the last-updated time, an empty slot with an invitation ("Add a goal").
- One distinctive block that only this product would have: a map of deliveries, a seating plan, a funnel, a heat calendar, a patient timeline, a 3-step pipeline.

## 9. States

A screen is not only its full state. When the request covers more than the happy path, plan them with plan_variants (kind "states"): empty (what this is for and the one action that fills it), loading (skeletons shaped like the content), error, a filtered list with no results, long content.

## 10. Before you finish

- Squint: is the lead obvious, or is it a wall of equal cards?
- Can the user tell what period the numbers cover and what changed?
- Do columns, card edges and baselines line up? Any number without a unit or label?
- check_design for cut-off text and contrast (muted text on tinted cells fails often).
