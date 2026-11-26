# DSL reference

The model draws by calling `render` with a **flat list of nodes**, and edits existing layers with `update`. Source of truth: [`packages/shared/src/dsl.ts`](../packages/shared/src/dsl.ts).

Why flat (`id` + `parent`) instead of nested?

- The JSON Schema stays non-recursive, which LLM tool schemas handle reliably.
- Nodes can be validated and created one by one.
- Edits can refer to individual nodes.

## Rules

- Every node has a unique `id` within the call.
- `parent` must reference a **frame defined earlier** in the list. Only frames have children.
- Exactly **one root** (no `parent`) per call.
- A failed render removes everything it created. Problems with individual properties become `warnings` instead of failing the call.

## Colors and tokens

A color is either hex (`#RGB`, `#RRGGBB`, `#RRGGBBAA`) or a **token**: `$` + the name of a local color variable or color style, exactly as `get_design_context` lists it (e.g. `"$color/brand/primary"`, `"$Neutral/100"`). Matching ignores case. Variables win over styles with the same name.

- Variables are bound to the paint (`setBoundVariableForPaint`), so modes and theming keep working.
- Styles are applied with `setFillStyleIdAsync` / `setStrokeStyleIdAsync`.
- Unknown tokens leave the paint empty and add a warning.
- Shadow and icon/svg colors must be hex.

`get_selection` reports bound colors back as `$name`, so a read → edit → render round trip keeps the bindings.

## Node types

### `frame`

An auto-layout container by default.

| Field | Type | Default | Figma mapping |
| --- | --- | --- | --- |
| `layout` | `vertical` \| `horizontal` \| `none` | `vertical` | `layoutMode` |
| `gap` | number | 0 | `itemSpacing` |
| `padding` | number \| `[t, r, b, l]` | 0 | `padding*` |
| `mainAlign` | `start` \| `center` \| `end` \| `space-between` | — | `primaryAxisAlignItems` |
| `crossAlign` | `start` \| `center` \| `end` | — | `counterAxisAlignItems` |
| `wrap` | boolean | false | `layoutWrap` (horizontal only) |
| `width`, `height` | size | `hug` (auto layout) | `layoutSizing*` / `resize` |
| `fill` | color | transparent | fill |
| `radius` | number | — | `cornerRadius` |
| `stroke` | `{ color, width }` | — | inside stroke |
| `shadow` | `{ color, x, y, blur, spread? }` | — | drop shadow |
| `clip` | boolean | false | `clipsContent` |

### `text`

| Field | Type | Default |
| --- | --- | --- |
| `text` | string | required |
| `textStyle` | local text style name | — (overrides the font fields below) |
| `fontSize` | number | 16 |
| `fontWeight` | 100–900 | 400 |
| `fontFamily` | string | `Inter` |
| `color` | color | `#111111` |
| `align` | `left` \| `center` \| `right` | left |
| `lineHeight`, `letterSpacing` | number (px) | — |
| `width` | size | `hug` |

Fonts are matched to the closest installed upright style of the family. Missing families fall back to Inter with a warning.

### `icon`

`icon`: an [Iconify](https://icon-sets.iconify.design/) id `<set>:<name>` (prefer `lucide:*`), plus `size` (default 24) and `color` (hex). The companion downloads the SVG from `api.iconify.design` and caches it. Unknown icons become a gray placeholder plus a warning.

### `image`

`url` (https PNG/JPEG/GIF), `width`, `height`, `fit` (`fill` = cover, default; `fit`; `crop`), and `radius`. The companion downloads it (see the SSRF guard in [architecture](architecture.md#security-model)) and the plugin creates an image fill. For placeholders the model uses `https://picsum.photos/seed/<word>/<w>/<h>`.

### `instance`

`componentId` (a component or component set id from `get_design_context`), `properties` (variant, text, boolean and instance-swap values keyed exactly as listed, e.g. `{ "Size": "Large", "Label#12:0": "Buy now" }`), and optional `width`/`height`. Component sets are instantiated from their default variant, then `setProperties` applies the values.

### `rect`, `ellipse`

`width` and `height` (required), `fill`, `radius` (rect only), `stroke`.

### `svg`

`svg` (full markup), optional `width`, `height`, and `color`, which recolors every filled or stroked vector. Invalid SVG becomes a placeholder. Prefer `icon` for standard icons.

### Common fields

`name` (layer name, defaults to `id`), `opacity` (0–1), and `x`/`y` (only for children of `layout: "none"` frames).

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

1. `get_selection` returns the selected subtree as DSL, using **Figma ids** as `id`.
2. The model edits the list.
3. `render` with `replaceId` = the root's Figma id. The new subtree takes the old node's index in its parent (and its `x`/`y` if that parent isn't auto layout), then the old node is removed.

`get_selection` reports instances as `instance` nodes (with `componentId` and current `properties`, children omitted), image fills as a note, and nodes the DSL can't express as `{ "type": "unsupported", "figmaType": … }`.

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
