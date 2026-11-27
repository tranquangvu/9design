---
name: mobile-app
description: Native and mobile-web app screens for iOS, Android and iPad: device frames, safe areas, system bars, navigation patterns, touch targets, platform conventions (Apple HIG, Material 3), scrolling and fixed bars.
---
# App screens

## Frame
- Call render_html with `device`: `iphone` (393×852), `iphone-pro-max` (440×956), `iphone-se` (375×667), `android` (412×917), `android-compact` (360×800), `ipad` (820×1180). Pick the platform the user names; otherwise iPhone, and offer Android versions.
- The status bar and the home indicator (iOS) or gesture handle (Android) are drawn for you as fixed layers. Use `systemBars: "light"` when the top of the screen is dark or a photo. Do not draw them yourself.
- Root: `flex flex-col min-h-(--screen-height) bg-…`. Content starts below `pt-(--safe-top)`; the last bar ends with `pb-(--safe-bottom)`.
- One screen is one device tall. Longer content scrolls in the prototype, so keep writing it top to bottom. Tab bars, bottom action bars and FABs that stay put: `fixed` (they are lifted to the screen and fixed while scrolling). Pad the scrolling content (`pb-28`) so the last item clears them.
- Inner scrolling regions: `overflow-y-auto` with a fixed height or `flex-1 min-h-0`. Carousels: `flex gap-3 overflow-x-auto` with fixed-width items (`w-64 shrink-0`), showing part of the next card.

## Native kit
When the design system lists iOS or Android components (`ios-*`, `md-*` classes), build app screens from them: navigation and tab bars, grouped lists, buttons, switches, segmented controls, chips, FABs, text fields and sheets. They follow the guidelines below, use the project's colors, and buttons, switches and chips become instances of the file's components. Without them, draw the same patterns with Tailwind.

## Navigation in the prototype
- Back buttons and close buttons: data-link="back".
- Pickers, filters, share menus: plan them as pages with presentation "sheet" (they slide up over the screen); confirmations as "modal".
- Tab bar items link to each tab's page; they switch in place. Other links push (iOS) or slide (Android) automatically.

## iOS (Apple Human Interface Guidelines)
- Navigation bar: 44px tall under the status bar. Back is a chevron (`lucide:chevron-left`, 24) plus the previous title in the tint color; the title is centered, 17px semibold. Root screens use a large title (34px bold, left, `px-4 pb-2`) that sits under a compact bar.
- Tab bar: 49px plus the home indicator area, 3–5 tabs, icon 24–28 over a 10px medium label, the active tab in the tint color, a hairline top border, translucent background (`bg-white/80 backdrop-blur`).
- Lists: inset grouped sections (`mx-4 rounded-xl bg-white` on `bg-[#F2F2F7]`), 44px minimum rows, 16px insets, hairline separators inset from the leading edge, trailing chevrons (`lucide:chevron-right`, muted) or values. Section headers 13px uppercase muted.
- Controls: buttons 50px tall, radius 12–14, full width for the primary action; switches, segmented controls, sheets with a grabber (36×5 pill) and a 10px top radius; action sheets and alerts centered.
- Type: SF-like sizes: large title 34, title 28/22/20, headline 17 semibold, body 17, callout 16, subhead 15, footnote 13, caption 12/11. Inter stands in for SF Pro.
- Spacing: 16 side margins (20 on Pro Max), 8-point rhythm.

## Android (Material 3)
- Top app bar: 64px, title left-aligned (22px regular for small, 28–32px for medium/large app bars), navigation icon left (`material-symbols:arrow-back`), up to 3 action icons right.
- Navigation bar: 80px plus the gesture area, 3–5 destinations, the active one with a pill indicator (64×32, rounded-full, secondary container color) behind its icon, 12px medium labels.
- FAB: 56×56 rounded-2xl (16) in the primary container color, bottom-right 16 from the edges, above the navigation bar; extended FAB with a label when there is room.
- Lists: 56/72/88px rows (one, two, three lines), 16 side padding, leading icon or 40px avatar, supporting text 14px muted, no chevrons. Cards: rounded-xl (12), filled, elevated or outlined.
- Controls: buttons 40px tall, rounded-full, 24 side padding; text fields 56px (filled or outlined, rounded-t / rounded-sm); chips 32px rounded-lg; bottom sheets with a drag handle (32×4) and a 28px top radius.
- Type (Material scale): display 57/45/36, headline 32/28/24, title 22/16/14, body 16/14/12, label 14/12/11. Roboto is the platform font (Google Fonts has it); keep the product's font if it has one.
- Icons: Material Symbols (`material-symbols:…`) on Android, rounded or outlined consistently.

## iPad
- Sidebar (320px) plus content, or a split view (list 375px + detail). Content max ~700px wide in reading views. Toolbars instead of tab bars when there is a sidebar.

## Everywhere
- Touch targets at least 44×44 (iOS) / 48×48 (Android), 8px apart. Primary actions in the thumb zone (bottom third) on tall phones.
- Body text 15–17px; never below 11px. Truncate long single-line labels; let content text wrap.
- Real content: realistic names, numbers and photos (`data-photo`), avatars as circles.
- States matter more on phones: empty, loading (skeletons), offline, error, permission prompts; plan them with plan_variants when the flow needs them.
- Flows: plan_flow with `device`, so every screen shares the size and the system bars; link tabs and rows with data-link.
