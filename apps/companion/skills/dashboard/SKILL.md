---
name: dashboard
description: Data-dense web app screens: admin dashboards, analytics, tables, KPI cards, charts drawn with shapes, sidebars.
---
# Dashboards and app screens

## Frame
- Root: width 1440, height 900 (or "hug"), horizontal layout, gap 0, neutral page background (e.g. #F8FAFC or the file's surface token).
- **Sidebar**: vertical, width 240–264, height "fill", padding [24, 16, 24, 16], gap 4, white or dark background. Logo row at the top, nav items (height 36–40, radius 8, horizontal, gap 12, icon 18–20 + label 14px), active item tinted with the primary color at low opacity.
- **Main**: vertical, width "fill", height "fill", padding 32, gap 24. Header row: page title 24–28px 700 + actions (search input, date range button, primary button) with mainAlign "space-between".

## Components
- **KPI cards**: a horizontal row of 4 cards (width "fill"). Card padding 20, radius 12, stroke #E5E7EB-like. Label 13–14px muted, value 28–32px 700, delta chip (e.g. "+12.4%", green or red text on a tinted pill, radius 999).
- **Charts** (no chart library — draw with shapes): bar charts as a horizontal frame with crossAlign "end" and rect bars of varying height; axis labels 11–12px muted; gridlines as 1px rects. Line/area charts are fine as an svg node with a simple polyline path. Always include a title, legend and realistic values.
- **Tables**: a vertical frame with a header row (12–13px, 600, muted, uppercase optional) and data rows (height 48–56, padding [0, 16, 0, 16], 1px dividers). Columns are frames with fixed widths or width "fill"; keep the same column widths across rows. Status as colored pills; numbers right-aligned.
- **Filters / tabs**: segmented controls as a horizontal frame with a tinted background and a white selected segment.

## Rules
- Density: 14px body, 12–13px secondary. Align everything to an 8px grid.
- Use color only for meaning (status, deltas, the primary action, the selected nav item).
- Realistic data: plausible names, dates, currencies and magnitudes that match the product.
