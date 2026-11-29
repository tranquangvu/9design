# Reference sources

Addresses of the built-in galleries for `browse_reference`. They show websites and web apps only; a mobile app uses the user's sites marked mobile, or none. To find a design by what it is, `search` the library first; these addresses are for looking at a whole category. Open the most specific one you can; if an address no longer exists, open the index above it and use `find`. Besides these, the sites the user added (listed under "Reference sites" in your instructions) and sites the user linked in their message open too, and come first when they fit. Links that lead anywhere else (live template demos on other domains, Figma, GitHub) are not followed.

## shadcnspace.com

| What | Address |
| --- | --- |
| Blocks index (all categories) | `https://shadcnspace.com/blocks` |
| One block category | `https://shadcnspace.com/blocks/<group>/<category>` |
| One block | its heading on the category page: `https://shadcnspace.com/blocks/<group>/<category>#<id>` (e.g. `#hero-63`). Open the category with `height: 1300`, `scroll` with the heading's ref, `read` with it for the description (the preview is not always shown in place) |
| Animated blocks | `https://shadcnspace.com/animated-blocks` then `/animated-blocks/<slug>` |
| Full pages | `https://shadcnspace.com/pages` then `/pages/<slug>` (e.g. `landing-page-12`) |
| Templates (multi-page sites) | `https://shadcnspace.com/templates` then `/templates/<slug>` |
| Admin dashboard | `https://shadcnspace.com/admin-dashboard` |
| Components and variants | `https://shadcnspace.com/components/<name>` |

Block categories (`<group>/<category>`):
- `marketing/`: hero-section, pricing-section, portfolio-section, feature-section, about-us-section, team-section, navbar-section, testimonials-section, services-section, cta-section, contact-section, faq-section, blog-section, footer-section, newsletter-section, logo-cloud, gallery, bento-grid-section, integration, biolink, download, chat-bubble, waitlist, login, register, two-factor-authentication, forgot-password, verify-email, timeline, cookie-consent, compare, announcement-bar
- `ecommerce/`: product-category, product-overview, product-listing, product-quick-view, checkout, coupon, frequently-bought-together, product-comparison, receipt
- `dashboard-ui/`: ai-chat, ai-ops, workflow-builder, dashboard-shell, charts-component, statistics-component, widgets-component, empty-state, tables, datatable, sidebars, topbars, dialog, forms
- `applications/`: chat-application, note-application, email-application, kanban-application, calendar-application, user-profile

A category page shows each block under a heading like "Hero 63 - Pizza Menu Hero" with a description; `scroll` with the heading's ref to see it, `read` with the ref for the description. Hero titles name an industry, which makes them quick to match to a product.

Pages by kind (on `/pages`): landing page, blog, blog details, pricing, FAQ, changelog, contact, integration, error, about us.

Components: accordion, alert, avatar, badge, breadcrumb, button, calendar, card, carousel, checkbox, combobox, command, date-picker, dialog, drawer, dropdown-menu, field, file-upload, input, input-otp, pagination, popover, progress, radio-group, rating, select, sheet, skeleton, slider, stepper, switch, tabs, textarea, toggle, tooltip, and animated ones (animated-list, animated-text, marquee, number-ticker, orbiting-circles, shine-border).

## shadcnblocks.com

| What | Address |
| --- | --- |
| Blocks index (all categories with counts) | `https://www.shadcnblocks.com/blocks` |
| One block category (a grid of thumbnails) | `https://www.shadcnblocks.com/blocks/<category>` |
| One block, with its preview under the title | `https://www.shadcnblocks.com/block/<id>` (e.g. `pricing9`, `hero231`), opened with `height: 1300` |
| Full pages by kind | `https://www.shadcnblocks.com/pages/<kind>-page` |
| Templates | `https://www.shadcnblocks.com/templates` |
| Themes | `https://www.shadcnblocks.com/themes` |

Block categories (a selection; the index has all of them): hero, feature, pricing, testimonial, cta, faq, footer, navbar, logos, stats, team, about, contact, blog, blog-post, bento, gallery, integration, compare, timeline, changelog, careers, case-studies, services, banner, download, waitlist, login, signup, forgot-password, dashboard, application-shell, sidebar, data-table, chart-card, chart-group, stats-card, kanban, calendar, inbox, checkout, shopping-cart, ecommerce-hero, ecommerce-navbar, user-profile, settings-profile, settings-members, help-center.

A category page is a grid of small thumbnails: many layouts at a glance in one screenshot. Every block's link text describes its layout, so `find: "/block/<category>"` returns a readable list ("Pricing 9 - Three-tier comparison table with billing toggle"). Choose from that list, then open `/block/<id>`. The full-screen previews (`/preview/<id>`, on both sites) are closed to automated visitors: they do not open.

Page kinds (`/pages/<kind>-page`): landing, about, blog, blog-post, case-studies, careers, changelog, pricing, portfolio, projects, services, contact, integrations, faq, product, feature.

## motionsites.ai (motion)

| What | Address |
| --- | --- |
| Animated sites, by category | `https://motionsites.ai/` |
| 3D sites | `https://motionsites.ai/3d-websites` |
| Animated backgrounds | `https://motionsites.ai/backgrounds` |

The home page is a grid of cards that play as video. Filters (Hero, Landing Page, Saas, Portfolio, Ecommerce, Dashboard, Travel, Fashion, Fintech, Pricing, ...) are buttons: `click` one. A card opens when you click its heading's ref; then `watch` to see the motion. Much of it is 3D or video that will not convert to Figma: take the choreography (what enters when, what loops), not the rendering.

## Which source for which request

| Request | Start at |
| --- | --- |
| A landing page for a kind of business | shadcnspace `/blocks/marketing/hero-section` (find the industry), then shadcnblocks `/pages/landing-page` for the page rhythm |
| One section (pricing, FAQ, testimonials, footer, ...) | shadcnblocks `/blocks/<category>`, pick by layout description |
| A dashboard or admin screen | shadcnblocks `/blocks/dashboard` or `/blocks/application-shell`; shadcnspace `/blocks/dashboard-ui/dashboard-shell`, `/admin-dashboard` |
| An app screen (chat, kanban, inbox, calendar) | shadcnspace `/blocks/applications/<name>`; shadcnblocks `/blocks/kanban`, `/blocks/inbox` |
| Sign in, sign up, checkout, settings | shadcnspace `/blocks/marketing/login`, `/blocks/ecommerce/checkout`; shadcnblocks `/blocks/login`, `/blocks/checkout`, `/blocks/settings-profile` |
| A component and its variants | shadcnspace `/components/<name>` |
| A whole multi-page site | `/templates` on either site |
| Motion, an animated hero | motionsites.ai, shadcnspace `/animated-blocks` |
