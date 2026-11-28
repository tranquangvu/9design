# Hero compositions

Skeletons, not templates: keep the structure, change the proportions, type and content for the direction you chose. Colors are placeholders; with a design system use its tokens and kit buttons (`ds-btn ds-btn-lg`). Classes are mobile-first (`lg:` = desktop).

Shared pieces:
```html
<!-- actions -->
<div class="flex flex-col gap-3 sm:flex-row">
  <a class="flex h-12 items-center justify-center rounded-full bg-neutral-950 px-6 text-base font-medium text-white">Book a table</a>
  <a class="flex h-12 items-center justify-center rounded-full px-6 text-base font-medium ring-1 ring-black/15">See the menu</a>
</div>
```

## 1. Split

Text in 5-6 of 12 columns, the visual takes the rest and runs past the right edge (or the bottom). Works for almost anything that has a strong visual.
```html
<section class="overflow-hidden">
  <div class="mx-auto flex max-w-7xl flex-col gap-12 px-5 py-16 lg:flex-row lg:items-center lg:gap-16 lg:px-12 lg:py-28">
    <div class="flex flex-col gap-6 lg:w-[520px] lg:shrink-0">
      <h1 class="text-5xl font-semibold leading-none tracking-tight lg:text-7xl">…</h1>
      <p class="max-w-md text-lg text-neutral-600">…</p>
      <!-- actions -->
    </div>
    <div class="lg:w-[900px] lg:shrink-0"><!-- browser window, 900px wide: cropped by the section --></div>
  </div>
</section>
```
Variations: visual on the left; text column vertically at the bottom instead of centered; a tall portrait photo with an arch top instead of a window.

## 2. Product stage

A short centered headline, then the product as wide as the container, ending at the section's bottom edge so it looks like it continues.
```html
<section class="relative isolate overflow-hidden px-5 pt-20 lg:px-12 lg:pt-28">
  <div class="absolute inset-x-0 top-48 -z-10 mx-auto size-[720px] rounded-full bg-indigo-500/25 blur-3xl"></div>
  <div class="mx-auto flex max-w-3xl flex-col items-center gap-6 text-center">
    <h1 class="text-5xl font-semibold tracking-tight lg:text-7xl">…</h1>
    <p class="max-w-xl text-lg text-neutral-600">…</p>
    <!-- actions -->
  </div>
  <div class="mx-auto mt-16 max-w-6xl overflow-hidden rounded-t-2xl bg-white shadow-2xl ring-1 ring-black/10"><!-- title bar + UI, 560px tall --></div>
</section>
```
Variations: the window on an inset color band; small floating UI fragments over its corners; dark version with a hairline border.

## 3. Full-bleed photograph

The photo is the hero. Text sits low, at a corner, over a gradient scrim. The navbar floats on top in white.
```html
<section class="relative isolate flex min-h-[640px] flex-col justify-end overflow-hidden px-5 pb-12 pt-32 lg:h-[860px] lg:px-12 lg:pb-20">
  <img data-photo="…" alt="…" class="absolute inset-0 -z-10 size-full object-cover">
  <div class="absolute inset-0 -z-10 bg-linear-to-t from-black/80 via-black/25 to-black/10"></div>
  <div class="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
    <h1 class="max-w-3xl text-5xl font-medium leading-none text-white lg:text-8xl">…</h1>
    <div class="flex max-w-sm flex-col gap-5 text-white/85"><p class="text-lg">…</p><!-- actions, light --></div>
  </div>
</section>
```
Variations: a glass info card (today's hours, next class) at the opposite corner; the photo inside an inset rounded frame (see 6).

## 4. Type poster

The headline fills the width. Very little else: a line of small text, the action, perhaps one small image tucked into the composition.
```html
<section class="px-5 pb-16 pt-24 lg:px-12 lg:pb-24 lg:pt-36">
  <div class="mx-auto flex max-w-7xl flex-col gap-10">
    <h1 class="text-6xl font-black uppercase leading-[0.9] tracking-tighter lg:text-[176px]">We build<br>brands that<br>get noticed</h1>
    <div class="flex flex-col gap-6 border-t border-black/15 pt-6 lg:flex-row lg:items-start lg:justify-between">
      <p class="max-w-md text-lg">…</p>
      <!-- actions -->
    </div>
  </div>
</section>
```
Variations: one word in a serif italic or the accent color; lines aligned left / right / left; a small photo placed in the gap of a short line.

## 5. Bento hero

A grid in which the headline is the largest cell and the others show product fragments, a photo, a number, a quote. Build with nested flex (no row spans).
```html
<section class="px-5 py-10 lg:px-12 lg:py-16">
  <div class="mx-auto flex max-w-7xl flex-col gap-4 lg:flex-row">
    <div class="flex flex-col gap-8 rounded-3xl bg-neutral-950 p-8 text-white lg:h-[640px] lg:flex-1 lg:p-12">
      <h1 class="text-5xl font-semibold tracking-tight lg:text-7xl">…</h1>
      <div class="mt-auto flex flex-col gap-6"><p class="max-w-md text-lg text-white/70">…</p><!-- actions --></div>
    </div>
    <div class="flex flex-col gap-4 lg:w-[520px]">
      <div class="h-64 overflow-hidden rounded-3xl bg-white ring-1 ring-black/5 lg:h-[312px]"><!-- UI fragment or photo --></div>
      <div class="flex gap-4">
        <div class="flex h-[312px] flex-1 flex-col rounded-3xl bg-amber-300 p-6"><span class="text-sm">…</span><span class="mt-auto text-6xl font-semibold">4.9</span></div>
        <div class="h-[312px] flex-1 overflow-hidden rounded-3xl"><img data-photo="…" alt="…" class="size-full object-cover"></div>
      </div>
    </div>
  </div>
</section>
```

## 6. Framed stage

The hero lives in a large rounded container with a bold surface (color, dark, photo); the page background shows as a margin around it.
```html
<section class="p-3 lg:p-6">
  <div class="relative isolate flex min-h-[640px] flex-col justify-between overflow-hidden rounded-[32px] bg-emerald-900 p-8 text-white lg:h-[820px] lg:rounded-[48px] lg:p-14">
    <nav class="flex items-center justify-between"><!-- logo, links, action --></nav>
    <div class="flex flex-col gap-6">
      <h1 class="max-w-4xl text-5xl font-medium leading-none lg:text-8xl">…</h1>
      <p class="max-w-lg text-lg text-white/75">…</p>
      <!-- actions -->
    </div>
  </div>
</section>
```
Variations: a photo with a scrim as the container's background; a product window rising from the bottom right, cropped by the container.

## 7. Editorial masthead

Like a magazine opener: a thin top line with small labels, a very large serif headline across the width, the standfirst in a narrow column pushed right, then a wide image.
```html
<section class="px-5 pt-10 lg:px-12 lg:pt-14">
  <div class="mx-auto flex max-w-7xl flex-col gap-10">
    <div class="flex justify-between border-b border-black/20 pb-3 text-xs uppercase tracking-widest"><span>Est. 1982</span><span>Hàng Bạc, Hà Nội</span><span>Open 7-22</span></div>
    <h1 class="font-['Instrument_Serif'] text-6xl leading-[0.95] lg:text-[144px]">…</h1>
    <div class="flex flex-col gap-6 lg:flex-row lg:justify-end"><p class="max-w-md text-lg">…</p></div>
    <img data-photo="…" alt="…" class="h-72 w-full object-cover lg:h-[560px]">
  </div>
</section>
```

## 8. Offset collage

A short text block beside two or three images or cards of different sizes that overlap, placed with absolute offsets inside a fixed-size stage.
```html
<div class="relative h-[420px] w-full lg:h-[620px] lg:w-[640px]">
  <img data-photo="…" alt="…" class="absolute right-0 top-0 h-[70%] w-[62%] rounded-3xl object-cover">
  <img data-photo="…" alt="…" class="absolute bottom-0 left-0 h-[55%] w-[48%] rounded-3xl object-cover ring-8 ring-white">
  <div class="absolute bottom-10 right-6 w-56 rounded-2xl bg-white p-5 shadow-xl ring-1 ring-black/5"><!-- a fact: rating, next slot, price --></div>
</div>
```

## 9. Object on color

One product photo or phone, centered or slightly off-center, on a flat saturated field. Type above it, large; details at the sides in small text.
```html
<section class="bg-[#FF4D2E] px-5 pt-20 text-neutral-950 lg:px-12 lg:pt-28">
  <div class="mx-auto flex max-w-7xl flex-col items-center gap-10">
    <h1 class="text-center text-6xl font-black uppercase leading-[0.9] tracking-tighter lg:text-[160px]">…</h1>
    <div class="flex h-[520px] w-[292px] flex-col overflow-hidden rounded-t-[44px] border-x-[10px] border-t-[10px] border-neutral-950 bg-white"><!-- app screen; cropped by the section's bottom --></div>
  </div>
</section>
```

## 10. Search / action first

For booking, marketplaces, directories, waitlists: the control is the hero.
```html
<div class="flex w-full max-w-3xl flex-col gap-2 rounded-3xl bg-white p-3 shadow-xl ring-1 ring-black/5 lg:flex-row lg:items-center lg:rounded-full lg:pl-8">
  <div class="flex flex-1 flex-col px-3 py-2 lg:px-0"><span class="text-xs text-neutral-500">Where</span><span class="font-medium">Đà Lạt</span></div>
  <div class="flex flex-1 flex-col px-3 py-2 lg:border-l lg:border-black/10 lg:pl-6"><span class="text-xs text-neutral-500">Dates</span><span class="font-medium">12-15 March</span></div>
  <a class="flex h-14 items-center justify-center rounded-full bg-neutral-950 px-8 font-medium text-white">Search stays</a>
</div>
```
Put it under a short headline on a photo, a color field or an atmosphere. A waitlist: one email field and a button, with the number of people already on the list as plain text.

## 11. Stat or price lead

One number is the headline: a price, a date, a result. Set it at 160-280px; the sentence beside or under it explains it.
```html
<div class="flex flex-col gap-6 lg:flex-row lg:items-end lg:gap-12">
  <span class="text-[120px] font-semibold leading-none tracking-tighter lg:text-[260px]">9 days</span>
  <p class="max-w-sm pb-6 text-xl">The average time a Ledgerly invoice takes to get paid. The industry takes 34.</p>
</div>
```

## 12. Split screen 50/50

Two halves with contrasting surfaces, each full height: text on one, a photo or a color with an object on the other. No container; the split is the page.
```html
<section class="flex flex-col lg:h-[820px] lg:flex-row">
  <div class="flex flex-1 flex-col justify-between gap-12 bg-[#F6EFE4] p-8 lg:p-16"><nav><!-- logo, links --></nav><div class="flex flex-col gap-6"><h1 class="text-5xl leading-none lg:text-7xl">…</h1><p class="max-w-md text-lg">…</p><!-- actions --></div></div>
  <div class="h-96 flex-1 lg:h-auto"><img data-photo="…" alt="…" class="size-full object-cover"></div>
</section>
```
