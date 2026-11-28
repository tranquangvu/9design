# Direction: Neo-brutalist

A starting point: shift the palette's hue toward the brand and keep the relationships (surface, ink, accent, how much of each). Fonts are Google Fonts, written in Tailwind as `font-['Instrument_Serif']`. With a design system, skip Type and Palette (the system owns them) and use Layout, Signature moves and Imagery.

Mood: honest, bold, a little rude. The structure is the decoration.
- Type: Space Grotesk, Archivo or Bricolage Grotesque at 700-800 for display; Space Mono, JetBrains Mono or DM Mono for labels and even body. Display 64-120px.
- Palette: off-white `#FFFDF5` or a flat bright background, black `#000000` borders and text, flat fills: yellow `#FFD23F`, pink `#FF6FB5`, blue `#3D5AFE`, green `#2EE59D`, orange `#FF7A1A`.
- Layout: every block has a 2-3px black border and a hard offset shadow (`shadow-[6px_6px_0_#000]`, no blur). Radius 0, or one consistent chunky radius (12-16). A visible grid of bordered cells. Buttons look like physical keys.
- Signature moves: cards in different flat colors with the same thick border; a marquee-like band of repeated words between sections (`flex overflow-hidden whitespace-nowrap`); a giant bordered headline box; tags and stickers as bordered pills.
- Imagery: flat illustration, screenshots inside bordered windows with a title bar, halftone or black-and-white photos.
- Avoid: soft shadows, gradients, thin gray borders, muted colors.
