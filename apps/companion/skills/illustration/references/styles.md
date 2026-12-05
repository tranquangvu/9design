# Vector illustration styles

Pick one per product and keep it. Each style lists how to draw it, when it fits and what goes wrong.

## Flat vector scene

A small world in a few layers: ground, a backdrop, the subject, one foreground element.
- Win with a few big shapes and empty space, not with detail: two or three ground or backdrop layers, one subject, a generous sky or field, one small story told with one or two warm accents.
- Seven colors at most; shade faces are darker tones of the same hue, always on the far side from the one light.
- With no outlines, choose each object's color against what is behind it (an orange tent on pale sand, not in front of orange hills).
- Lift a layer with a thin offset of a darker tone below it for a soft seam, instead of a blur.
- Fits: landing heroes, onboarding, feature sections. Checks: busy horizon, subject lost in same-value backdrop, too many small props.

## Flat spot illustration

One small vignette (a person and one or two objects) on the page's own background: no ground, no frame.
- Flat opaque shapes, a restrained palette (two blues or greens, a mustard or ochre, greys, a near-black for hair) and exactly one red or brand-accent thing per vignette.
- Let thin background-colored gaps separate shapes of one color and cut folds into dark cloth; keep dark lines only for profiles, fingers and furniture legs.
- Fits: empty states, feature lists, settings and success screens. Checks: accidental reads, a vignette that needs a caption to be understood.

## Line art

A drawing in one continuous-looking line with one accent color.
- One stroke width, round caps, `fill="none"`; the line follows contours and may break where one form passes in front of another.
- Exactly one accent: a single flat shape (a sun, a heart, a ticket) behind part of the line, slightly offset so the line and fill do not register.
- Lots of empty space; motion or air drawn with a lighter, thinner stroke so it does not read as another object.
- Uses `stroke="currentColor"` well, so it can bind to a token (`class="text-foreground"`).
- Fits: editorial, minimal and premium products, empty states. Checks: line wobble that looks like a mistake, the accent covering a face.

## Isometric

Objects on a 30° grid (x axis at −30°/+30°), lit by one sun.
- Every solid has exactly three face tones from one hue: top lightest, left middle, right darkest (or the reverse, the same everywhere).
- Build with `polygon`s on the grid; round corners only with small radii.
- Floating cards and labels sit above the scene with a flat shadow on the ground under them.
- Leave margin on the two front edges so the platform reads as an object, not a crop.
- Fits: SaaS, data, infrastructure, process diagrams. Checks: faces lit from two directions, lines off the grid, cards too dense to read.

## Soft shapes (playful)

Blobs, pills and circles, chunky and friendly; often a mascot or an object with a face.
- Big rounded forms, thick even outlines in a dark tone of the palette (or no outlines at all), dots for eyes.
- Two or three bright colors plus one dark; highlights as a small white crescent or dot on the light side.
- Squash and stretch for mood: a happy object leans and lifts, a sad one sags.
- Fits: kids, education, games, dating and social apps. Checks: too many colors, faces on everything, a blob that reads as a stain.

## Geometric

Circles, half circles, squares and triangles arranged like a print, in three or four solid colors.
- Compose on a grid; overlap shapes with one shared edge or a clear offset, never an almost-touch.
- Print order: light shapes first, dark last; a thin background-colored gap where two shapes of one color would meet.
- Fits: fintech, events, editorial, brand sections. Checks: shapes that suggest a face by accident, uneven spacing that looks unplanned.

## Product UI scene

The product itself, drawn simply: one window or phone card with a few floating elements around it.
- One screen, one idea: a main card (solid white or the surface token), one side card or chip, one status badge. Few elements, each large.
- Field flat (one color), cards solid; color lives in the accents (chips, badges, a progress bar). Green only for success.
- "Text" is rounded bars in a muted tone; numbers or charts are simple shapes.
- An object or icon may peek from behind a card: put it in an earlier layer so the card hides the rest.
- Fits: SaaS feature sections, onboarding for tools. Checks: tiny fake text, more than one idea, real UI copy duplicated in the art.

## Sticker

Die-cut stickers: each object with a thick white (or surface-colored) border and a flat offset shadow.
- Draw the object, then the same outline expanded by 6–10 units behind it in white, then a low-opacity dark copy offset down-right behind that.
- Slight rotation per sticker (±6°) through `transform="rotate(…)"` on its group; stickers may overlap like a collage.
- Fits: playful brands, rewards, badges, social and dating apps. Checks: borders of uneven width, too many stickers, rotation so strong text-like parts read as tilted.

## Dating and social products

People and pairs carry these: two figures sharing something (a coffee, an umbrella, a walk, a phone), a heart or a spark as the single accent, warm skin tones in variety, soft shapes or flat spot style. Keep bodies simple and the gesture clear (leaning in, waving, hands almost touching). Avoid stereotypes, avoid detailed faces, show variety across illustrations.
