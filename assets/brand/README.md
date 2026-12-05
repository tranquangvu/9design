# 9design brand assets

The mark is one bowl and one stem: the stem rises above the bowl like a d and falls below it like a 9, so the one glyph reads as both. White on a blue gradient (`#3D8BFF` → `#1F4FE0`).

| File | Size | Use |
| --- | --- | --- |
| `logo.svg` | 128 (vector) | The app icon with rounded corners: README, docs, the plugin UI (`apps/plugin/src/ui/logo.tsx` draws the same SVG) |
| `logo-square.svg` | 128 (vector) | Full-bleed square, for places that round the corners themselves |
| `logo-small.svg`, `favicon.svg` | 32 (vector) | The same mark with heavier strokes, for 16–32px. `favicon.svg` is inlined into `dist/ui.html` by `apps/plugin/build.mjs` |
| `favicon.ico` | 16, 32, 48 | Classic favicon (PNG-compressed entries) |
| `favicon-16.png`, `favicon-32.png`, `favicon-48.png` | | PNG favicons |
| `apple-touch-icon.png` | 180 | iOS home screen (full bleed; iOS rounds it) |
| `icon-192.png`, `icon-512.png`, `site.webmanifest` | 192, 512 | Web app manifest icons |
| `wordmark-light.png`, `wordmark-dark.png` | 436×120 | Mark + "9design" in Inter, for light and dark backgrounds (README header) |
| `figma-icon-128.png` | 128 | Figma Community plugin icon (full bleed; Figma rounds it) |
| `figma-cover.png` | 1920×1080 | Figma Community cover image |

Figma does not let a development plugin set its icon: the Tools list and the plugin window show a placeholder until the plugin is published. The icon and the cover are uploaded in Figma's publish dialog (Plugins → Manage plugins → Publish).

The PNGs are rendered from the SVGs with headless Chrome (wordmarks and cover with Inter from `@fontsource-variable/inter`).

`figma-cover.png` carries the tagline, so it is rebuilt with `node scripts/gen-cover.mjs`, which reads the tagline from `docs/publishing.md`: change it there and re-run, so the cover and the Community listing cannot drift apart.
