# DSL reference

The model draws by calling the `render` tool with a **flat list of nodes**. Source of truth: [`packages/shared/src/dsl.ts`](../packages/shared/src/dsl.ts).

Why flat (`id` + `parent`) instead of nested?

- The JSON Schema stays non-recursive, which LLM tool schemas handle reliably.
- Nodes can be rendered and validated one by one.
- Edits can refer to individual nodes.

## Rules

- Every node has a unique `id` within the call.
- `parent` must reference a **frame defined earlier** in the list.
- Exactly **one root** (no `parent`) per call.
- Colors are hex: `#RGB`, `#RRGGBB` or `#RRGGBBAA`.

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
| `width`, `height` | size | `hug` (auto layout) | `layoutSizing*` / `resize` |
| `fill` | color | transparent | solid fill |
| `radius` | number | — | `cornerRadius` |
| `stroke` | `{ color, width }` | — | inside stroke |
| `shadow` | `{ color, x, y, blur, spread? }` | — | drop shadow |
| `clip` | boolean | false | `clipsContent` |

### `text`

| Field | Type | Default |
| --- | --- | --- |
| `text` | string | required |
| `fontSize` | number | 16 |
| `fontWeight` | 100–900 | 400 |
| `fontFamily` | string | `Inter` |
| `color` | color | `#111111` |
| `align` | `left` \| `center` \| `right` | left |
| `lineHeight`, `letterSpacing` | number (px) | — |
| `width` | size | `hug` |

Fonts are matched to the closest installed style of the family (ignoring italics). Missing families fall back to Inter with a warning.

### `rect`, `ellipse`

`width` and `height` (required), `fill`, `radius` (rect only), `stroke`.

### `svg`

`svg` (full markup), optional `width`, `height`, and `color`, which recolors every filled or stroked vector. Invalid SVG becomes a placeholder rectangle plus a warning.

### Common fields

`name` (layer name, defaults to `id`), `opacity` (0–1), and `x`/`y` (only for children of `layout: "none"` frames).

## Sizing

`size` = number (px) | `"fill"` | `"hug"`.

| Value | Applies to | Effect |
| --- | --- | --- |
| number | anything | Fixed size |
| `"fill"` | children of an auto-layout frame | Stretch along that axis |
| `"hug"` | auto-layout frames, text | Fit content. Text with `hug` never wraps |

Text that may wrap must use `width: "fill"` (or a number). That sets `textAutoResize = HEIGHT`. Invalid combinations (e.g. `fill` on a node whose parent isn't auto layout) are skipped and reported as warnings rather than failing the render.

## Editing

`render({ nodes, replaceId })` builds the new subtree, inserts it at the same index in the same parent as `replaceId`, copies `x`/`y` when that parent isn't auto layout, then removes the old node. The usual flow:

1. `get_selection` returns the selected subtree as DSL, using **Figma ids** as `id`.
2. The model edits the list (ids may be kept or renamed; they only need to be unique).
3. `render` with `replaceId` = the root's Figma id.

`get_selection` reports nodes it can't express (vectors, boolean ops…) as `{ "type": "unsupported", "figmaType": … }`, and component instances as frames with their children omitted.

## Result

```json
{ "rootId": "12:34", "created": { "card": "12:34", "title": "12:35" }, "warnings": [] }
```

The new root is selected and scrolled into view. A failed render removes everything it had created.

## Example

```json
{
  "nodes": [
    { "id": "card", "type": "frame", "width": 320, "padding": 24, "gap": 12, "fill": "#FFFFFF", "radius": 16,
      "stroke": { "color": "#E5E7EB", "width": 1 } },
    { "id": "title", "parent": "card", "type": "text", "text": "Pro", "fontSize": 20, "fontWeight": 600 },
    { "id": "price", "parent": "card", "type": "text", "text": "$12 / month", "fontSize": 32, "fontWeight": 700 },
    { "id": "desc", "parent": "card", "type": "text", "width": "fill", "color": "#6B7280", "lineHeight": 21,
      "text": "Unlimited notes, offline sync and shared workspaces for small teams." },
    { "id": "cta", "parent": "card", "type": "frame", "layout": "horizontal", "width": "fill", "mainAlign": "center",
      "padding": [12, 16, 12, 16], "fill": "#4F46E5", "radius": 10 },
    { "id": "cta-label", "parent": "cta", "type": "text", "text": "Start free trial", "color": "#FFFFFF", "fontWeight": 600 }
  ]
}
```
