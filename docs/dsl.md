# DSL reference

The model draws by calling `render` with a **flat list of nodes**, and edits existing layers with `update`. `render_html` produces the same nodes from HTML (see [html.md](html.md)). Source of truth: [`packages/shared/src/dsl.ts`](../packages/shared/src/dsl.ts).

Why flat (`id` + `parent`) instead of nested?

- The JSON Schema stays non-recursive, which LLM tool schemas handle reliably.
- Nodes can be validated and created one by one.
- Edits can refer to individual nodes.

## Rules

- Every node has a unique `id` within the call.
- `parent` must reference a **frame defined earlier** in the list. Only frames have children.
- Exactly **one root** (no `parent`) per call.
- A failed render removes everything it created. Problems with individual properties become `warnings` instead of failing the call.
- A field the schema does not know is ignored, and the result says so (`NOTE: these fields are not in the tool's schema…`): a misspelt property such as `size` for `fontSize` never silently changes the design.

## Colors and tokens

A color is either hex (`#RGB`, `#RRGGBB`, `#RRGGBBAA`) or a **token**: `$` + the name of a local color variable or color style, exactly as `get_design_context` lists it (e.g. `"$color/brand/primary"`, `"$Neutral/100"`). Matching ignores case. Variables win over styles with the same name.

- Variables are bound to the paint (`setBoundVariableForPaint`), so modes and theming keep working.
- `$name/NN` (e.g. `"$primary/10"`) is Tailwind's opacity modifier: the paint is bound to the variable and gets an opacity of NN%. A variable whose own name ends in `/NN` wins. Reading the design back gives the same form.
- Styles are applied with `setFillStyleIdAsync` / `setStrokeStyleIdAsync`.
- Unknown tokens leave the paint empty and add a warning.
- Icon and svg `color` takes a token too: every painted vector is bound to it, so icons follow the theme.
- Shadow and gradient stop colors must be hex.

## Paints

`fill` (frames, shapes) takes one paint or a list painted **bottom to top**:

| Paint | Shape | Figma mapping |
| --- | --- | --- |
| color | hex or `$token` | solid paint (bound to the variable/style) |
| gradient | `{ type: "linear" \| "radial", angle?, stops: [{ color, position }] }` | `GRADIENT_LINEAR` / `GRADIENT_RADIAL` |
| image | `{ type: "image", url, fit? }` | image fill (downloaded by the companion) |

`angle` uses CSS degrees (0 = to top, 90 = to right, 180 = to bottom, the default). It is applied in the node's unit square, so 135° runs corner to corner whatever the aspect ratio (like CSS `to bottom right`). Positions are 0–1. Text `color` takes a color or a gradient.

`get_selection` reports bound colors back as `$name`, so a read → edit → render round trip keeps the bindings.

## Node types

### `frame`

An auto-layout container by default.

| Field | Type | Default | Figma mapping |
| --- | --- | --- | --- |
| `layout` | `vertical` \| `horizontal` \| `grid` \| `none` | `vertical` | `layoutMode` |
| `gap` | number (negative overlaps children) | 0 | `itemSpacing`, or `gridRowGap` in a grid |
| `columns` | number | 2 | Grid: `gridColumnCount`. Rows come from the children, as in CSS |
| `columnSizes`, `rowSizes` | (number \| `fill` \| `hug`)[] | columns `fill`, rows `hug` | Grid: `gridColumnSizes` / `gridRowSizes` — `FIXED` px, `FLEX` (CSS `1fr`) or `HUG` (`auto`) |
| `columnGap` | number | `gap` | Grid: `gridColumnGap` |
| `padding` | number \| `[t, r, b, l]` | 0 | `padding*` |
| `mainAlign` | `start` \| `center` \| `end` \| `space-between` | — | `primaryAxisAlignItems` |
| `crossAlign` | `start` \| `center` \| `end` | — | `counterAxisAlignItems` |
| `wrap` | boolean | false | `layoutWrap` (horizontal only) |
| `width`, `height` | size | `hug` (auto layout) | `layoutSizing*` / `resize` |
| `fill` | paint \| paint[] | transparent | fills (see Paints) |
| `radius` | number \| `[tl, tr, br, bl]` | — | `cornerRadius` / `*Radius` |
| `stroke` | `{ color, width, align?, dash? }` | — | strokes; `width` may be `[t, r, b, l]` (`stroke*Weight`), `align` inside (default) / center / outside, `dash` → `dashPattern` |
| `shadow` | shadow \| shadow[] | — | `{ color, x, y, blur, spread?, inset? }`, top first like CSS → drop / inner shadows |
| `blur` | number | — | layer blur |
| `backdropBlur` | number | — | background blur (needs a translucent fill) |
| `clip` | boolean | false | `clipsContent` |
| `scroll` | `"none"` \| `"vertical"` \| `"horizontal"` \| `"both"` | none | `overflowDirection` (prototype scrolling; also clips) |
| `effectStyle` | string | — | Local effect style by name (e.g. `"shadow/md"`), applied instead of `shadow` when the file has it |
| `gridStyle` | string | — | Layout grid style by name (or a library's `lib:<key>`): the screen's column grid. `""` removes it |
| `strokeInLayout` | boolean | false | `strokesIncludedInLayout` (CSS border-box: strokes take layout space) |
| `component` | string | — | Make the frame a main component with this name. Frames with the same name in one render are combined into a component set (`combineAsVariants`) |
| `variant` | string | — | The variant's properties, e.g. `"Variant=Outline, Size=Sm"` |

### `text`

| Field | Type | Default |
| --- | --- | --- |
| `text` | string | required |
| `textStyle` | local text style name | — (overrides the font fields below) |
| `fontSize` | number | 16 |
| `fontWeight` | 100–900 | 400 |
| `fontFamily` | string | `Inter` |
| `color` | color \| gradient | `#111111` |
| `italic` | boolean | false |
| `decoration` | `none` \| `underline` \| `strikethrough` | none |
| `textCase` | `none` \| `upper` \| `lower` \| `title` | none |
| `align` | `left` \| `center` \| `right` | left |
| `lineHeight`, `letterSpacing` | number (px) | — |
| `maxLines` | integer | — (truncates with an ellipsis) |
| `spans` | `[{ start, end, fontWeight?, fontFamily?, fontSize?, italic?, color?, decoration?, letterSpacing? }]` | — |
| `width` | size | `hug` |
| `property` | string | — (inside a component: expose the text as a text component property, e.g. `"Label"`) |

Fonts are matched to the closest installed style of the family (italic or upright). Missing families fall back to Inter with a warning.

`spans` style character ranges `[start, end)` of `text` (UTF-16 offsets, as Figma counts them): a bold word, a colored link, a gradient word. `get_selection` reports mixed text as the longest run's style plus spans for the rest.

### `icon`

`icon`: an [Iconify](https://icon-sets.iconify.design/) id `<set>:<name>` (prefer `lucide:*`), plus `size` (default 24) and `color` (hex). The companion downloads the SVG from `api.iconify.design` and caches it. Unknown icons become a gray placeholder plus a warning.

### `image`

`url` (https PNG/JPEG/GIF), `width`, `height`, `fit` (`fill` = cover, default; `fit`; `crop`), and `radius`. The companion downloads it (see the SSRF guard in [architecture](architecture.md#security-model)) and the plugin creates an image fill. For placeholders the model uses `https://picsum.photos/seed/<word>/<w>/<h>`.

### `instance`

`componentId` (a component or component set id from `get_design_context`), `properties` (variant, text, boolean and instance-swap values keyed exactly as listed, e.g. `{ "Size": "Large", "Label#12:0": "Buy now" }`), and optional `width`/`height`. Component sets are instantiated from their default variant, then `setProperties` applies the values. An instance-swap value is a component id; the swapped-in icon is repainted in the color the slot had. `color` recolors the instance's vectors (icon instances), a token included, and `scale` scales it with its contents like the scale tool (an icon component drawn at 16px used at 24px is `scale: 1.5`).

Inside a frame marked `component`: `visible: false` hides a layer, `toggle: "Leading icon"` creates a boolean property bound to its visibility, and `swap: "Leading"` on a nested instance creates an instance-swap property. `get_selection` reads them back the same way.

### `rect`, `ellipse`

`width` and `height` (required), `fill` (paints), `radius` (rect only, number or per corner), `stroke`.

### `svg`

`svg` (full markup), optional `width`, `height`, and `color`, which recolors every filled or stroked vector. Invalid SVG becomes a placeholder. Prefer `icon` for standard icons.

### Common fields

`name` (layer name, defaults to `id`), `opacity` (0–1), `x`/`y` (children of `layout: "none"` frames, or absolute children), and `position`: `"absolute"` takes a child of an auto-layout frame out of the flow (`layoutPositioning = ABSOLUTE`) and places it at `x`/`y` relative to the parent: badges, overlays, floating buttons. `fixed: true` keeps an absolute child (or a child of a `layout: "none"` frame) in place while its frame scrolls in the prototype: the plugin moves fixed children to the end of the frame (on top) and sets `numberOfFixedChildren`; reading a frame back marks its last `numberOfFixedChildren` children `fixed`.

## Grid auto layout

`layout: "grid"` is Figma's own CSS-grid mode. Set `columns`; the rows follow from the children, the way CSS implicit rows do. A child names its cell with `column` and `row` (0-based) and covers more of it with `columnSpan` / `rowSpan` — a banner across a dashboard, a feature card twice as tall. Children that name no cell are auto-placed into the next free one, row by row, exactly as CSS auto-placement does; explicit and auto-placed children can be mixed. The whole placement is worked out in `grid.ts` before anything is created, because Figma appends a grid child at a row and a column (`appendChildAt`) rather than at an index.

Track types come after the frame is sized: Figma refuses a flexible (`FLEX`) track on an axis that hugs its content, so a grid that hugs gets `HUG` tracks on that axis. Rows hug by default, which means a grid child should not ask to fill its row — the row and the child would chase each other.

An absolute child of a grid frame is not in the grid at all: it sits on top, placed by x/y, as in any other frame.

`rotation` turns a layer by that many degrees clockwise, the way CSS counts them. It applies only to absolute children and to children of `layout: "none"` frames; in an auto-layout flow Figma re-lays the layer out by its bounding box, which is wider and taller than the layer itself, so it would push its siblings around — the plugin warns and leaves it unrotated. Figma counts counterclockwise and turns the layer around the `x`/`y` it is placed at, while CSS turns a box around its center, so the plugin negates the angle and the HTML converter places the rotated corner (`rotatedTopLeft` / `unrotatedTopLeft` in `convert-items.ts`).

## Sizing

`size` = number (px) | `"fill"` | `"hug"`.

| Value | Applies to | Effect |
| --- | --- | --- |
| number | anything | Fixed size |
| `"fill"` | children of an auto-layout frame | Stretch along that axis |
| `"hug"` | auto-layout frames, text, instances | Fit content. Text with `hug` never wraps |

Text that may wrap must use `width: "fill"` (or a number), which sets `textAutoResize = HEIGHT`. Invalid combinations are skipped and reported as warnings.

## Editing

### `update`: small changes, everything else untouched

```json
{
  "changes": [
    { "id": "12:40", "set": { "text": "Start free trial", "color": "$color/text/on-primary" } },
    { "id": "12:34", "set": { "gap": 16, "padding": [24, 24, 24, 24], "fill": "$color/surface" } },
    { "id": "12:51", "set": { "properties": { "State": "Disabled" } } }
  ],
  "delete": ["12:60"]
}
```

`set` accepts any DSL property plus `visible`. The plugin applies only the properties that fit the node's type (text properties on non-text nodes produce a warning). Result: `{ updated, deleted, warnings }`.

### `render` with `replaceId`: structural changes

1. `get_selection` with `dsl: true` returns the selected subtree as DSL, using **Figma ids** as `id` (without it, only the HTML + Tailwind form).
2. The model edits the list.
3. `render` with `replaceId` = the root's Figma id. The new subtree takes the old node's index in its parent (and its `x`/`y` if that parent isn't auto layout), then the old node is removed.

`get_selection` reports instances as `instance` nodes (with `componentId` and current `properties`, children omitted), image fills as a note, and nodes the DSL can't express as `{ "type": "unsupported", "figmaType": … }`.

It also reports what those layers already do in the prototype, in `interactions`: `{ nodeId, layer, trigger, action, targetId, target, delayMs, url }`, under the same names the `prototype` tool takes. A reaction is not a style, so the HTML cannot carry it; without this a model editing a screen cannot see wiring it did not make itself, and a redraw keeps interactions (`keep-proto.ts`) that nothing can then change. Edit them with `prototype` (`replace: false` adds to what a layer has), not by rewriting the HTML.

A replacement keeps the prototype of the layers it replaces ([`keep-proto.ts`](../apps/plugin/src/main/keep-proto.ts)): interactions, flow marks (`link`), variables bound to text or visibility, and the interactions **other** screens had into the replaced subtree, which are re-pointed at the new layers. Layers match by their place in the tree (index + name), a moved or renamed one by its path of names; what matches nothing is reported as a warning, so a restyle never silently unwires a flow.

## Spacing and radius variables

When the file has `spacing/*`, `rounded/*` and `text/*` number variables (written by the design system), every `gap`, padding, corner radius and font size whose value equals one of them is bound to it. Projects with a design system also snap gaps and padding to the Tailwind spacing scale before rendering.

## Results

```json
{ "rootId": "12:34", "created": { "card": "12:34", "title": "12:35" }, "warnings": [] }
```

The new root is selected and scrolled into view. The next `screenshot` without `nodeId` captures it.

## Example

```json
{
  "nodes": [
    { "id": "card", "type": "frame", "width": 320, "padding": 24, "gap": 12, "fill": "$color/surface", "radius": 16,
      "stroke": { "color": "#E5E7EB", "width": 1 } },
    { "id": "head", "parent": "card", "type": "frame", "layout": "horizontal", "width": "fill", "mainAlign": "space-between", "crossAlign": "center" },
    { "id": "title", "parent": "head", "type": "text", "text": "Pro", "textStyle": "Heading/H3" },
    { "id": "star", "parent": "head", "type": "icon", "icon": "lucide:sparkles", "size": 20, "color": "#4F46E5" },
    { "id": "price", "parent": "card", "type": "text", "text": "$12 / month", "fontSize": 32, "fontWeight": 700 },
    { "id": "desc", "parent": "card", "type": "text", "width": "fill", "color": "#6B7280", "lineHeight": 21,
      "text": "Unlimited notes, offline sync and shared workspaces for small teams." },
    { "id": "cta", "parent": "card", "type": "instance", "componentId": "45:210", "width": "fill",
      "properties": { "Variant": "Primary", "Label#45:3": "Start free trial" } }
  ]
}
```
