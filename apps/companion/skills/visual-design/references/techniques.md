# Techniques that convert to Figma

Markup for the moves named in the skill. Every snippet here was run through render_html's converter and comes out as clean, editable layers. Colors are examples: with a design system, swap them for its tokens (`bg-primary/30`, `bg-card`, `ring-border`, `from-background`).

Rules that keep the conversion clean:
- Anything layered goes in a `relative isolate` parent and is positioned with `absolute` and `inset-*` / `top-*` / `left-*`. Things behind the content get `-z-10`.
- Center an absolute element with `inset-x-0 mx-auto` and a width, never with `left-1/2 -translate-x-1/2` (transforms are dropped).
- Push content to the bottom of a card with `mt-auto` on the last element.
- Overlap by negative margin only between two siblings in a wrapper of their own.

## Light and atmosphere

Glow behind a product (one per screen, in the accent):
```html
<section class="relative isolate overflow-hidden px-20 pt-28 flex flex-col items-center gap-10">
  <div class="absolute inset-x-0 top-40 -z-10 mx-auto size-[720px] rounded-full bg-indigo-500/30 blur-3xl" data-name="Glow"></div>
  <h1 class="max-w-4xl text-center text-7xl font-semibold tracking-tight">…</h1>
  <!-- product window here -->
</section>
```

Color atmosphere (two or three fields, off-center, different sizes):
```html
<div class="absolute -left-40 -top-40 -z-10 size-[640px] rounded-full bg-fuchsia-500/40 blur-3xl"></div>
<div class="absolute right-0 top-64 -z-10 size-[520px] rounded-full bg-sky-400/30 blur-3xl"></div>
```

Top light on a dark card, and a gradient hairline border:
```html
<div class="rounded-3xl bg-linear-to-b from-white/10 to-white/0 p-8 ring-1 ring-white/10">…</div>

<div class="rounded-3xl bg-linear-to-b from-white/30 to-white/5 p-px" data-name="Card">
  <div class="rounded-[23px] bg-neutral-950 p-8">…</div>
</div>
```

Radial gradients are always centered on their box (`bg-radial from-indigo-500/40 to-transparent`). For light from a corner, use a blurred circle placed there instead.

## Photographs

Full-bleed photo with a scrim and a glass panel:
```html
<section class="relative isolate flex h-[720px] flex-col justify-end overflow-hidden p-20">
  <img data-photo="…" alt="…" class="absolute inset-0 -z-10 size-full object-cover">
  <div class="absolute inset-0 -z-10 bg-linear-to-t from-black/80 via-black/20 to-transparent" data-name="Scrim"></div>
  <h1 class="max-w-3xl text-7xl font-semibold text-white">…</h1>
  <div class="absolute bottom-20 right-20 w-80 rounded-2xl bg-white/15 p-6 text-white ring-1 ring-white/30 backdrop-blur-xl" data-name="Glass">…</div>
</section>
```

Photo as texture (subject does not matter): the same structure with a flat scrim, `bg-emerald-950/70`, instead of the gradient.

Arch and other frames: `rounded-t-full` on a tall image (arch), `rounded-full` on a square (circle), `rounded-[40px]` for a soft frame. A strip of crops: `flex gap-4` of images with different `flex-1` / fixed widths and one height.

Fade a screenshot into the page (a gradient overlay; masks do not convert):
```html
<div class="absolute inset-x-0 bottom-0 h-32 bg-linear-to-t from-neutral-950 to-transparent" data-name="Fade"></div>
```

## Product frames

Browser window:
```html
<div class="w-full max-w-5xl overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/10" data-name="Browser">
  <div class="flex h-11 items-center gap-2 border-b border-black/10 px-4" data-name="Title bar">
    <span class="size-3 rounded-full bg-black/15"></span><span class="size-3 rounded-full bg-black/15"></span><span class="size-3 rounded-full bg-black/15"></span>
    <span class="ml-4 flex h-6 max-w-sm flex-1 items-center rounded-md bg-black/5 px-3 text-xs text-black/50">app.example.com</span>
  </div>
  <div class="flex h-[520px]"><!-- the real UI: sidebar, table, chart… --></div>
</div>
```
Crop it for scale: give the window `rounded-t-2xl` only and let the section end at its bottom edge (section `pb-0 overflow-hidden`), or let it run past the right edge of a split hero (`w-[900px]` in a 560px column inside `overflow-hidden`).

Phone:
```html
<div class="flex h-[600px] w-[292px] flex-col overflow-hidden rounded-[44px] border-[10px] border-neutral-900 bg-white shadow-2xl" data-name="Phone">
  <!-- the app screen -->
</div>
```

Floating fragments: small real pieces of UI (a toast, a comment, a metric card) placed `absolute` over a corner of the main frame, each with `shadow-xl` and a ring.

## Overlap and crossing

A product that crosses from one section's color into the next (no negative margins: a half-height band behind it):
```html
<section class="relative isolate px-20">
  <div class="absolute inset-x-0 top-0 -z-10 h-1/2 bg-indigo-600" data-name="Band"></div>
  <div class="mx-auto h-96 max-w-5xl rounded-3xl bg-white shadow-2xl ring-1 ring-black/5">…</div>
</section>
```

Card pulled over an image (two siblings in their own wrapper):
```html
<div class="flex flex-col">
  <img data-photo="…" alt="…" class="h-96 w-full rounded-3xl object-cover">
  <div class="-mt-24 mx-16 rounded-2xl bg-white p-8 shadow-2xl ring-1 ring-black/5">…</div>
</div>
```

Stacked cards (offset, not rotated):
```html
<div class="relative h-[360px] w-[520px]">
  <div class="absolute left-0 top-10 h-64 w-80 rounded-2xl bg-white shadow-xl ring-1 ring-black/5"></div>
  <div class="absolute left-40 top-0 h-64 w-80 rounded-2xl bg-white shadow-2xl ring-1 ring-black/5"></div>
</div>
```

Sticker badge over a corner:
```html
<div class="relative">
  <div class="absolute -right-6 -top-6 flex size-24 items-center justify-center rounded-full bg-lime-300 text-center text-xs font-bold uppercase leading-tight text-black">Free<br>delivery</div>
  <!-- the thing it sits on -->
</div>
```

Avatar stack: `<div class="flex -space-x-3">` of `size-10 rounded-full ring-2 ring-white` images.

## Grids

Bento: nest flex rows and columns (grid `row-span-*` does not convert). Unequal cells, one of them clearly the largest:
```html
<div class="flex gap-4">
  <div class="flex h-[416px] flex-1 flex-col rounded-3xl bg-neutral-900 p-8 text-white">
    <span class="text-sm text-white/60">Uptime, last 90 days</span>
    <span class="mt-auto text-8xl font-semibold tracking-tight">99.98%</span>
  </div>
  <div class="flex flex-1 flex-col gap-4">
    <div class="h-[200px] rounded-3xl bg-white p-8 ring-1 ring-black/5">…</div>
    <div class="flex gap-4">
      <div class="h-[200px] flex-1 rounded-3xl bg-amber-300 p-8">…</div>
      <div class="h-[200px] flex-1 rounded-3xl bg-white p-8 ring-1 ring-black/5">…</div>
    </div>
  </div>
</div>
```
Give bento cells explicit heights that add up (416 = 200 + 16 + 200) so both sides end level.

Uneven columns in rows: `grid grid-cols-12 gap-4` with `col-span-7` + `col-span-5`, then `col-span-4` + `col-span-8`. Every row is its own set of spans; cells in a row share a height.

Hairline cell grid (Swiss, technical): a `grid grid-cols-4` whose cells have `border-r border-b border-black/10 p-8` inside a container with `border-l border-t`.

## Type as graphic

Ghost numeral or word behind a section:
```html
<section class="relative isolate overflow-hidden px-20 py-24">
  <span class="absolute -top-10 right-10 -z-10 text-[320px] font-black leading-none text-black/5" data-name="Ghost">01</span>
  …
</section>
```

Headline cropped by the frame: a `text-[220px] leading-none font-black whitespace-nowrap` line inside an `overflow-hidden` section, wider than the page.

Word band between sections:
```html
<div class="flex gap-8 overflow-hidden whitespace-nowrap border-y border-black/10 py-6 text-5xl font-black uppercase">
  <span>Fresh daily</span><span class="text-rose-500">✳</span><span>Open late</span><span class="text-rose-500">✳</span><span>Fresh daily</span><span class="text-rose-500">✳</span><span>Open late</span>
</div>
```

Emphasis inside a headline: change the font, style or color of a word with `<em>` or `<span>` (a background behind one word does not convert).

## Lines and shapes

Guide lines behind a section (each line placed on its own):
```html
<section class="relative isolate px-20 py-24">
  <span class="absolute inset-y-0 left-20 -z-10 w-px bg-black/10"></span>
  <span class="absolute inset-y-0 left-1/3 -z-10 w-px bg-black/10"></span>
  <span class="absolute inset-y-0 left-2/3 -z-10 w-px bg-black/10"></span>
  <span class="absolute inset-y-0 right-20 -z-10 w-px bg-black/10"></span>
  …
</section>
```

Curves, arcs, sparklines, leader lines: inline SVG, colored by `currentColor`:
```html
<svg class="absolute inset-x-0 bottom-0 h-24 w-full text-amber-400" viewBox="0 0 1440 96" fill="none" preserveAspectRatio="none">
  <path d="M0 80 C 360 0, 1080 160, 1440 40" stroke="currentColor" stroke-width="2"/>
</svg>
```
Keep SVGs simple (paths, circles, lines, rects); no `<pattern>`, `<mask>`, `<filter>` or `<foreignObject>`.

Hard-edged shadow and thick border (brutalist): `border-2 border-black shadow-[6px_6px_0_#000]`.

Price or menu line with a dotted leader:
```html
<div class="flex items-baseline gap-3">
  <span class="font-medium">Phở bò tái</span><span class="flex-1 border-b border-dotted border-black/30"></span><span>65.000₫</span>
</div>
```

Stripes: a `flex flex-col` of `h-3` bars in two or three palette colors. Seal: a `size-32 rounded-full border-2` circle holding a smaller `rounded-full border` circle with two short lines of text.

## Surface flips

Inverted band on a light page: `<section class="bg-neutral-950 text-white">` (design system: `bg-foreground text-background`). Color block: `bg-primary text-primary-foreground`. Rounded inset band: the same inside `mx-6 rounded-[40px]`, so the page color shows around it.
