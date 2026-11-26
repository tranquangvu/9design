# Architecture

## Goals and constraints

- **Draw real Figma layers.** Figma's REST API cannot create or edit canvas nodes, so all writes happen inside a Figma plugin through the Plugin API.
- **Bring your own key.** Users enter their own LLM key. There is no hosted 9design backend.
- **Local, Claude Code-style state.** Per-project briefs, memory, skills and sessions are files on the user's machine, which a plugin sandbox cannot write by itself.

Those three constraints lead to two processes: a thin **plugin** inside Figma and a **companion** on the user's machine.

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
      App.tsx         pairing, API key, chat, commands
      ProjectPanel    brief, instructions, memory, skills
      connection.ts   WebSocket client
         ▲ ws://localhost:7777
         ▼
Companion (apps/companion, Node)
      server.ts       auth, commands, workspace, tool round-trips
      agent.ts        streaming tool-use loop (@anthropic-ai/sdk)
      localTools.ts   load_skill, remember, write_project_brief
      assets.ts       Iconify icons, images (SSRF-guarded)
      prompt.ts       system prompt, /init and /compact prompts
      skills.ts memory.ts sessions.ts config.ts secrets.ts service.ts
         │ HTTPS
         ▼
api.anthropic.com · api.iconify.design · image hosts
```

**Why the UI owns the socket.** Only the iframe has network access, and only the main thread can touch the document. So the UI is a relay: it receives `tool_call`, validates the input with the shared Zod schema, forwards it with any downloaded assets to the main thread, and sends the result back.

**Why the companion downloads assets.** The sandbox has no network. Fetching in the companion also keeps the plugin's `networkAccess` down to `localhost:7777`, which matters for Figma Community review.

## Tools

| Tool | Runs in | Purpose |
| --- | --- | --- |
| `render` | plugin | Create a design from flat DSL, or replace a node in place (`replaceId`) |
| `update` | plugin | Change properties of existing nodes, delete nodes |
| `get_selection` | plugin | Selected subtree as DSL (Figma ids, `$token` colors, instances) |
| `screenshot` | plugin | PNG of a node (≤ 1568 px long edge) for visual self-review |
| `get_design_context` | plugin | Color variables, paint styles, text styles, components with properties |
| `get_page_overview` | plugin | Pages and their top-level frames |
| `load_skill` | companion | Load a skill's full instructions |
| `remember` | companion | Append to user or project memory |
| `write_project_brief` | companion | Write `PROJECT.md`. Only offered during `/init` |

## A turn, end to end

1. The user submits a prompt. The UI sends `prompt` with the current file, page and selection.
2. If the text is a command (`/init`, `/compact`, `/remember …`) the companion handles it (see below). Otherwise it loads or creates the session, builds the system prompt and appends a user message: a `<context>` block followed by the prompt text.
3. `runTurn` streams `client.beta.messages.stream(...)`. Text deltas go to the UI as `text_delta`.
4. For each tool call, the companion validates the input with Zod. Local tools run in place. Canvas tools first get their assets resolved (icons and images downloaded), then go to the plugin as `tool_call`. The plugin replies with `tool_result`. Screenshots become image blocks.
5. The loop repeats (max 20 steps) until the model ends its turn. The session is saved, then `turn_end` reports token usage.

The system prompt steers the model toward this order: read selection/context → load a matching skill → `render`/`update` → `screenshot` → at most two corrections → short summary.

## Commands

| Command | Implementation |
| --- | --- |
| `/init` | A normal model turn with `INIT_PROMPT` and the extra `write_project_brief` tool. The model calls `get_page_overview`, `get_design_context` and screenshots, then writes the brief. |
| `/compact` | `summarizeSession` (no tools, low effort) turns the transcript into a summary. A **new** session starts with that summary as its first user message. The old session is left untouched. |
| `/remember <text>` | Appends to project memory directly. No model call. |
| `/clear`, `/help` | Handled in the UI. |

## Model and API settings

| Setting | Value | Why |
| --- | --- | --- |
| Model | `claude-opus-5-5` (configurable) | Best design quality per cost. Users pay, so it's configurable. |
| Thinking | `adaptive` | Thinking is always on for this model. Depth is controlled with `effort`. |
| Effort | `high` (configurable). `/compact` uses `low` | Design plus self-review is agentic work. Summarizing is not. |
| `max_tokens` | 64000 (streaming) | Large render calls shouldn't truncate. |
| Fallbacks | `fallbacks: "default"` + beta `server-side-fallback-2026-07-01` | On a policy decline, the API retries on a default fallback model instead of failing the turn. |
| Tool streaming | `eager_input_streaming: true` | Big render inputs stream without server buffering. Inputs are validated client-side with Zod. |

## Context and caching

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
- The transcript is append-only and stored verbatim, including thinking blocks. Long sessions are shortened with `/compact` (new session), never by editing history.
- The canvas is the source of truth. Before editing, the model re-reads the current state with `get_selection` instead of trusting old render inputs.

## Security model

The companion holds an API key, listens on localhost and fetches URLs chosen by a model. Defenses:

1. **Loopback only:** the server binds to `127.0.0.1`.
2. **Origin filter:** browser connections must come from an opaque (`null`) origin (the plugin iframe) or `figma.com`. Ordinary websites get a 401 at the handshake.
3. **Pairing token:** a random 128-bit token, compared in constant time. Nothing except `hello` is processed before it is presented. Unauthenticated sockets are closed after 10 s.
4. **Key handling:** the key is verified with a cheap API call, stored in the OS keychain (fallback: `config.json`, mode `0600`), never logged and never sent to the plugin.
5. **SSRF guard for images:** https only. Hostnames must resolve to public addresses (no loopback, private, link-local, CGNAT or multicast ranges). Redirects are followed manually and re-checked on every hop. Type limited to PNG/JPEG/GIF, size to 8 MB, 10 s timeout. DNS rebinding between check and fetch is not prevented, which is acceptable for a single-user local tool.
6. **Path safety:** project, session and skill names are validated before they touch the filesystem.
7. **Prompt injection:** `<context>`, tool results (layer names, canvas text), memory and skills are described to the model as data. Memory writes are shown to the user as a notice and can be deleted from the Project panel.

## Known trade-offs

- Users must run the companion alongside Figma (or install it as a login item with `9design service install`).
- `networkAccess.allowedDomains` lists `localhost:7777`. Figma's docs suggest this is allowed with a `reasoning`, but Community review has not been tried yet.
- No progressive rendering yet: a render appears when its tool input is complete.
