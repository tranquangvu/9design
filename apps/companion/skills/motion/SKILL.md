---
name: motion
description: Motion and interaction design in Figma - Smart Animate prototypes (state changes, screen transitions, hover and pressed states, overlays, carousels, after-delay sequences) and Figma Motion timelines (entrances, loaders, micro-animations). Use when the user asks for animation, motion, transitions, micro-interactions, interactive components or a clickable prototype.
---
# Motion in Figma

Two tools, for two kinds of motion:

| Need | Tool | Plays in |
| --- | --- | --- |
| Between states or screens: open a menu, expand a card, switch tabs, go to the next onboarding step, show a toast, loading → loaded | `prototype` with Smart Animate | Present (prototype) |
| Hover / pressed states of a button or card | `prototype` with `change-to` between variants (an interactive component) | Present |
| Inside one frame over time: staggered entrance, looping loader, hero animation, number count-up feel | `motion` (Figma Motion timeline, Beta) | The frame's Motion timeline |

Prefer `prototype` when the user wants something clickable. If `motion` reports that Motion is unavailable, fall back to `prototype` with after-delay steps.

## Smart Animate: how to build states

Smart Animate morphs layers that have the **same name and the same place in the hierarchy** in both frames. Position, size, opacity, rotation, radius and color animate; everything else cross-fades.

1. Build the first state with render_html. Give every element that moves a stable `data-name` ("Menu", "Card", "Card / Body", "Tab indicator").
2. Build each next state as its own frame (render_html again), with **the same data-names and the same nesting**. Only change what should move: position, size, opacity, color.
   - Appearing elements: put them in the first state too, with `opacity-0` and offset by layout (a margin or another position; CSS transforms are not converted), then visible and in place in the second.
   - Do not rename, re-nest or wrap layers between states, or they will not match.
3. Wire the states with `prototype`: trigger on the element the user acts on (the button, the card), action `navigate` to the next state frame, animation smart-animate. Add the way back (another interaction on the second state, or `back`).
4. Set `startFrames` so Present opens at the first state.

## Prototypes with logic (variables)

When the prototype must remember something, use variables instead of one frame per combination:
- Declare the state in `prototype` `variables` (`cartCount` number 0, `isLoggedIn` boolean false, `plan` string "Pro").
- `bind` layers to it: a badge text shows `cartCount` (`property: "text"`), a panel or an empty state is visible while a boolean is true (`property: "visible"`).
- Change it on interactions with `set`: `add: 1` on "Add to cart", `toggle: true` on a switch or "Show more", `to: "Team"` on a plan card. `action: "none"` when nothing else happens.
- Branch with `if` / `else`: "Checkout" navigates to Payment `if isLoggedIn == true`, else to Sign in; "Next" is allowed `if step < 3`.
- Dark mode in the prototype: `action: "set-mode", mode: "Dark"` on a theme switch.
Keep one frame per screen; the variables carry the state between them.

## Interactive components (hover, pressed)

Make a component set with variants (render with `component` + `variant`, e.g. `State=Default` and `State=Hover`), same layer names in both. Then on the Default variant: trigger `hover`, action `change-to`, target the Hover variant, smart-animate 150ms ease-out. `hover` reverts automatically on mouse leave. Every instance of the component inherits it.

## Timing and easing

- Micro-interactions (hover, press, toggles): 100-200ms, ease-out.
- Small UI changes (expand, tabs, dropdowns, toasts): 200-300ms, ease-out (or `gentle`).
- Screen transitions and overlays: 300-450ms, ease-in-out for screens, ease-out for things coming in.
- Exits are faster than entrances. Springs (`gentle`, `quick`) feel natural for playful products; `bouncy` only when the brand is playful.
- Directional transitions follow the spatial model: forward = content moves left (`slide-in`/`push`, direction left), back = right; overlays and sheets come up from the bottom on phones.
- After-delay sequences (splash → home, carousels, toasts that leave): 1500-3000ms delay between steps.

## Figma Motion timelines

- Tracks animate a layer relative to where it is: `x`/`y` are offsets in px, `scale` 1 = 100%, `opacity` 0-1, `rotation` in degrees, `fill` a hex color.
- Entrances: opacity 0 → 1 and y 16 → 0 over 0.4-0.6s, ease-out; stagger siblings by 0.06-0.1s.
- Loops (loaders): rotation 0 → 360 over 1s linear, or opacity pulses.
- Animation styles: get_design_context lists Figma's animation styles (`animationStyles`) with their props; apply them by name with a duration and an offset.

## Restraint

One authored moment per screen beats animating everything. Animate what helps the user understand a change (where something came from, where it went, what changed). No bounce or elastic easing on serious products, no animation longer than 500ms in UI, and nothing that loops forever except loaders.
