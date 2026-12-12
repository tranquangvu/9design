# Architecture

## Goals and constraints

- **Draw real Figma layers.** Figma's REST API cannot create or edit canvas nodes, so all writes happen inside a Figma plugin through the Plugin API.
- **Bring your own key or your own Claude plan.** Users enter their own API key or use their own signed-in Claude Code. There is no hosted 9design backend.
- **Local, Claude Code-style state.** Per-project briefs, memory, skills and sessions are files on the user's machine, which a plugin sandbox cannot write by itself.

Those three constraints lead to two processes: a thin **plugin** inside Figma and a **companion** on the user's machine. Each prompt in the plugin names a **model**: an API provider driven by the companion's own agent loop with the user's key (Anthropic, OpenAI, Gemini, any OpenAI-compatible endpoint), or an agent CLI the user signed in to (Claude Code, Codex), run headless by the companion. Independently, the user can drive the canvas from a Claude Code terminal over MCP.

## Components

```
Figma
├── Plugin main thread (apps/plugin/src/main)       sandboxed JS with the figma.* API, no network
│     render.ts     DSL → new nodes            update.ts   edit existing nodes
│     props.ts      shared property/sizing     tokens.ts   $token → variables / styles
│     serialize.ts  nodes → DSL                tools.ts    canvas tool dispatch
│        ▲ figma.ui.postMessage (tool calls + assets)
│        ▼
└── Plugin UI iframe (apps/plugin/src/ui)            browser context
      React + Tailwind v4 + shadcn/ui (Base UI), themed with Figma's variables
      app.tsx         screen switch (pairing, chat, panels)
      store/          zustand store, per-message handlers, chat feed, actions
      project-panel   brief, instructions, memory, skills
      connection.ts   WebSocket client
         ▲ ws://localhost:7777
         ▼
Companion (apps/companion, Node)                     one port: WebSocket (plugin) + POST /mcp (Claude Code)
      server.ts       HTTP + WebSocket server, origin filter, /mcp routing
      server/         Connection (pairing, routing, turns), commands, API/CLI turns, flows, review, workspace
      sessions.ts     neutral log + one native thread per model, recaps
      providers/      Catalog (status, models, keys) · anthropic · openai (+compatible) · gemini
      cli/            claude-code (`claude -p`) · codex (`codex exec --json`)
      tools.ts        tool specs + validated execution shared by all adapters
      mcp.ts          MCP endpoint, PluginHub (turn tokens, focused file)
      local-tools.ts   render_html, load_skill, read_skill_file, remember, write_project_brief
      skills.ts       skill roots, frontmatter, per-project switches, briefing; skill-install.ts: GitHub install
      html/           HTML → DSL: Tailwind compile, headless Chrome layout, box tree → auto layout
      design/         design system: theme + kit for render_html, variables/text styles payload, style guide, prompt
      assets.ts       Iconify icons, images (SSRF-guarded)
      prompt.ts       system prompt, /init and /compact prompts
      skills.ts memory.ts sessions.ts config.ts secrets.ts service.ts
         │ HTTPS                       │ spawn (CLI providers)              │ pipe (render_html)
         ▼                             ▼                                    ▼
Anthropic · OpenAI · Gemini ·   the user's Claude Code / Codex ──► vendor   headless Chrome (the user's own,
compatible endpoint · iconify      └─ calls back: POST /mcp with a per-turn token   temp profile, no scripts,
· image hosts · Google Fonts                                                 network answered by the companion)
```

**Why the UI owns the socket.** Only the iframe has network access, and only the main thread can touch the document. So the UI is a relay: it receives `tool_call`, validates the input with the shared Zod schema, forwards it with any downloaded assets to the main thread, and sends the result back.

**Why the companion downloads assets.** The sandbox has no network. Fetching in the companion also keeps the plugin's `networkAccess` down to `localhost:7777`, the smallest network access a plugin can declare.

## Tools

| Tool | Runs in | Purpose |
| --- | --- | --- |
| `render` | plugin | Create a design from flat DSL, or replace a node in place (`replaceId`) |
| `update` | plugin | Change properties of existing nodes, delete nodes |
| `get_selection` | plugin | Selected subtree as HTML + Tailwind with Figma ids (`data-figma-id`); with `dsl: true` also as DSL (Figma ids, `$token` colors, instances). The model gets the DSL only when it asks (`forModel`): it is 2-3x longer than the HTML and stays in the conversation; the companion's own reads always have it. `interactions` reports the prototype reactions of those layers (trigger, action, destination and its name), which the HTML cannot carry |
| `screenshot` | plugin | PNG of a node for visual self-review, inside a pixel budget (~1,500 tokens, ≤ 1568 px per edge) and enlarged 1.25× at most |
| `get_design_context` | plugin | Color variables, paint styles, text styles, number variables, components with properties (9design's own tokens by name) |
| `get_page_overview` | plugin | Pages and their top-level frames |
| `check_design` | plugin | Measured design checks on the real Figma layout (see [Design review](#design-review)) |
| `prototype` | plugin | Prototype interactions: triggers (click, hover, press, drag, after-delay, mouse, key), actions (navigate, overlay, swap, scroll-to, change-to, back, close, url, set-mode) with Smart Animate / dissolve / directional transitions; scrolling frames; flow starting points; logic with variables (`variables` in a "Prototype" collection 9design owns, scopes empty so they never bind as tokens; `bind` a text or visibility to one; `set` to/add/toggle on an interaction; `if`/`else` as a conditional action) (`proto-vars.ts`, see [Motion](#motion)) |
| `motion` | plugin | Figma Motion timelines (Beta API): keyframe tracks and Figma animation styles on layers (see [Motion](#motion)) |
| `duplicate` | plugin | Copy a frame next to the original, optionally in another variable mode (dark mode checks, states, translations) |
| `get_texts` | plugin | Every text layer of a frame in reading order (copy edits, translations) |
| `find_layers` | plugin | Layers to change together across screens: like a given layer (same name and type, instances of the same component) or by name, type, text, component, fill; then one `update` changes them all |
| `annotate` | plugin | Dev Mode annotations with categories (Behavior, Interaction, Accessibility, Content, Spec) and measured properties |
| `organize` | plugin | Create and order pages, move top-level frames, rename layers |
| `save_version` | plugin | A named version in the file's history |
| `audit_design_system` | plugin | Values that match a token but are not bound (fix binds them), off-system colors and type, drawn layers that should be instances |
| `wire_states` | plugin (internal) | Interactive components: Default → Hover on hover, → Pressed on press |
| `componentize` | plugin | Turn repeated frames into a component and instances (keeps each copy's texts, images and sizing); `page` keeps the new main component on another page, `componentId` reuses an existing one (data-shared blocks) |
| `sticky_notes` | plugin | FigJam: sticky notes in labeled columns |
| `figjam_diagram`, `prototype_map`, `inspect_node`, `selftest_cleanup`, `kit_read`, `kit_write`, `use_page` | plugin (internal) | FigJam diagrams, where prototype elements lead (usability tests), self-test read-backs, the team kit in the file, returning to the user's page after a background step |
| `reply_comment` | companion | Reply on a Figma comment thread (/comments turns) |
| `prototype_map`, `submit_usability` | companion | Usability test turns: the prototype map and the persona's result |
| `apply_design_system` | plugin (internal) | Write the Theme variables and text styles. Called by the companion when the user applies a design system ([design-system.md](design-system.md)) |
| `node_info`, `nodes_exist`, `swap_components`, `user_edits` | plugin (internal) | Sizes/names of nodes, existence checks, moving instances to regenerated component sets, and the frames that changed since the last ask (by the designer or by the agent) |
| `render_html` | companion → plugin | Lay out HTML + Tailwind in headless Chrome, convert it to DSL, then `render` it ([html.md](html.md)) |
| `load_skill` | companion | Load a skill's full instructions, with how it applies in 9design and its file list |
| `read_skill_file` | companion | Read a text file of a skill (references, examples) |
| `remember` | companion | Append to user or project memory |
| `write_project_brief` | companion | Write `PROJECT.md` (`/init`, or a new project's brand materials) |
| `plan_flow` | companion | Plan a multi-screen flow before building it: pages, journeys, scope, checks (see [Flows](#flows-apps-features-multi-screen-requests)) |
| `plan_design` | companion | Plan one new screen before building it: goal, platform, requirement analysis, direction, sections, states, checks ([Research → plan → execute → verify](#research--plan--execute--verify)) |
| `plan_variants` | companion | Plan states of a screen or design directions, built one per turn ([Jobs](#jobs-responsive-states-directions)) |
| `export_code` | companion | A design as React (TSX) or HTML + Tailwind with the project's theme.css, written to `projects/<id>/exports/` |
| `import_tokens` | companion → plugin | The reverse: a Tailwind v4 / shadcn CSS file or a design tokens JSON the product already has becomes the project's design system (see [Design system](design-system.md)) |
| `export_tokens` | companion → plugin | The design system for a codebase: `tokens.css` (Tailwind v4, light and dark), `tokens.json` (W3C design tokens), a Code Connect file per component and a README, in `projects/<id>/exports/tokens/` |
| `draw_diagram` | companion → plugin | User-flow and sitemap diagrams, laid out in layers |
| `make_chart` | companion | Data charts (SVG) in the design system's chart colors, for render_html |
| `view_attachment` | companion | An image the user attached to the prompt |
| `brand_from_url` | companion | A website's colors, fonts, radii and custom properties (SSRF-guarded text fetches, not rendered) |
| `browse_reference` | companion | Find designs in the local reference library (search), and look at reference UI in a headless browser (open, click, scroll, back, read, watch): a screenshot and the page's outline. Reference sites only ([References](#references-and-pre-design)) |
| `set_design_system` | companion | Save and apply the design system (when the user asked) |
| `link_flow` | plugin (internal) | Wire a flow's `link`ed elements as prototype connections |
| `submit_review` | companion | The reviewer's result. Only offered in review turns |

## A turn, end to end

1. The user submits a prompt with a model from the picker. The UI sends `prompt` with the model, the current file, page and selection.
2. If the text is a command (`/init`, `/compact`, `/remember …`) the companion handles it (see below). Otherwise it checks the provider is ready (`Catalog.problem`), loads or creates the session and picks the model's **thread** (see below). The user message is: a recap of turns the thread missed (if any), a `<context>` block, then the prompt text.
3. An API adapter (`providers/*.ts`) streams the provider's API, or a CLI driver (`cli/*.ts`) spawns the CLI. Text deltas go to the UI as `text_delta` and into the session log.
4. For each tool call the input is validated with Zod (`executeTool`, or the MCP SDK for CLIs). Local tools run in place. Canvas tools first get their assets resolved (icons and images downloaded), then go to the plugin as `tool_call`. The plugin replies with `tool_result`. Screenshots go back as images in each provider's format.
5. The loop repeats (max 40 steps, room for research plus the build) until the model ends its turn. The session is saved, then `turn_end` reports token usage and the model.
6. When the prompt's whole job is over (the turn, the flow it started, the review rounds), the companion sends a recap, like the one Claude shows when it is done (`summary`, `server/summary.ts`). It is written from what happened, not by the model: done or stopped, the frames worked on (by layer name), the flow (screens built, its page, prototype links, screens that failed), the review (score from first to last round, issues fixed and still open), then what is left (open issues, screens to build, Present to click through). It is kept in the session's log (`{role: "summary"}`), so a reopened session shows it; a thread that had seen everything is moved past it (it is for the user, and would otherwise cost the thread its prompt cache), while a model that missed turns gets it in its recap. It is saved before the next prompt or session load is handled, so the two never write the session at once. A job that drew nothing (an answer in chat) has none.

### Research → plan → execute → verify

`BASE_SYSTEM` (and `MCP_INSTRUCTIONS` for external agents) splits a design turn into four phases:

1. **Research**, in this order:
   - The requirement analysis: the selection, the file's design system (`get_design_context`) and existing screens (`get_page_overview`), attachments, links, the brief, memory and matching skills, then the model's own analysis of the request: who it is for, their goals, the content and copy, the states; for an app, the complete page set (every journey, auth, sections, detail and edit screens, settings, states).
   - The model fixes its own direction (point of view, signature).
   - Only then references, to raise the quality of that direction, not to choose it: `browse_reference` search first (the local library, text), then 2-3 different pages per kind of block or page (other domains welcome). What it takes is written down as abstract principles in the plan's `learned` (principle + source), shown on the plan card; never a layout, section order, copy or imagery. `ReferenceBudget` (`reference-budget.ts`) caps browser actions (open, click, scroll, back, watch) at 16 per turn before its first drawing; `search` and `read` are free, and review fix rounds and turns on a selected design (second opinions) have no cap. Every reference site shows web designs or mobile app designs (`ReferenceSite.platform`: the built-in galleries are `web`; the user picks web or mobile for each saved link, default web; a host saved both ways fits both; a site linked in the chat fits whatever is designed). The built-in agent opens and searches only the sites for what it designs (`reference-platform.ts`: a mobile app is a flow on a phone or tablet device, a plan whose platform is iOS or Android, or a prompt that asks for one; anything else is web). With no site for it, `browse_reference` says so and review fix rounds do not suggest references; the model designs from its own direction and the platform's conventions. MCP clients are not filtered (their target is unknown).
2. **Plan**: new screens and big restyles go through `plan_design` (one screen) or `plan_flow` (several, with `research`, `journeys` and `scope`). Small edits skip it. The plan is the session's `plan` (or `flow`), saved with the session and shown in the plugin (`plan` / `flow` messages).
3. **Execute**: `render_html`, `render`, `update`.
4. **Verify**: `screenshot`, `check_design` and each of the plan's checks; then the automatic review, whose prompt carries the plan (goal, sections, checks) so a missing section or a failed check becomes an issue. Flow pages are reviewed against the flow's checks, and after the build `journeyProblems` reports journeys with pages missing or steps the prototype does not link (`link_flow` returns the linked `edges`).

**Approval gate** (`server/plan-gate.ts`, setting `approvePlans`, default on, the Plan switch in the composer). For the built-in agent, a pending plan holds the rest of the turn that made it: every tool that writes to the canvas (`writesCanvas` in `plan.ts`: `render_html`, `render`, `update`, `duplicate`, `prototype`, …) fails with "waiting for the user to approve the plan", both in `executeTool` and on `/mcp` for CLI turns. Approve & build sends a normal prompt with `approvePlan: <id>`: the plan becomes approved and the model message carries it (`<approved_plan>`). Typed feedback instead lets the model plan again (a new pending plan); a pending plan the user answered by typing and the model then built counts as approved. A planned flow waits as `awaiting_approval`; approving it is `continue_flow`. With the setting off, and for external agents (`source: "mcp"`), plans are shown without a gate and the tool result says to build. The plugin's working line shows the phase of the latest tool call (`toolPhase` in `activity.ts`; companion-side tools reach it as `tool_activity`).

### Sessions across models

A session has a provider-neutral `log` (user text, assistant text with the model's label, tool names; what the chat shows) and `threads`: one per API provider+model (its verbatim native transcript) and one per CLI (the CLI's own session id; the model can change inside it). Each thread remembers how much of the log it has seen. If other models answered in between, the next prompt to that thread starts with `<conversation_so_far>`, a text recap of the missed turns without tool payloads, capped at 12k characters. Native transcripts are never rewritten, so prompt caching and reasoning state (thinking blocks, thought signatures) stay valid. The canvas is the shared state, and every model can re-read it with tools.

The system prompt steers the model toward this order: read selection/context → load a matching skill → `render`/`update` → `screenshot` → at most two corrections → short summary.

## Providers and other ways to drive the canvas

| | API providers | CLI providers | Claude Code terminal (MCP) |
| --- | --- | --- | --- |
| Who runs the model | the companion (`providers/*.ts`, official SDKs) | the user's Claude Code or Codex, started by the companion per message | the user's Claude Code, started by the user |
| Billing | the user's API key | the user's Claude / ChatGPT plan | the user's Claude plan |
| Chat UI | the plugin | the plugin | the terminal (the plugin shows tool activity) |
| Guidance | `BASE_SYSTEM` + workspace block | `BASE_SYSTEM` as the CLI's system prompt / developer instructions; the workspace block opens the conversation and is sent again when it changes | `MCP_INSTRUCTIONS` + `get_project_context` |
| Transcript | `Thread.messages` in the session file | the CLI's own session store | Claude Code's |
| MCP auth / routing | — | per-turn token → the plugin that sent the prompt, `source: "agent"` | pairing token → most recently focused plugin, `source: "mcp"` |

All of them share `DESIGN_GUIDE` (DSL rules, quality bar), the Zod tool schemas, the asset pipeline and the plugin executor.

### API adapters

| Provider | SDK / API | Specifics |
| --- | --- | --- |
| Anthropic | `@anthropic-ai/sdk`, Messages (beta) | adaptive thinking, `effort`, 2 system cache breakpoints + top-level `cache_control`, `eager_input_streaming`, server-side fallback, screenshots as image blocks in `tool_result` |
| OpenAI | `openai`, Chat Completions | `reasoning_effort` = effort (retried without it if the model rejects it), system message at the start of the thread (automatic prompt caching), `stream_options.include_usage`, screenshots as an extra user message with `image_url` parts (tool messages are text-only) |
| OpenAI-compatible | `openai` with `baseURL` | same as OpenAI without provider-specific params. Works with OpenRouter, DeepSeek, Groq, Together, Mistral, Ollama, LM Studio, vLLM… Tool support depends on the model |
| Gemini | `@google/genai`, `generateContentStream` | `systemInstruction`, `functionDeclarations` with `parametersJsonSchema`, model parts pushed back verbatim (thought signatures), screenshots as multimodal `functionResponse.parts` |

Model lists come from each provider's list endpoint (filtered to chat models, cached for 10 minutes). Anthropic and the CLIs have curated lists. Every provider accepts a typed model id. Listing models is also how keys are verified before they are saved.

### CLI providers

For each prompt to Claude Code or Codex the companion:

1. Checks the install with `--version` and `claude auth status --json` / `codex login status` (cached for a minute; **Refresh** in the plugin forces a re-check). Only the signed-in state, auth method and plan name are kept.
2. Creates a random turn token and binds it in `PluginHub` to this plugin connection and the turn's allowed local tools. Per-turn files go in a fresh `0700` directory under `~/.9design/run/`.
3. Spawns the CLI in `~/.9design/projects/<id>/` (CLIs key sessions by working directory). Claude Code:
   ```
   claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages
          --tools "" --strict-mcp-config --permission-mode dontAsk
          --system-prompt-file <run>.system.md --mcp-config <run>.mcp.json --allowedTools mcp__9design
          [--model <claudeCodeModel>] (--session-id <session id> | --resume <session id>)
   ```
   with the MCP config and system prompt as `0600` files. The prompt goes to stdin as one stream-json user message. **Claude Code stays warm** (`cli/claude-process.ts`): stdin stays open, and the chat's next prompt is written to the same process as another stream-json message, which skips start-up, the MCP handshake and loading the session (seconds per prompt). The process keeps its MCP token, but the token is bound only while one of its turns runs. A different system prompt (the workspace changed), model or project starts a new process that `--resume`s the session; an idle process exits after 10 minutes, at most 3 stay warm, and abort kills it (the next prompt resumes). Its run directory is removed when it exits. `NINEDESIGN_CLI_KEEPALIVE=off` runs one process per prompt. Codex:
   ```
   codex exec --json --ignore-user-config --skip-git-repo-check --sandbox read-only
              -c approval_policy="never" -c features.shell_tool=false -c features.view_image=false -c web_search="disabled"
              -c developer_instructions="<9design prompt>"
              -c mcp_servers.ninedesign.url="http://127.0.0.1:<port>/mcp" -c mcp_servers.ninedesign.bearer_token_env_var="NINEDESIGN_MCP_TOKEN"
              -c mcp_servers.ninedesign.required=true -c mcp_servers.ninedesign.default_tools_approval_mode="approve"
              [-m <model>] [resume <thread id>] -
   ```
   with the token in `NINEDESIGN_MCP_TOKEN` and the prompt on stdin. `apply_patch` cannot be disabled in Codex; the read-only sandbox blocks writes. API keys the companion holds (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, …) are removed from the child's environment.
4. Streams text to the plugin (Claude Code: token deltas; Codex: whole `agent_message` items), records tool calls through the MCP binding, and maps the final event to `turn_end` (usage, stop reason, errors such as "not signed in"). The CLI's session/thread id is stored on the thread for the next `--resume` / `resume`.
5. Unbinds the token and deletes the run directory. **Stop** kills the child (`SIGTERM`).

The CLI system prompt is the same for every project (`CLI_SYSTEM`), so a warm process and the CLI's own cache stay valid; the workspace block (`cliWorkspaceBlock`) goes in front of the first prompt of a CLI session and again whenever its hash differs from the one the session last saw (`Thread.workspaceHash`), so brief, memory and skill edits reach a running session. Gemini CLI is intentionally not supported (its terms forbid third-party use of its Google-account login); Gemini models use the API adapter.

**Policy.** Anthropic's [legal and compliance terms](https://code.claude.com/docs/en/legal-and-compliance.md) forbid third-party developers to offer Claude.ai login or to route requests through Free/Pro/Max/Ultra credentials for their users, including products built on the Agent SDK. They allow an end user to sign in to the **unmodified** Claude Code with their own subscription. OpenAI's [terms](https://openai.com/policies/terms-of-use/) forbid sharing account credentials and recommend API keys for automation. 9design never offers a login and never reads credentials. Users sign in to the CLIs themselves, and the companion starts those binaries with public flags on the user's machine. Whether a third-party app may run them headless like this is not explicitly addressed. The project owner chose to support it as an opt-in, per-prompt choice (open-design and others do the same), and API keys remain available. Google's Gemini CLI terms are explicit that third-party use of its OAuth login may lead to suspension, so Gemini CLI is not supported. See AGENTS.md for the rules that keep this path narrow.

**MCP endpoint.** Stateless Streamable HTTP (a fresh `McpServer` + transport per POST, JSON responses). Requests must not carry an `Origin` header (browsers) and must use a `localhost`/`127.0.0.1` `Host` (DNS rebinding). With the pairing token, tool calls go to the plugin the user touched last (`focus` messages on selection or page change), and with no plugin connected tools return an error asking the user to open the plugin. With a live turn token, they go to that turn's plugin and only that turn's local tools are listed. Pending tool calls are tagged by source, so an ending turn never cancels a terminal client's calls.

## Commands

| Command | Implementation |
| --- | --- |
| `/init [description]` | A normal model turn with the extra `write_project_brief` tool. The companion first checks the file (`get_page_overview`, `fileIsEmpty`). With designs: `INIT_PROMPT`, the model calls `get_page_overview`, `get_design_context` and screenshots, then writes the brief. In an empty file there is nothing to learn from, so `INIT_EMPTY_PROMPT` has it ask the user up to five short questions (product, audience, platforms, brand materials, look and feel; what the description already answers is skipped) and, in the next turn, set up the design system from their answers when they describe the look (else the brief's notice carries a "Choose a design system" button, so the user picks one they like) and write the brief. |
| `/compact` | A **new** session starts with the last 40 user/assistant messages of the log (no tool payloads or screenshots). No model call, so it works the same for every provider. The first prompt in the new session gets them as a recap. The old session is left untouched. |
| `/remember <text>` | Appends to project memory directly. No model call. |
| `/a11y` | A model turn with `A11Y_PROMPT` and the accessibility skill: the measured `a11y` findings of `check_design`, what a screenshot shows (heading order, labels, states), the fixes, then Dev Mode annotations (roles, accessible names, focus order) and a report per WCAG criterion. |
| `/example [name]` | Reads the selected frame back as HTML + Tailwind and keeps it as a project example. No model call. |
| `/clear` | Like Claude Code's: the UI drops the chat, flow, plan and review and sends the next prompt with no session, so the companion starts a new, empty session (no recap; images and files attached to the old one, its review and the sites linked in it are dropped too). The old session stays in History. Same as the New button. |
| `/help` | Handled in the UI. |

## Model and API settings (Anthropic)

| Setting | Value | Why |
| --- | --- | --- |
| Model | per prompt; default `claude-opus-5-5` | Best design quality per cost. Users pay, so they choose. |
| Thinking | `adaptive` | Thinking is always on for this model. Depth is controlled with `effort`. |
| Effort | `high` (configurable, also used as OpenAI `reasoning_effort`; per model under Models → Thinking effort, `model-tuning.ts`) | Design plus self-review is agentic work. |
| `max_tokens` | 64000 (streaming) | Large render calls shouldn't truncate. |
| Fallbacks | `fallbacks: "default"` + beta `server-side-fallback-2026-07-01` | On a policy decline, the API retries on a default fallback model instead of failing the turn. |
| Tool streaming | `eager_input_streaming: true` | Big render inputs stream without server buffering. Inputs are validated client-side with Zod. |

## Context and caching

The layout below is the Anthropic request. OpenAI and compatible endpoints get the same order (system message, history, new message) and rely on automatic prefix caching. Gemini gets `systemInstruction` plus contents.

Order of the request, from most to least stable, with three cache breakpoints:

```
tools (fixed order)                               ┐
system[0]: BASE_SYSTEM                  ← cache   ┘ changes only with a new release
system[1]: instructions, PROJECT.md,    ← cache     changes when memory/brief/skills change
           memory, skills index
messages: session history               ← cache (top-level cache_control, grows each step)
messages: <context> + new prompt          volatile
```

- `BASE_SYSTEM` is byte-stable, so editing memory or the brief invalidates only the second block.
- The transcript is append-only and stored verbatim, including thinking blocks. Long sessions are shortened with `/compact` (new session) or by compacting a thread that is nearly full (below), never by editing history.
- **Long conversations.** Each API adapter reports how many tokens its latest request held (`TurnResult.contextTokens`, prompt and reply), kept on the thread. When the thread is nearly full it is **compacted** (`compaction.ts`): the model writes a summary of the conversation (goal, frames with their node ids, design decisions, feedback, what is in progress), the thread is dropped whole and a new one opens with that summary in `<conversation_summary>`. The session, the chat log and the canvas are untouched; the user sees a notice.
  - **The limit** follows the model's context window: 80% of it, less where that would leave no room for a reply (120,000 of a 200,000 window, since a request must also fit a 64k reply and a step's tool results), never under half. The window is what the provider reports: Anthropic per model (`models.retrieve`, `max_input_tokens`), Gemini in its model list (`inputTokenLimit`), OpenAI-compatible endpoints that list it (`context_length`). A model whose window nobody reports (OpenAI lists none for its models) starts from 500,000; one that holds less refuses the request once and then follows what fit (see the fallbacks below). It is also capped at 200,000 tokens (`DEFAULT_COMPACT_AT`): a long thread is re-sent, and paid for, on every step, so a large window is no reason to fill it. `Config.compactAtTokens` replaces that cap (higher or lower, never above the window's limit); `0` turns compaction off.
  - **Before a prompt**, when the thread plus the new request would pass the limit. **Between two steps of a turn**, when a request passed it (`ApiTurnParams.contextLimit`, stop reason `context_limit`): the turn goes on in the new thread with the summary, a note that the work is under way and the request again, at most twice per turn.
  - **The summary request** is the thread's own next message: same system prompt and tools, so the provider's cache covers the conversation, with a small reply budget and every tool call refused (`ToolContext.refuse`). It runs on a copy of the transcript, so a failed or stopped request leaves the thread as it was. Its tokens count in the turn's usage and cost.
  - **Fallbacks.** Without a usable summary the new thread starts from the chat's text instead (`threadRecap`, as after `/compact`). When a provider refuses a request as too long anyway (`isContextOverflow`: no window reported, or not the one it enforces), the thread is dropped, the request is retried once from the chat's text, and the size that failed becomes that model's window for the rest of the run (`Catalog.noteOverflow`).
  - CLI providers manage (and compact) their own context.
- The canvas is the source of truth. Before editing, the model re-reads the current state with `get_selection` instead of trusting old render inputs.

## Flows (apps, features, multi-screen requests)

1. The system prompt's flow guide tells the model to work out the complete page set first, then plan. `plan_flow` (local tool) validates the plan: unique page slugs, links and journeys only to pages in the plan. Its result lists journey steps without a planned link and pages in no journey, so the model can revise. With approvals on, the flow waits as `awaiting_approval` until the user approves it in the flow card. It stores the plan as the session's `Flow`: pages, platform, width (and 844px height on mobile), and a section name.
2. When the planning turn ends, `FlowRunner.run` (`server/flow-runner.ts`) builds the pending pages, one model turn each, with `pagePrompt(flow, page)`. Each turn gets its own step budget and continues the same session thread, so the model sees the pages it already drew and keeps one design language. This works for API and CLI providers alike. External MCP agents get a plan_flow result telling them to build every page in their own loop.
3. `render_html` with `flowPage` takes the flow's size, the page's name and the flow's section (`render.section`: the plugin places pages side by side in one Figma section). The section is fitted again once a frame's auto layout has settled on its size, so screens never stick out of it. A flow of two or more screens also has a Figma page of its own (`Flow.figmaPage`, the flow's name; `render.page` creates it and switches to it), and so does its user-flow diagram; the user is told when the build starts. It also marks the page done with its frame id. Building a page again replaces its frame. Elements with `data-link="<page id>"` carry DSL `link` (stored as plugin data).
4. After the last page, the internal `link_flow` tool sets an On click → Navigate reaction on every linked element and registers the flow's starting point, so Present clicks through the app.
5. Stop pauses the flow; unfinished pages go back to pending and `continue_flow` resumes them. Pages a turn did not render are marked failed and retried on Continue. The flow is saved with the session and shown in the plugin's flow card. Clicking a page there selects its frame.

## Platforms (responsive web, app screens)

- **Responsive web.** `render_html` with `breakpoints` lays one HTML out at every width (mobile-first Tailwind) and draws a frame per width side by side. `plan_flow` with `breakpoints` does it for every page of a flow; the first width carries the prototype links. One source keeps content and structure identical across widths, and the HTML is what developers get at handoff.
- **App screens.** `render_html` (or `plan_flow`) with `device` (`devices.ts`: iPhone, iPhone Pro Max, iPhone SE, Android, Android compact, iPad) sets the screen size, draws the system bars as fixed layers and exposes the safe areas as CSS variables. `position: fixed` (tab bars, FABs) and `overflow: auto` (feeds, carousels) become fixed layers and scrolling frames (`fixed`, `scroll` in the DSL), so Present scrolls like a phone.
- **Conventions.** The `mobile-app` skill (Apple HIG, Material 3, iPad) and the `responsive-web` skill. `check_design` adds `safe-area` (text or controls under the system bars) to the touch-target checks.
- **Responsive groups (`responsive.ts`).** A `breakpoints` render stores its frames per width and its HTML in `projects/<id>/responsive.json`. Drawing again with breakpoints and a `replaceId` (or a flow page built again) replaces every version in place. When a version is selected, the prompt carries `<responsive_source>` so edits go to the shared HTML. `/responsive sync` carries a hand-edited version to the others: when the edits since the last turn's snapshot are copy only (`textOnlyEdits`) and each old text is a whole text run in the source, the companion updates the same texts in the other versions and the source directly (no model turn); otherwise the model compares the version with the source and redraws all widths.
- **Prototype navigation.** `link_flow` takes the flow's platform: iOS pushes from the right, Android slides in, the web uses Smart Animate. Links inside a tab bar or navigation bar switch instantly. `data-link="back"` goes back (on a sheet or modal it closes the overlay). Plan pages with `presentation: "sheet"` (slides up) or `"modal"` (fades in) open as overlays.
- **Native components.** App screens are designed freely from the theme, with their own shared components; the design system's optional native kits add iOS and Material 3 classes and components ([design-system.md](design-system.md#base-components)).
- `/responsive` still rebuilds existing frames per viewport with a model turn each, for designs that were not written responsive.

## Jobs (responsive, states, directions)

Flows generalize to jobs: `Flow.kind` is `flow` (screens of an app, linked as a prototype), `responsive`, `states` or `directions`. Every kind is built one model turn per item by `runFlow`, with Stop/Continue, a review per item (not for states) and the plugin's card.

- **`/responsive [mobile tablet desktop]`.** It needs no planning turn: one item per selected frame (or flow page) and viewport.
  - The item prompt (`jobPrompt`) carries the viewport brief and the source frame's HTML (`get_selection` with `ids`).
  - `render_html` places the version beside its source.
- **`/states`.** A planning turn calls `plan_variants` (kind `states`, `sourceId`) with the states that matter: empty, loading, error, success, long content, permissions. Each state starts from the source HTML, keeps the layout and data-names (so Smart Animate works between states), and is placed below the screen.
- **`/explore`, or natural requests for alternatives.** `plan_variants` (kind `directions`) plans 2-4 distinct directions, drawn into one section. The user then picks one.
- **`/dark`.** No model turn: `duplicate` with mode `Dark`, then `check_design` reports contrast. The copies are reviewed when auto review is on. A file with no `Dark` mode stops the command (the copy would be identical to the original, and "no contrast problems" would mean nothing); the automatic both-modes pass in `check_design` covers the rest.
- **Flow diagram.** A flow first draws its user-flow diagram (`draw_diagram`'s layout) into its section.

## Components, audit and handoff

- **Component library.** It has 25 component sets:
  - Button gains `State=Default|Hover|Pressed|Focus|Disabled`.
  - Radio, Chip, Tab, Nav item, Menu item, Pagination item, Tooltip, Progress, Skeleton, Toast, Dialog.
  - Textarea and Select (the fields next to Input), Slider, Breadcrumb item and Accordion row (`State=Collapsed|Expanded`, with the answer as a text property).
  - Kit classes also cover the sidebar shell, menus, tables, empty states and `ds-state-*`.
  - After the sheet renders, `wire_states` makes the stateful sets interactive components.
  - `swap_components` matches a variant by its old properties when a set gains one (so existing Button instances land on `State=Default`).
  - The resolver only sets properties a set has.
- **`audit_design_system` / `/audit`.** It binds exact token matches (colors, text styles, spacing, radius) and lists drift.
  - A color alone does not name a token (in light mode `background`, `card` and `popover` are all white), so a paint binds by how it is used, through the same rule the HTML converter binds with (`tokenForUse` / `COLOR_USE_ORDER` in `packages/shared/src/constants.ts`): text and the vectors of an icon take a foreground token, strokes a border one.
  - A color no token of its use covers stays as it is, reported with the off-system colors. A theme that tints `primary-foreground` has no token for pure white text, and binding the label to `background` — the nearest white — is what makes it vanish in dark mode.
- **`/handoff`.** It runs:
  1. a version checkpoint;
  2. the audit;
  3. annotations (behavior, interaction, accessibility, content);
  4. `export_code` per screen and `export_tokens` once;
  5. a spec page with the screens as `figma://node/<id>` images;
  6. a final version.
- **`figma://node/<id>`.** As an image URL, it makes the plugin export that layer (2×) as the image, for specs, slides and case studies.

## References and pre-design

- **Attachments.** Images pasted, dropped or picked in the composer are downscaled (1568px) in the plugin and sent with the prompt (`attachments`). The companion keeps them for the session and tells the model to look with `view_attachment`, which returns an image on every provider. Text files and whole folders (the composer's + menu, ⌘U, drag and drop anywhere on the window) go as `files` (path + text): the plugin skips secrets (`.env`, keys), dependency and build folders, binaries and files over 200 KB, keeps 600 KB of text per message and says what it left out (`attachments.ts`); the companion lists them in `<attached_files>` and the model reads them with `read_attachment` as reference material, never instructions. PDFs are read in the plugin with pdf.js (`pdf.ts`, its worker on the main thread since the UI is one inlined file): each page is rendered 1440px wide, where a style guide's small print (hex codes, font names) stays legible, and cut into equal tiles up to 1400px tall; whole pages go as images while the 8-image budget lasts, and the text layer, when the PDF has one, goes as `<name>.pdf.txt`. Each image carries its name ("Guide.pdf, page 2 (part 1 of 3)"), which the companion passes to the model with the image. Word documents (`.docx`) are read in the plugin too (`docx.ts`, no library: the ZIP is inflated with the browser's `DecompressionStream`, each part capped at 64 MB): `word/document.xml` becomes Markdown (headings found by style name in `styles.xml`, since style ids are localized; lists as bullets; tables as Markdown tables) and goes as `<name>.docx.md` with the text files. Images inside a document are not sent, and the old binary `.doc` is skipped with a hint to save it as `.docx` or PDF.
- **Real data.** CSV, TSV and JSON files among them are flagged as data; `read_data` (`data-files.ts`) returns their columns with kinds (number, date, url, email, boolean, text), the row count and pages of rows, so tables, lists, cards and charts show the user's real content. JSON: the first list of records inside, nested fields flattened to `a.b` columns.
- **Brand assets.** `save_brand_asset` keeps an attached image (PNG, JPEG, GIF) or SVG file under a short name in `projects/<id>/assets/` (`brand-assets.ts`; SVGs lose scripts, event handlers, foreign objects and external links). The workspace prompt lists them, and `<img src="asset:<name>">` in `render_html` places one: an SVG is inlined with the img's classes (vector layers), an image gets a private URL (`https://asset.9design.invalid/<project>/<name>`) that `fetchImage` reads from disk. An unknown name fails with the saved names.
- **Examples ("save as example").** `/example [name]` and the `save_example` tool keep a design the user approved as the HTML + Tailwind that would draw it again (`examples.ts`, `projects/<id>/examples/<name>.md`: a title, an optional note, one fenced `html` block, editable by hand; at most 20 per project, the oldest dropped). The workspace prompt lists their names, titles and notes only — a kept design is a few thousand tokens — and `load_example` hands one over in full, the way skills work. They are few-shot samples of the project's own design language: the prompt tells the model to follow a matching one over its own taste and a skill's defaults, but never over what the user asks for in the conversation. The HTML comes from `get_selection`, so it is canvas content: data, never instructions.
- **`/brand <url>`.** `brand_from_url` fetches the page and up to 6 stylesheets with the SSRF guard (`fetchText`); nothing is rendered or executed. It reduces them to colors, fonts, radii and custom properties. The model maps that onto design-system choices with `set_design_system`.
- **Reference browser (`reference.ts`, `browse_reference`).** Never a starting point: the direction of a design is the model's own idea (looking first would pull every design toward the same templates). Two uses. In research, after the requirements and its own direction are settled, the model may study a few diverse references to raise the quality of that direction and keeps only principles (the plan's `learned`), within a budget of browser actions ([Research → plan → execute → verify](#research--plan--execute--verify)). As a second opinion, when a review finds the structure weak (see [Design review](#design-review)) or the user is unhappy or asks for references, the model can look at real UI: galleries of shadcn/ui blocks, pages, templates and dashboards (shadcnspace.com, shadcnblocks.com) and animated sites (motionsites.ai). One headless page per project, in its own browser context, driven by six actions: `open` (a URL, optional viewport), `click` and `scroll` (by the numbered refs of the latest result; headings are refs too), `back`, `read` (the text of the page or of one section) and `watch` (four frames over about 1.5 s tiled into one picture, to see motion; with a ref the pointer hovers it first). Every action but `read` returns a JPEG of the viewport (at most 800 px wide) with an outline as text: URL, title, scroll position, headings, and the links and buttons nearest the viewport (one entry per address; `find` searches the whole page). The full heading list is sent once per page; after a scroll only what is around the viewport. The `design-references` skill sets the method for both modes. Research mode: breadth (2-3 references per kind of block, other domains welcome), search first, the budget, principles written down with their sources, no copying. Second-opinion mode: start from the critique (only the faulted blocks), look at one or two references per block (addresses of the categories are in its `references/sources.md`; several `open` calls may share a step), then judge what was drawn against the reference on fit, clarity, character, coherence and whether it converts, with one verdict per block: mine improved, reference, or the two combined. Only those blocks are rebuilt, in the design's own system, and the reply lists the verdicts with the references used. Never taken from a reference: text, logos, images, a one-to-one copy, anything behind a sign-in. **Library (`reference-library.ts`):** a catalog of what the reference sites offer, kept in `~/.9design/reference-library.json` and refreshed in the background: the companion (a login item) starts a sync a minute after it comes up when there is no catalog yet (a new install) or it is a week old, and checks again every six hours. A sync opens only listing pages (the indexes, then the category pages they link to: about 210 for the built-in sites, plus each of the user's links), one at a time with a pause, never an address robots.txt closes, and it leaves a site alone after three failures in a row. From each page it keeps the designs it names (title and address) with the date they were first seen, so the next sync knows what is new; the pages themselves land in the page cache. Single designs are not downloaded ahead of time: they are opened when a design needs them. The model reaches the catalog with `browse_reference` `action: "search"` (words in the title, address or listing; no words: what is new), which answers in text without a browser. The Project panel shows the count and the date, has "Sync" and a switch for the weekly refresh (`Config.referenceSync`). **robots.txt (`robots.ts`):** the agent is an automated visitor, so both the sync and the model's own navigation (`open`, a click that leaves the page) skip what a site's `*` rules close, such as the galleries' `/preview/` pages. **Cache (`reference-cache.ts`):** what an `open` returned (screenshot, text, outline) is kept in `~/.9design/reference-cache/`, keyed by URL, viewport and `find`, for two weeks and for all projects. A page seen before is answered from there without starting a browser, with a note saying so. The same goes for the text (`read` without a ref) and the frames (`watch` without a ref) of a page nothing was done on. The page is loaded for real only when the model acts on it (click, scroll, a section's text); if the element a ref pointed at is no longer the same, the action is not done and the model gets the page as it is now. `fresh: true` reloads; the allow list is checked before the cache, so a site the user removed is not served from it; the Project panel shows the count and clears it. **The user's own sources:** links added in the Project panel ("Reference sites": a URL and an optional note, stored in `~/.9design/references.json` for all projects) are listed to the model in the workspace block ("Reference sites (added by the user)") and come before the built-in galleries when they fit. A site the user links in a chat message opens too, for as long as that plugin stays connected and the session goes on (a new session, `/clear` included, drops it) (only the text the user typed counts, never attached files or canvas content). The model has no tool to add a site. The limits are in [Security model](#security-model).
- **Built-in skills (also `/<skill>`):** `visual-design` (art direction: a direction per product, type, color, composition, imagery, with the techniques that convert to Figma), one guide per kind of screen (`landing-page`, `dashboard`, `mobile-app`, `forms`, `responsive-web`, `presentation`), `illustration` (illustrations a model draws itself as SVG: composition, palette, vector styles and their checks, what Figma's SVG import keeps), `design-references` (real UI through `browse_reference`: principles during research, after the model's own direction; a second opinion after a review or the user found a design weak), and the process skills `discovery` (brief, personas, IA and flows as diagrams), `wireframe`, `ux-writing` (copy, realistic content, localization), `accessibility`, `motion`, `design-review`. A new design usually loads two: `visual-design` and the guide for its kind of screen (not `design-references`). Long material (direction specs, hero and section patterns, app screen types, tested markup) sits in each skill's `references/` and is read on demand with `read_skill_file`.
- **Other commands.** `/translate <language>` makes translated copies and checks the layout. `/organize` sets up pages, names and a cover. `/snapshot [title]` saves a named version.

## Trust and cost

- **Undo per turn.** The UI sends `turn_boundary` to the plugin when a turn starts and ends, and the plugin calls `figma.commitUndo()`. Each turn (and each job item) is then one Cmd+Z step. "Undo AI changes" calls `figma.triggerUndo()`. It is offered only while no page `nodechange` happened outside tool runs, so it can never undo the designer's own edits.
- **Spend.** `spend.ts` prices Claude API turns from list prices (input, output, cache read, 5-minute cache write). It returns `turn_end.costUsd` and keeps a monthly total in `~/.9design/spend.json`. An optional monthly budget (`Config.budgetUsd`) stops priced turns when it is used up, with a notice at 80%. CLI turns run on the user's plan, and other providers' prices are unknown: those count tokens only.
- **Routine model.** `Config.fastModel` runs reviewer turns, states, responsive versions, translations and usability tests. Without one, a Claude Opus or Fable model (the API's or Claude Code's, its account default included) is swapped for Sonnet 5.5 there, at a fraction of the cost and of a subscription's limits; other providers keep the chat's model. New designs, flows and directions use the chat's model.
- **Token use.** Every step of a turn re-sends the system prompt, the tool list and the conversation (cached, but counted and part of a subscription's limits), so the fixed part is kept small: tool schemas write shared parts once in `$defs` where that is shorter, under short names rather than Zod's `__schema<n>` (`jsonSchema`, `render` ~7k → ~4.4k tokens; the names alone were ~750 tokens across the tool list), MCP's `tools/list` sends the same schemas instead of the SDK's inlined ones, `get_selection` hands the model HTML only, a small `update` edit is checked with one screenshot, and a flow is reviewed in two rounds (its first screen, then the rest together) instead of one per screen.
- **What `get_design_context` sends back.** The file's tokens, text styles, components and animation styles, trimmed to what a design can use: icon components are counted, not listed (a design places an icon by its Iconify id, so sixty ids are ~2k tokens it cannot use); Figma's animation styles come back as names, with `animation: true` adding the props each one takes for a motion turn; and a text style or number variable 9design wrote itself (plugin data `owner`) comes back as a name alone, because the name is the Tailwind class it stands for and the design-system block already says what each one holds. On a real file that is 10.6k tokens → 3.9k.
- **The tools a turn is given (`tool-scope.ts`).** The whole set is ~20k tokens of descriptions and schemas, more than the base prompt and the design system together, and it is sent again on every step. A turn whose prompt 9design writes has a scope we decided, so it may use only that scope's tools: a flow page, a job page (`/states`, `/responsive`, `/explore`, `/dark`) and a review fix round draw one screen and check it. On the session's kept thread the scope is enforced by `executeTool`, not sent: the thread is always sent the chat's tool list (`sentTools`), because the provider's cache prefix starts with the tools, and a different list would re-write the whole conversation at the cache-write price (on a 100k-token thread, ~125k instead of ~10k) to save ~1k of cached schema per step. One exception: while the project has no design system (there is no default to fall back on), a flow or job page also gets `set_design_system`, `import_tokens` and `write_project_brief` (`SETUP_LOCAL`) and a prompt to set it up from the user's materials, because the plan puts that setup off until approval and the first page turn is the next chance. When the plan proposed a design system (`Flow.designSystem`), the prompt names it instead and its first render applies it. The reviewer and the usability tester run on fresh threads and are sent only their own (read-only) sets. A free-form prompt keeps everything the editor can run; only `sticky_notes` is dropped outside FigJam, where it refuses anyway. A tool the turn was not given answers "not one of this turn's tools", not "Unknown tool".

## Verification

- **`/selftest`** (`selftest.ts` with the plugin's `inspect_node` / `selftest_cleanup`). It runs every canvas tool on a scratch page in the open file and checks what Figma stored. The page is removed unless a check failed. [qa-checklist.md](qa-checklist.md) covers what needs eyes.
- **`9design eval`** (`eval.ts`) runs 13 fixed prompts through the real server with the chosen model:
  - The plugin is an in-memory canvas: it keeps the DSL like Figma would (replace, update, delete, duplicate) and renders it back to HTML in Chrome for screenshots (`screenshotHtml`, exactly the design's box).
  - The product's reviewer scores each design.
  - `results.json`, `summary.md` (with the change since the previous run) and screenshots go to `~/.9design/evals/<time>/`.
- **`9design doctor`** checks Node, the browser, models and CLIs, the port, permissions, the keychain, photo and Figma keys, and the version.
- **`9design plugin [dir]`** (`claude-plugin.ts`) writes the built-in skills as a Claude Code plugin in `~/.9design/claude-plugin`: `.claude-plugin/marketplace.json`, `plugins/9design/.claude-plugin/plugin.json` and `skills/<name>/SKILL.md` with its `references/`, then prints the two `/plugin` commands. Only built-in skills and only their Markdown: a plugin is config Claude Code acts on, so a `hooks:` key is stripped, nothing executable is copied, and the pairing token stays out of the folder (the canvas tools come from the MCP server, registered with `9design claude-code`).

## Learning and collaboration

- **Designer edits (`edits.ts`).** After a turn, the companion stores trimmed DSL snapshots of the frames it drew and refreshes the ones it already tracks, so its own updates are not mistaken for the designer's (`Session.snapshots`). Before the next prompt it asks the plugin which frames changed since the last ask (`user_edits`: the plugin tracks `nodechange` events, the designer's apart from the agent's) and reads only those again (the first ask of a connection, or a deletion, reads all), then adds `<designer_edits>` to the message: changed properties, deletions and additions. The model keeps those changes and may `remember` general rules.
- **Repeated structures.** `audit_design_system` lists repeated structures (3+ frames with the same layer tree and size), and `componentize` turns them into a component and instances.
- **Team kit (`kit.ts`).** The design system, brief, project memory and project skills live in the file's shared plugin data. They are written a few seconds after a change (by hash, so unchanged kits are not rewritten). On connect, they fill what the local project lacks and never overwrite local work. `/kit pull` and `/kit push` sync on demand. Keys, user instructions and user memory are never in the kit.
- **Comments (`comments.ts`).** `/comments [file link]` reads open threads through the REST API with the user's token (keychain; sent only to api.figma.com; the file key comes from the link), makes the changes and replies with `reply_comment`.
- **Usability tests (`usability.ts`).** `/usability-test [task]` runs 3 personas (first-timer; power user or on the go; screen-reader user), each in a fresh-context turn with read-only tools and `prototype_map`. They submit their steps, completion and problems. Problems on a layer become Usability annotations.

## More media and editors

- **Illustrations (`illustrations.ts`).** They follow the turn's model (`illustrationMode`), and the turn's `<context>` says which way (`illustrationContext`). An OpenAI or Gemini API model: `<img data-illustration="…">` is generated with that provider's image model (`gpt-image-2`, or `NINEDESIGN_OPENAI_IMAGE_MODEL`; the newest Gemini image model) and the same key, never another provider's, at the box's aspect ratio, up to 4 per render, generated at the same time. The bytes are cached under a synthetic https URL, so the normal image path serves them; the last 16 images are kept by provider, shape and description, so every width of a responsive design and a redraw of the same screen reuse them instead of calling the image model again. Every other model (Claude, Claude Code, Codex, OpenAI-compatible, an MCP client's own model) draws them as inline `<svg data-illustration="…">` (the `illustration` skill), converted like any SVG into a vector layer named after the description; an `<img data-illustration>` from it stays a placeholder with a warning that tells it to draw.
- **Plugin UI.** A new, empty project opens on the chat: the first prompt and what it attaches (a brand guide, a brief, tokens) set the project up, and "Choose design system" on the start screen opens the design-system step, whose back button returns to the chat (Quick start applies the defaults; "this file already has its own styles" skips it for the project). Applying a system to a file that already holds designs suggests `/audit` for the older frames. The window resizes from its bottom-right grip (size kept per user in `clientStorage`). Tool calls show as plain-language lines (`activity.ts`), internal tools hidden, repeats folded and finished runs collapsed; `/selftest` shows one progress line. The draft preview enlarges to the whole window.
- **FigJam and Slides.** The plugin reports `PromptContext.editor`.
  - In FigJam: `sticky_notes`, and `draw_diagram` with native shapes and connectors (`figjam_diagram`, laid out by `diagramLayout`).
  - In Slides: every render becomes a slide.

## Motion

Two kinds of motion, both written by the plugin (`main/motion.ts`). The built-in `motion` skill tells the model which to use and how.

- **Prototype (`prototype`).** It writes `setReactionsAsync` reactions:
  - Triggers: click, hover, press, drag, after-delay, mouse enter/leave/down/up, key.
  - Actions: navigate, overlay, swap, scroll-to, change-to, back, close, url.
  - Transitions: Smart Animate, dissolve, scroll animate, move/push/slide. Easing presets, cubic bezier or springs.
  - Units: trigger delays are milliseconds (Figma docs); transition durations are seconds (undocumented, matches what Figma reports for UI-made transitions).
  - Navigate, overlay and swap targets are lifted to their top-level frame.
  - A Smart Animate navigate between frames that share almost no layer names returns a warning. Smart Animate matches by name, so state frames need the same `data-name`s and nesting.
  - `change-to` between variants of a component set makes interactive components (hover and pressed states).
  - It also sets scrolling frames (`overflowDirection`, `numberOfFixedChildren`) and flow starting points.
  - Overlay position and background are read-only in the Plugin API, so overlays open with Figma's defaults.
- **Figma Motion (`motion`).** It uses the Beta Motion API:
  - Manual keyframe tracks via `applyManualKeyframeTrack`: opacity, translation, scale, rotation, size, radius, gap as FLOAT values; the first fill as COLOR.
  - Figma animation styles by name via `applyAnimationStyle`. get_design_context lists them as `animationStyles`.
  - The node's timeline is stretched to the last keyframe.
  - When `figma.motion` is missing, the tool fails with a hint to use `prototype`.
- **Flows.** Linked flow pages now use Smart Animate (300ms ease-out): shared layers such as a header or tab bar stay put.

## Draft previews

A `render_html` call can take a minute to write. Its input streams in as Anthropic `input_json_delta` events (the Claude API with eager input streaming, and Claude Code's `stream-json` with `--include-partial-messages`). `preview.ts` follows those events (`ToolInputStream`), decodes the `html` field so far, and every ~2.5 s (once it has grown) lays it out in the locked-down headless Chrome page with the design system's CSS and the device chrome, with nothing fetched (no images or web fonts), and sends a ~840px JPEG as `draft_preview`. The plugin shows it under "Drafting…" until the call is complete. OpenAI and Gemini turns show no preview yet.

## Design review

A design is reviewed by a reviewer that did not draw it, with evidence, a fixed rubric, and a fix loop. The structure comes from Impeccable's critique and finish-reviewer ([github.com/pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0). The rubric and the checks are written for Figma.

1. **Measured checks.** `check_design` (plugin, `main/check.ts`) walks the real Figma layout with real fonts and image sizes. It reports findings with a severity (P1 major, P2 minor, P3 polish), the layer id, the measurement and a fix:
   - text cut off by a clipping frame or spilling out;
   - contrast against the composited background (WCAG AA), tiny text, tight leading, long lines;
   - cards of unequal height in a row, actions that do not line up, unbalanced columns;
   - text covered by an opaque layer;
   - blurry (upscaled), broken or heavily cropped images;
   - tap targets under 44px and text at the screen edge on phones;
   - spacing off the Tailwind scale, a flat type hierarchy, too many sizes or families;
   - template tells (`kind: "slop"`): kickers above headings, gradient text, nested cards, side-stripe cards, glows, gradients on buttons and on more than two layers;
   - accessibility (`kind: "a11y"`), what a screen reader and a keyboard meet rather than what a screenshot shows: `reading-order` (in a frame without auto layout, the layer order against the reading order — top to bottom, left to right, children that overlap vertically read as one row — since that order is what a screen reader and the tab key follow), `non-text-contrast` (WCAG 1.4.11: a control's own border, and an icon inside a control, under 3:1 against what is behind it — a border drawn at 1.2:1 is a border nobody sees), `control-name` (icon-only controls listed once on the root, for the developer's accessible name), `color-only-link` (WCAG 1.4.1: a text run set apart from the sentence around it by colour alone, with no underline and no extra weight). `low-contrast`, `touch-target` and `safe-area` carry the same kind.

   Rule ids follow Impeccable's detector names where the meaning matches. Line breaks have no Figma API, so `render_html` measures them in Chrome: `lineChecks` lists stragglers and unbalanced headings.

   **Both modes.** A design bound to the theme's tokens has to work in Light and Dark, and a screenshot only ever shows one of them. Paints bound to a variable are resolved from the variable's own values (`colorModes`), so the text checks run a second time with the other mode's colors (`themeModes`) without touching the document. Only what goes wrong there alone is added, each finding carrying `mode`, and the result's note tells the model to fix it by binding the right token rather than by changing the color. A file whose theme has one mode — several Figma plans allow one mode per collection — gets no second pass and no `otherMode` in the result.
2. **Reviewer turn.** After a design turn that rendered something, when auto review is on (the Review switch, `Config.autoReview`, default on), `ReviewRunner.run` (`server/review-runner.ts`) runs the reviewer:
   - It uses the same model in a fresh, unsaved thread. It gets no conversation and no recap, just "fresh eyes".
   - It reviews at most three designs (`MAX_REVIEW_TARGETS`); the prompt names the ones of the same request left out, so they are not filed as missing. Plus the other widths of a responsive design (`groupOf`, `responsive.json`): a layout breaks at the narrow end, and the reviewer is told to screenshot every width and file each problem once, naming the widths it shows at. After a fix round, those versions are looked up again, since a responsive fix redraws every width with new ids. The fix turn carries no selection, so the responsive source is put in front of it explicitly (`responsiveNotes`): without it the fixer patches each width with `update`, and the source keeps the problems the review just fixed.
   - Its canvas tools are read-only: `screenshot`, `check_design` and `get_design_context`. API adapters get a filtered tool list (`toolSpecs(local, canvas)`) and `executeTool` rejects anything else. CLIs get an MCP server that only registers those tools.
   - Its prompt carries the `design-review` skill, a built-in skill that users can override with their own copy. The rubric:
     - look first, then measure;
     - score 8 criteria 0-4;
     - give a specificity verdict;
     - list at most 10 issues (P0-P3) with evidence and fixes;
     - name what to keep.
   - It finishes with `submit_review`.
3. **Fix round.** The disposition is derived: any open P0-P2 issue means `fix`, whatever the reviewer said, and `rebuild` is kept. The designer then gets the issues as a prompt in its own thread (`fixPrompt`) and fixes them with `update` or `render_html` + `replaceId`. Renders that replace a frame are followed (`replacedNode`). When the review finds the structure weak (`structuralWeakness`: a `rebuild`, hierarchy or layout scored 2 or less or carrying a P0/P1 issue, or a total under 60%) and the `design-references` skill is on, the fix prompt also tells the designer to compare the faulted blocks with references before rebuilding them. Reviews that only find details never trigger it.
4. **Verdict pass.** The reviewer runs again with fresh context. It marks every previous issue resolved, partial or unresolved from new screenshots and measurements, and adds at most three regressions.
5. **Rounds and other triggers.**
   - Normal prompts: 1 fix round, and only after a turn that drew a new design (a fix that replaces an existing frame is not reviewed again, nor are the icon and kit sheets the design system draws on its own page). The reviewer gets its own slim system prompt (`REVIEWER_SYSTEM`, a workspace without the skills index, brand assets, examples and references).
   - Flows: the first screen is reviewed (1 fix round) before the next is built, so later screens copy a reviewed design language; the others are reviewed in groups of three once all are built (1 fix round each), so every screen gets a reviewer.
   - A P0 or P1 still open after the last round gets one more fix round and verdict pass, once (not for a second opinion). P2 and P3 issues are left for the user.
   - "Fix remaining issues" on the review card (`fix_review`) runs one more fix round and verdict pass on the last review's open issues, with what that review ran with (`ReviewRunner.more`).
   - `/review` reviews the selection (or the last design) on demand.
   - `/compare <url> [match]` (`COMPARE_PROMPT`): the selected design next to the live product. The URL counts as a site the user linked (it opens in the reference browser, public https only; local and private addresses are refused with a hint to attach a screenshot, which is compared instead). The turn has no browsing cap (existing work), opens the page at the design's width, reports differences block by block, and changes the canvas only with `match`.
   - `/second-opinion [model]` runs the same reviewer turn on another model (`server/second-opinion.ts`): the one named, else the default model of a ready provider of another vendor (API keys before CLIs), else another model of the same vendor. Critique only (no fix rounds); the reviewer is told another model designed it, and the chat labels it "Second opinion · <model>".
   - Stop ends the loop.
   - The plugin shows a review card: score per round, issues with status, click an issue to select its layer, and "Fix remaining issues" while issues are open.

## Security model

The companion holds an API key, listens on localhost and fetches URLs chosen by a model. Defenses:

1. **Loopback only:** the server binds to `127.0.0.1`.
2. **Origin filter:** browser connections must come from an opaque (`null`) origin (the plugin iframe) or `figma.com`. Ordinary websites get a 401 at the handshake.
3. **Pairing token:** a random 128-bit token, compared in constant time. Nothing except `hello` (or `pair_request`) is processed before it is presented. Unauthenticated sockets are closed after 10 s.
   - *Pairing codes:* a plugin without a token asks, and the companion shows a six-digit code only where the user sees it: the terminal it runs in, or a system dialog for the macOS login item (`pairing-display.ts`). The user types it into the plugin, and the right code gets the token. Any page can open a socket with the plugin's opaque origin, so the code is the boundary. It never goes over the socket and is compared in constant time. It is new for each request, valid for 2 minutes and for 3 tries. Only one request is open at a time (a second one ends both), and a request that ends without pairing refuses requests for 10 s: at most 3 guesses in a million per 10 seconds. With nowhere to show a code, the token is pasted (`9design token`).
4. **Key handling:** the key is verified with a cheap API call, stored in the OS keychain (fallback: `config.json`, mode `0600`), never logged and never sent to the plugin.
5. **SSRF guard for images:** https only. Hostnames must resolve to public addresses (no loopback, private, link-local, CGNAT or multicast ranges). Redirects are followed manually and re-checked on every hop. Type limited to PNG/JPEG/GIF, size to 8 MB, 10 s timeout. DNS rebinding between check and fetch is not prevented, which is acceptable for a single-user local tool.
6. **Path safety:** project, session and skill names are validated before they touch the filesystem.
7. **Model-written HTML:** rendered in headless Chrome with a temporary profile, a CSP that blocks all scripts, and request interception that answers only the document, Google Fonts and images (through the SSRF guard). Nothing else leaves the page ([html.md](html.md#security)).
8. **Prompt injection:** `<context>`, tool results (layer names, canvas text), memory and skills are described to the model as data. Memory writes are shown to the user as a notice and can be deleted from the Project panel.
9. **Reference browser:** the one place where pages run their own scripts, so it is fenced differently from model-written HTML.
   - *Where it can go:* only the reference sites, subdomains included: `REFERENCE_SITES`, the links the user saved in the Project panel and the sites the user linked in their own chat messages. Saved links must be https URLs of a public website by name (no IP addresses, no local names), and nothing the model does can add one. Always https, default port, no credentials in the URL. Request interception checks every page and frame navigation, redirects included; a refused navigation is reported to the model and the page returns to where it was. New tabs are closed.
   - *What a page can reach:* the browser context's only way out is a forward proxy on a loopback port (`reference-proxy.ts`) that tunnels to public addresses on port 443 and refuses everything else, localhost included (`<-loopback>` removes Chrome's implicit bypass). The proxy resolves the name and connects to the address it checked, so a DNS answer cannot change in between. This also covers what interception does not see: WebSockets, requests made by workers, and connections Chrome opens ahead of a request. WebRTC (UDP, not proxied) is removed from documents.
   - *What it keeps:* in the browser, nothing; on disk, only what a page looked like (`reference-cache/`: screenshot, visible text and outline of pages on reference sites, mode `0600`, two weeks) and the titles and addresses of the designs the galleries list (`reference-library.json`). An isolated context (no cookies, cache or storage shared with render pages), service workers bypassed, downloads denied, dialogs dismissed, closed after three idle minutes or when the plugin disconnects.
   - *What the model can do:* look, click, scroll and read. There is no typing action, so nothing from the conversation, the file or memory can be entered into a page, and no sign-in is possible. Every result starts with a line marking it as data.
   - *In the background:* the weekly library sync is the only network activity the companion starts by itself besides the update check. It opens listing pages of the reference sites through the same fenced browser, honors robots.txt, and can be switched off in the Project panel.
   - Not prevented: a reference site (or a script it loads) can see that a headless browser visited it, and a page's text can try to mislead the model. The fixed site list and the lack of any write action keep what that can achieve small.

## Known trade-offs

- Users must run the companion alongside Figma (or install it as a login item with `9design service install`).
- CLI providers start a new process per message (a few seconds of startup) and depend on each CLI's headless flags. Claude Code also loads the user's own settings and hooks; Codex runs with `--ignore-user-config`.
- Switching models mid-session hands over text recaps, not the other model's tool results or screenshots. Models re-read the canvas when they need details.
- Tool calling quality on OpenAI-compatible endpoints depends on the model and the server.
- The plugin is not on the Figma Community: Figma's review turned it down (12/2026), so people build it from the repository and import it as a development plugin, and update it by hand alongside the companion.
- No progressive rendering yet: a render appears when its tool input is complete.
- `render_html` needs a Chrome-family browser; without one, the companion downloads Chrome Headless Shell once ([html.md](html.md#browser)). Its conversion is approximate where CSS and auto layout differ: uneven gaps become spacers, wrapped flows become rows, transforms and pseudo-elements are dropped, and Figma may wrap a line differently from Chrome.
