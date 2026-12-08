# HTML → Figma (`render_html`)

Models write HTML and Tailwind far better than any custom format: it is what they have seen most. `render_html` lets them design in HTML and still produces **editable Figma layers**: auto-layout frames, real text, bound tokens and component instances. Nothing new runs in the plugin, because the companion turns the HTML into ordinary [DSL](dsl.md) nodes and sends a normal `render` call.

```
model ── render_html {html, width} ──► companion
                                         1. Tailwind v4 compiles the classes the HTML uses
                                         2. headless Chrome lays the page out (scripts blocked, network locked down)
                                         3. extract: boxes, computed styles, text runs, line counts
                                         4. convert: boxes → auto-layout DSL
                                         5. validate with RenderInput
                                       ── render {nodes, replaceId?} ──► plugin (unchanged renderer)
model ◄── {rootId, layers, ids, warnings}
```

Code: [`apps/companion/src/html/`](../apps/companion/src/html): `tailwind.ts`, `browser.ts`, `extract.ts` (page-side scripts), `convert.ts` (with `convert-items.ts`, `convert-text.ts`, `convert-visual.ts`, `convert-binder.ts`), `from-dsl.ts`, `css.ts`, `color.ts`, `index.ts`.

## Tool input

| Field | Meaning |
| --- | --- |
| `html` | A fragment or a full document. Tailwind classes, `<style>`, `<style type="text/tailwindcss">` (for `@theme`, `@apply`) |
| `width` | Frame width (default 1440; 390 mobile, 768 tablet). Also the viewport width |
| `height` | Fixed frame height. Without it the frame hugs its content (viewport height 900, or 844 below 600 px wide, for `h-screen`) |
| `name` | Root layer name (else the root's `data-name`, else "Design") |
| `replaceId` | Replace an existing node, like `render` |

Result: `{ rootId, layers, ids?, warnings? }`. `ids` maps each HTML `id` attribute to the Figma id of its layer, so the model can follow up with `update`.

## Conventions the model is taught

- **Icons:** `<iconify-icon icon="lucide:check" class="size-5 text-indigo-600">`. Size comes from its box, color from `color`. These become `icon` nodes.
- **Images:** `<img src="https://…" class="h-64 w-full object-cover rounded-2xl">` becomes an `image` node, or a frame with an image fill when it has a border or shadow. CSS `background-image: url(https://…)` becomes an image fill.
- **Fonts:** any Google Font by name. Defaults are Inter, Source Serif 4 and JetBrains Mono, which are all available in Figma.
- **Layer names:** `data-name="Hero"`. Without it, semantic tags give names (Header, Navigation, Section, Button, Link, List, …).
- **Brand assets:** `<img src="asset:logo" class="h-8 w-auto">` places a logo or brand image the user saved (`save_brand_asset`). SVGs become vector layers sized by the img's classes.
- **Illustrations:** made by the prompt's model. With an OpenAI or Gemini model, `<img data-illustration="…">` is generated with that provider's image model at the box's aspect ratio. Any other model draws them as inline `<svg data-illustration="…" viewBox="…">`, an editable vector layer named "Illustration · …" (the `illustration` skill). The turn's `<context>` has an Illustrations line that says which.
- **Photos:** `<img data-photo="barista pouring latte art in a sunlit cafe, warm tones" class="h-80 w-full object-cover">`. The converter gives the image a marker URL (`https://photo.9design.invalid/<query>`) and reports the query with the laid-out size. `render_html` then searches Unsplash, then Pexels, with the user's key (`photos.ts`):
  - It picks the candidate closest in aspect ratio among the most relevant, without repeating a photo in one design.
  - It requests a 2× crop from the service's CDN, which `fetchImage` downloads.
  - It puts the credit in the layer name, and returns `photoCredits`.
  - For Unsplash, it reports the use to `download_location` (API guidelines; only ever sent to `api.unsplash.com`).
  - While the user's "no stock photos" rule is on (`set_stock_photos`, `photo-rule.ts`), `render_html` refuses the whole design before fetching or drawing anything when it has a `data-photo` or an image from a stock site (Unsplash, Pexels, Picsum, Pixabay, …), and says what to redraw. Drawn and generated illustrations are not affected.
  - Without a key, the image gets a sized Lorem Picsum placeholder and a warning. The first time a project gets one, the user is told too: a chat notice with an "Add a photo key" button that opens Models → Photos (once per project, marked by `photo-tip-shown` in the project folder).
- **Line checks:** Figma wraps text greedily and has no line metrics, so the browser measures line breaks: the result's `lineChecks` lists paragraphs whose last line is one or two words (`straggler`) and headings (≥ 20px) whose last line is under 40% of the line above (`unbalanced-heading`), with the Figma id. `text-wrap: balance/pretty` are not carried to Figma.
- **Devices (`device`):** app screens get the device's size, the status bar and home indicator (iOS) or gesture handle (Android) as fixed layers named "Status bar" / "Home indicator" / "Gesture handle" (`devices.ts`, icons from Ionicons / Material Symbols, dark or light per `systemBars`, light by default in a dark design system), and CSS variables `--safe-top`, `--safe-bottom`, `--screen-height` for `pt-(--safe-top)` and friends. On a screen that scrolls, the status bar takes the solid color behind it at rest (`solidBehind` in `convert.ts`) so content does not run under the clock; over a photo, gradient or text it stays transparent.
- **Graphics (`kind: "graphic"`):** a one-off piece (banner, poster, social post, illustration, card, …) drawn without a design system: no setup before it, its own colors, fonts from the curated list (refused otherwise: fonts named in the HTML, `font-['…']` classes and `font-family` declarations, are checked before the page is laid out, the rest after conversion). In a project with a design system it follows that system like any design. See [design-system.md](design-system.md).
- **Breakpoints (`breakpoints`):** the same HTML is laid out at each width and rendered as one frame per width ("… · Desktop / Tablet / Mobile"), each beside the previous one (below it in a flow, where the first width is the flow page). The result lists `versions`. Tailwind's responsive variants (`md:`, `lg:`) do the rest. The first width is laid out alone (it warms the fonts and images), the others in parallel; drawing stays in order.
- **Prototype links:** `data-link="<flow page id>"` on an element becomes a click → navigate connection to that page when its flow is linked.
- **Components:** `data-component="Button"`, `data-variant="Variant=Outline, Size=Sm"` and `data-prop="Label"` mark main components, variants and text properties (used for the design system's component sheet). Inside them, `data-hidden` hides a layer (`visible: false`), `data-toggle="Leading icon"` makes a boolean property that shows it, and `data-swap="Leading"` on a `<figma-instance>` makes an instance-swap property (its vectors take the text color: `color`). With a design system, kit markup becomes instances (see [design-system.md](design-system.md#base-components)).
- **Shared blocks:** `data-shared="Header"` on a block makes every copy an instance of one component (made the first time, kept on the Design System page, reused on later pages; see design-system.md).
- **Design system:**
  - `data-fill`, `data-color` and `data-stroke` take a `$token`, which binds to the file's variables and styles.
  - A CSS variable named after one of the file's tokens binds to that token whatever its value: before measuring, the page is asked for the variables a token could be written as (`--primary`, `--color-primary`, and a nested `color/brand/primary` also by its last segment), and their colors join the binder by name. So `bg-[var(--brand)]` binds to the file's `brand` variable even after the designer edited it in Figma, and a `@theme { --color-brand: … }` the model wrote itself binds too. A token whose own value is on the page matches on that value first, as before.
  - A theme color binds to the token that fits how it is used, not to the first token with that hex: `bg-white` on a card is `$background`, and a class that names a token (`bg-card`, `text-muted-foreground`) wins over both. A color no token of its use covers stays a literal color — a theme that tints `primary-foreground` has no token for `text-white`, and binding the label to `$background` would make it vanish in dark mode.
  - With 9design's design system, solid colors that match no theme color at all (palette classes, hex) stay literal and are reported as one warning, `Colors outside the design system: …`, so the model switches to semantic classes. Pure black and white (the device chrome), imagery (SVG, images), gradients and theme colors left unbound on purpose are not reported.
  - `data-grid-style` on a screen applies one of the file's layout grid styles (DSL `gridStyle`).
  - `<figma-instance component="<id>" props='{"Variant":"Primary"}'>` places a component instance.

## Layout conversion

| CSS | Figma |
| --- | --- |
| `display: flex` | auto layout; direction from `flex-direction` |
| `justify-content` | `mainAlign` (between/around/evenly → space-between, with outer space kept as padding). A frame that hugs on that axis keeps the measured gaps instead, since it has no free space to share out; items spread by space-between keep their own widths |
| `align-items` / per-child position | `crossAlign`. A child aligned differently from its siblings gets a transparent "Align" wrapper |
| `flex-grow` | `fill` on the main axis |
| `display: grid` with more than one column *and* row | grid auto layout: `columns` plus `column` / `row` / `columnSpan` / `rowSpan` per child, read from which resolved track boundaries each measured box sits between. Tracks that share the largest size are `fill` (CSS `1fr`) when the tracks fill the box, so `grid-cols-3` is three equal columns and `[240px_1fr]` is a fixed sidebar beside a flexible column |
| `flex-wrap`, a single row or column of grid items, inline-block flow | rows: a vertical frame of horizontal "Row" frames. Equal columns that fill the row become `fill` |
| block flow | inferred from geometry: stacked → vertical, side by side → horizontal |
| `gap`, margins, `space-y-*` | measured from the laid-out boxes. The smallest gap becomes `gap`. Larger gaps are absorbed into a plain neighbour's padding, or become a "Spacer" |
| padding, border | `padding` = CSS padding; borders become inside strokes with `strokeInLayout` (border-box), transparent borders too |
| `position: absolute` | `position: "absolute"` with x/y relative to the parent. A negative `z-index` puts it behind the flow |
| `position: fixed` | Lifted to the root (wherever it sits in the HTML), absolute at its viewport position, `fixed: true` |
| `overflow: auto / scroll` | `clip` plus `scroll` on the axes whose content actually overflows (`overflow-y-auto` computes `overflow-x` to `auto` too). A fixed-height root (`height`, `device`) with more content scrolls vertically. Scrollbars are hidden while laying out |
| width/height `auto` | `hug`. The extractor toggles the inline size to `auto` and checks whether the box changes. A box spanning its parent is `fill` |
| width-capped box (`max-w-*`) with stretching children | fixed width, so its children can `fill` |
| wrapper with no styling, padding or size of its own | removed |
| element holding only inline text | a single text node |

## Styles

| CSS | DSL |
| --- | --- |
| `background-color`, `background-image` (linear/radial gradients, `url()`) | `fill` list, bottom to top |
| `background-clip: text` | gradient text color, on the run it applies to |
| `border-*` | `stroke` with per-side widths, `dashed`/`dotted` → `dash` |
| `border-*-radius` | `radius` (per corner, clamped to half the short side; `rounded-full` works) |
| `box-shadow` (Tailwind shadows) | `shadow` list, `inset` → inner shadow; with a design system, an exact `shadow-*` match also gets the `shadow/<step>` effect style |
| `ring-*` (a spread-only shadow) on a box without a border | an outside stroke |
| `filter: blur()`, `backdrop-filter: blur()` | `blur`, `backdropBlur` |
| `opacity`, `overflow: hidden` | `opacity`, `clip` |
| font family/size/weight/style, `line-height`, `letter-spacing`, `text-align`, `text-transform`, `text-decoration` | text properties |
| inline `<strong>`, `<em>`, `<a>`, `<span>` styling | `spans` |
| `line-clamp-*`, `truncate` | `maxLines` |
| `<input>`, `<textarea>`, `<select>`, checkboxes | frames with the value or placeholder text |

Colors are converted from whatever space Chrome reports. Tailwind v4 uses `oklch`, and `color-mix()` resolves to `oklab`. Out-of-gamut colors are clipped to sRGB.

`::before` and `::after` become real elements before anything is measured (`PSEUDO_SCRIPT` in `extract.ts`): the generated content turns into the element's text (quoted strings) or an `<img>` (`url()`), the pseudo's computed styles are copied onto it as an inline style, and a stylesheet drops the original so nothing is drawn twice. A decorative pseudo (`content: ""` with a background or border) becomes a layer named "Decoration"; a text one flows with the text around it and ends up in the same string. Content a copy cannot carry — `counter()`, `attr()` Chrome leaves unresolved — is left alone and warned about.

A plain rotation (`rotate-*`, or a `transform` that only rotates) is kept on absolutely positioned layers: the whole subtree is measured with the rotation switched off, so the rect is the box the layout gave it and the children sit in unrotated space, and the angle travels as the DSL's `rotation`. A rotation in an auto-layout flow is dropped with a warning, because Figma would re-lay the layer out by its bounding box.

Not converted (reported as warnings): transforms that also scale, translate or work in 3D, `counter()`/`attr()` pseudo-element content, conic and repeating gradients, video/canvas/iframe content, non-https images. Pages that would produce more than 1500 layers are rejected with a hint to split them.

## Text measurement

Text is laid out with the real fonts before measuring. The companion loads each family used from Google Fonts (variable weights with italics, then weights only, then the plain family), with a 5 s limit. The companion fetches the CSS and font files itself (same hosts, no redirects) and keeps them in memory, so later layouts don't download them again. Single-line text becomes `hug` and wrapped text gets the width it wrapped at. Range rects are glyph boxes, so text positions are corrected to line boxes using `line-height`. Figma's text metrics differ slightly from Chrome's, so a line can occasionally wrap differently; the model's screenshot review catches that.

## Security

The HTML is model output, so it is treated as hostile:

- **No scripts:** the document is served with `Content-Security-Policy: script-src 'none'; default-src 'none'; …`. Inline handlers and `<script>` never run. The page-side extraction scripts run through the DevTools protocol, which CSP does not apply to.
- **No network:** request interception answers only the document itself. Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) is allowed for stylesheets and fonts. Images are fetched by the companion through `fetchImage` (https, public addresses, re-checked on redirects, PNG/JPEG/GIF, ≤ 8 MB). Everything else is aborted, including navigations, iframes and requests to `localhost` or the LAN. A test checks that a local server receives no requests.
- **Separate profile:** the browser runs with a temporary profile (never the user's), and the page origin is `https://render.9design.invalid/`.
- **Validation:** the converter's output goes through `RenderInput` like any model-written DSL, and the plugin validates it again.

## Browser

`render_html` uses, in order:

1. `NINEDESIGN_CHROME_BIN`
2. Chrome Headless Shell in `~/.9design/browsers` (downloaded by 9design, see below)
3. the user's Google Chrome, Chromium, Microsoft Edge or Brave

**No browser at all** (typically a Mac with Safari only): the companion downloads Chrome Headless Shell from Google's Chrome for Testing (about 100 MB, `ensureBrowser` in `html/browser.ts`). It starts as soon as the companion starts, with a progress bar in the terminal; the plugin gets a notice, then "The renderer is ready." A render that comes first waits for the same download. It is a Chrome without a window, kept in `~/.9design/browsers` only: nothing is installed system-wide, it is never the default browser, and it runs only while rendering. A failed download is reported (terminal and plugin) and not tried again for 10 minutes; `render_html` then returns an error that tells the model to use `render` instead. `NINEDESIGN_AUTO_BROWSER=off` (or a `NINEDESIGN_CHROME_BIN`) turns the download off; `9design browser install` runs it by hand.

One browser process is shared, started on first use, and closed after 3 idle minutes.

## Editing a selection (canvas → HTML → canvas)

`html/from-dsl.ts` is the inverse of the converter. It turns the selected layers (get_selection's DSL, Figma ids) into HTML + Tailwind:

- auto layout becomes `flex`/`flex-col`, and fill/hug/fixed sizing becomes `flex-1`, `self-stretch`, `w-fit` or `w-[Npx]`;
- gap and padding become Tailwind steps;
- theme tokens become semantic classes (`bg-card`, `text-muted-foreground`). Other tokens become `data-fill`/`data-color`;
- Tailwind-named text styles become their classes (`text-xl font-semibold`), and effect styles become `shadow-*`;
- strokes become borders (in layout), inset rings (outside layout) or rings (outside);
- spans become `<span>`s;
- images keep their URL (the plugin stores it when it draws them);
- kit component instances become kit markup again (`ds-btn ds-btn-outline ds-btn-sm`), and other instances become `<figma-instance>`;
- vectors and other unsupported layers become boxes marked `data-unsupported`.

Every element carries `data-figma-id`.

How it is used:

- **Prompts with a selection** carry it automatically. Before the turn, the companion runs `get_selection` and puts the HTML in a `<selected_layers>` block of the `<context>` (capped at 24k characters). The model sees the layers without a tool round trip. When the selection is the same as on the previous prompt of the thread (`Thread.selectionHash`), only a short note says so; a compacted or new thread gets it in full. This works for API models and for CLIs.
- **`get_selection`** results gain `html` next to `nodes`, for the agent, CLIs and MCP clients alike.
- **`render_html` with `replaceId`** lays the HTML out at the replaced layer's width (via the internal `node_info` tool) and keeps its name, unless given others. In the plugin, the replacement takes the old layer's place, `fill` sizing and absolute position in its auto-layout parent.

Round trip: HTML → canvas → HTML → canvas gives the same layers, checked by `test/selection.test.ts`. So a model that changes one thing leaves the rest intact. Two conversion details make this hold. A `<body>` holding a single full-width element yields that element as the root, not a wrapper. Paddings that were equal stay equal when snapped.

## Debugging

```bash
9design browser                      # which browser is used
9design convert page.html 1440       # print the DSL render_html would draw
```

`NINEDESIGN_HTML_FONTS=off` skips web fonts (tests, offline).
