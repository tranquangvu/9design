---
name: mobile-app
description: Mobile app screens (iOS/Android): frame sizes, safe areas, navigation bars, tab bars, touch targets, list and card patterns.
---
# Mobile app screens

## Frame
- Root frame: width 390, height 844 (iPhone 15). Android: 412 x 917. Use `clip: true` and a background fill.
- Root layout vertical, gap 0. Build it from stacked regions: status bar → top bar → scrollable content → bottom bar.

## Regions
- **Status bar**: horizontal frame, width "fill", height 54, padding [0, 24, 0, 24], mainAlign "space-between", crossAlign "center". Time text "9:41" (15px, 600) on the left; `lucide:signal`, `lucide:wifi`, `lucide:battery-full` icons (16px) on the right.
- **Top bar**: height 44–56, horizontal, padding [0, 16, 0, 16], crossAlign "center". Back icon `lucide:chevron-left` (24) + title (17px, 600). Large titles: 34px, 700, under the bar with padding [0, 16, 8, 16].
- **Content**: vertical, width "fill", height "fill", padding 16, gap 16–24.
- **Tab bar**: horizontal, width "fill", height 83 (includes the 34px home indicator area), padding [8, 0, 34, 0], mainAlign "space-between", top border via stroke or a 1px rect, background surface color. 4–5 items, each a vertical frame width "fill", crossAlign "center", gap 4: icon 24 + label 10–11px. The active item uses the primary color; the others use a muted neutral.

## Rules
- Minimum touch target 44 x 44. Buttons: height 48–52, radius 12–14, full width ("fill") for primary actions.
- Body text 15–17px, secondary 13–15px, captions 11–12px. Never below 11px.
- Horizontal screen padding 16 (20 for spacious designs). Consistent gaps between cards (12–16).
- List rows: horizontal, height 56–72, padding [12, 16, 12, 16], gap 12, leading icon/avatar, text stack width "fill", trailing chevron `lucide:chevron-right`.
- Cards: radius 16, padding 16, subtle stroke (#E5E7EB-like) or a soft shadow { color: "#0000000F", x: 0, y: 2, blur: 8 }.
- Avatars and thumbnails: image nodes with picsum URLs, radius = half the size for circles.
- Respect platform feel: iOS uses SF-like spacing and centered titles in nav bars; Android (Material) uses left-aligned titles and FAB buttons (56 x 56, radius 16).
