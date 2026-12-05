---
name: illustration
description: Draw illustrations yourself as inline SVG in render_html (<svg data-illustration>), when the prompt's model has no image model - spot art for empty states and onboarding, feature and hero scenes, mascots, isometric product scenes. Composition, a palette from the design system, vector styles (flat, spot, line art, isometric, soft shapes, geometric, product UI scene, sticker) with their failure checks, what Figma's SVG import keeps, and the draw → look → fix loop.
---
# Illustrations drawn as SVG

When the `<context>` says to draw illustrations, write them as inline SVG inside the render_html markup. Each one becomes an editable vector layer in Figma, named after its `data-illustration`:

```html
<svg data-illustration="couple meeting over coffee" viewBox="0 0 320 240" class="h-60 w-80" aria-hidden="true">
  …shapes…
</svg>
```

Size it with classes like any image (`size-48`, `h-60 w-80`, `w-full h-auto`) and give the viewBox the same aspect ratio as the box, so nothing is stretched. Draw at a comfortable scale (240–480 units on the long side) and use whole numbers.

## Method (every illustration)

1. **Plan before the first path.** Decide, in one or two sentences:
   - **What it says.** It illustrates this screen's content (the match, the empty inbox, the saved plan), not a generic landscape.
   - **Layers.** Back → middle → subject → foreground. Each layer occludes what is behind it, so write them in that order.
   - **One focal point** and where it sits (slightly off-centre reads livelier than dead centre).
   - **Empty space.** At least a third of the box stays quiet. A few big shapes beat many small ones.
   - **One or two accents.** The rest is a small family of tones.
2. **Pick the style** from `references/styles.md` and keep it for every illustration of the product: the same palette, stroke width, corner rounding, light direction and level of detail. Write that style down once (in the plan or the project memory) and reuse it.
3. **Draw** in the render_html call.
4. **Look and fix.** Read the result's screenshot (or `screenshot` the frame) against the style's checks and the list below. Fix the most visible problem first, one or two rounds. Then stop: an illustration is support, not the product.

## Palette

- Build it from the design system: the primary (or brand) color, one or two of its tints and shades, two or three neutrals from the theme, and at most one warm or contrasting accent. Five to seven colors in all; every other shade is a tone of one of them.
- Pick each color against what sits behind it: with no outlines, a shape only reads when its value differs from its neighbour's.
- One light for the whole scene. The shade side of every form faces away from it, and shade is a darker tone of the form's own hue (never grey on a colored shape, which looks dirty).
- Gradients follow the page rule: at most one soft one (a sky, a glow behind the subject). Flat fills carry the style.
- On a dark theme, keep the illustration's own light values for highlights and let the background show through instead of drawing a light panel.

## What Figma's SVG import keeps

- Kept: `path`, `rect` (with `rx`), `circle`, `ellipse`, `line`, `polyline`, `polygon`, `g` with `transform` (translate, rotate, scale), `fill`, `fill-opacity`, `opacity`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, `fill-rule`, `linearGradient` and `radialGradient` in `<defs>`. A simple `clipPath` usually survives; drawing shapes already cut to fit is safer.
- Not kept, so never rely on them: `filter` (blur, drop shadow), `mask`, `pattern`, `<text>`, `<image>`, `<foreignObject>`, CSS in `<style>` and animations. A shadow is a flat ellipse or offset shape with low opacity.
- `currentColor` takes the text color of the `<svg>` (or `data-color`), so a single-color line drawing can follow a token: `class="text-primary"` with `stroke="currentColor"`.
- Keep it lean: under about 150 shapes and 30 KB per illustration. Detail goes where the eye lands; the rest is big flat shapes.

## Drawing craft

- **Shapes first.** Build figures from circles, rounded rects and a few smooth paths (cubic `C` / smooth `S` curves). Close every filled path.
- **People.** Simple and friendly: a round or oval head, no facial detail beyond dots for eyes and a short curve for a smile (or no face at all), hands as rounded ends, bodies as one or two shapes with a cut for the arm. Keep proportions believable (head about 1/6–1/7 of the height for adults in scenes, larger for mascots). In a wide scene, people can be small silhouettes.
- **Depth without filters.** Overlap, value (far = lighter and less saturated), scale, and a flat contact shadow under anything that stands on the ground.
- **Lines.** One stroke width per illustration (2–3 at 240 units), round caps and joins. Lines may stop short of a shape's edge and leave a gap; that reads as drawn, not as an error.
- **Texture,** if any, is a few dots or short dashes in one tone of the fill, never noise over the whole surface.
- **No words.** No letters, logos or fake UI text inside the art; product copy belongs in the HTML around it. Use short rounded bars for "text" on a card or a phone in the scene.

## Checks (they fail in practice)

- **Accidental reads.** A small circle under a mouth becomes a letter, a red dome with white dots a mushroom, a white oval on a body a snowman, two circles side by side a pair of eyes. Look once just for these.
- **Tangents.** Two edges that just touch, or a line running along another shape's edge, flatten the depth: overlap clearly or leave a gap.
- **Same-value neighbours.** Two adjacent shapes of nearly the same color merge into one blob: shift one value.
- **Floating.** Objects that stand need a contact shadow or a base line.
- **Crowding.** Shapes touching the viewBox edge on all sides, or no quiet area left: remove things, do not shrink them.
- **Inconsistency.** Different stroke widths, light directions or palettes between the illustrations of one product.
- **Stretching.** A viewBox of another aspect than its box (`preserveAspectRatio` hides it with empty bands).

Styles, with their own rules and checks: `references/styles.md`.

The method and several style checks are adapted from Claude Drawing (github.com/cloveric/claude-drawing-skill, MIT), which paints with code instead of an image model.
