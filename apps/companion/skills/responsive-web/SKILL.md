---
name: responsive-web
description: Responsive websites and web apps: breakpoints, mobile-first Tailwind, fluid grids, navigation that collapses, type and spacing that scale, what changes between desktop, tablet and phone.
---
# Responsive web

## Draw every width from one HTML
- render_html with `breakpoints: [1440, 768, 390]` (desktop, tablet, phone; add 1024 or 1280 when the user needs them). The same HTML is laid out at each width and drawn as one frame per width, side by side, named "… · Desktop / Tablet / Mobile".
- In a flow, set `breakpoints` in plan_flow: each page is drawn at every width (the first width carries the prototype links).
- Write mobile-first Tailwind: the base class is the phone, `md:` (768+) the tablet, `lg:` (1024+) the desktop, `xl:` (1280+) wide screens. Never design desktop-first with `max-*` overrides.
- Check each version's screenshot: the phone version is where things break (overflowing tables, cramped navs, text that is too large).

## Patterns
- Container: `mx-auto w-full max-w-7xl px-5 md:px-8 lg:px-12`. Section rhythm: `py-16 md:py-20 lg:py-28`.
- Grids: `grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3`. Feature rows: `flex flex-col lg:flex-row lg:items-center gap-10`; put the image first or second on purpose (`order-first lg:order-none`).
- Navigation: phone and tablet show the logo, one primary action and a menu button (`lucide:menu`); from `lg:` the full links (`hidden lg:flex`). Long app sidebars become a top bar with a menu on phones (`hidden lg:flex` sidebar, `lg:hidden` top bar).
- Type: headings scale (`text-4xl md:text-5xl lg:text-6xl`), body stays 16–18px. Line length 60–75 characters (`max-w-2xl` for text).
- Tables on phones become stacked cards (`hidden md:table` + `md:hidden` card list) or scroll horizontally inside `overflow-x-auto`.
- Images: `aspect-[4/3] w-full object-cover` so they keep their shape at every width; art-direct with different aspect ratios per breakpoint (`aspect-square md:aspect-[16/9]`).
- Buttons: full width on phones when they are the main action (`w-full sm:w-auto`), 44px tall touch targets.
- Hiding: show less on small screens only when it is secondary (`hidden md:block`); never hide the main content or action.
- Footers: link columns stack (`grid grid-cols-2 md:grid-cols-4`).

## Mobile web vs app
- A website on a phone is still a website (browser chrome, no tab bar unless it is a web app). For an installed-app feel, use device screens instead (mobile-app skill).
