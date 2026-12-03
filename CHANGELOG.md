# Changelog

## 0.5.0 (unreleased, first public release)

- **Pairing by code.** The plugin asks for the code the companion shows in its terminal; no token to copy.
- **The file's own design system wins.** Files with variables, styles or components are designed with them; files with screens but no system get one learned from those screens. Team libraries: library variables, components and styles (`lib:<key>`), with every library component when a Figma token is set.
- **The file's own conventions.** Spacing, radius and font sizes bind to the file's number variables, screens take its layout grid styles.
- **Flows on their own pages**, reviewed in two rounds, and a recap at the end of every job.
- **Faster turns.** Claude Code stays warm between prompts; the renderer starts while the model thinks.
- **Models.** Claude Code model aliases that follow new models; with an Anthropic key, the live model list.
- **Renderer without Chrome.** Chrome Headless Shell is downloaded when the computer has no Chrome.
- **Lower token use.** Shorter tool schemas, no DSL in selections unless asked, fewer review rounds.
