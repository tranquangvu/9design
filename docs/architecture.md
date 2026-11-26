# Architecture

## Goals and constraints

- **Draw real Figma layers.** Figma's REST API cannot create or edit canvas nodes, so all writes must happen inside a Figma plugin through the Plugin API.
- **Bring your own key.** Users enter their own LLM key. There is no hosted 9design backend.
- **Local, Claude Code-style state.** Per-project sessions, instructions and memory are stored as files on the user's machine, which a plugin sandbox cannot do by itself.

Those three constraints lead to two processes: a thin **plugin** inside Figma and a **companion** on the user's machine.

## Components

```
Figma
├── Plugin main thread (apps/plugin/src/main)       sandboxed JS with the figma.* API
│     render.ts     DSL → Figma nodes
│     serialize.ts  Figma nodes → DSL
│     tools.ts      render | get_selection | screenshot | get_design_context
│        ▲ figma.ui.postMessage
│        ▼
└── Plugin UI iframe (apps/plugin/src/ui)            normal browser context
      App.tsx         pairing, API key, chat
      connection.ts   WebSocket client to the companion
         ▲ ws://localhost:7777
         ▼
Companion (apps/companion, Node)
      server.ts     auth, connection state, tool round-trips
      agent.ts      streaming tool-use loop with @anthropic-ai/sdk
      prompt.ts     system prompt and per-turn context
      sessions.ts   ~/.9design/projects/<id>/sessions/*.json
      config.ts     ~/.9design/config.json
         │ HTTPS
         ▼
api.anthropic.com
```

**Why the UI owns the socket.** Only the iframe has network access. Only the main thread can touch the document. So the UI is a relay: it receives `tool_call`, validates the input with the shared Zod schema, forwards it to the main thread, and sends the result back as `tool_result`.

## A turn, end to end

1. The user submits a prompt. The UI sends `prompt` with the current file, page and selection as `context`.
2. The companion loads or creates the session, builds the system prompt (base + `INSTRUCTIONS.md` + `PROJECT.md`), and appends a user message: a `<context>` block followed by the prompt text.
3. `runTurn` streams `client.beta.messages.stream(...)`. Text deltas go to the UI as `text_delta`.
4. When the model calls a tool, the companion validates the input with Zod and sends `tool_call`. The plugin executes it on the canvas and replies with `tool_result`. Screenshots become image blocks in the tool result.
5. The loop repeats (max 16 steps) until the model ends its turn. The session is saved, then `turn_end` reports token usage.

Typical model behaviour, steered by the system prompt: `get_selection` / `get_design_context` → `render` → `screenshot` → at most two corrective `render(replaceId)` calls → short summary.

## Model and API settings

| Setting | Value | Why |
| --- | --- | --- |
| Model | `claude-opus-5-5` (configurable) | Best design quality per cost. Users pay, so it's configurable. |
| Thinking | `adaptive` | Thinking is always on for this model. Depth is controlled with `effort`. |
| Effort | `high` (configurable) | Design + self-review is agentic work. Lower it to save cost. |
| `max_tokens` | 64000 (streaming) | Large render calls shouldn't truncate. |
| Fallbacks | `fallbacks: "default"` + beta `server-side-fallback-2026-07-01` | On a policy decline, the API retries on a default fallback model instead of failing the turn. |
| Tool streaming | `eager_input_streaming: true` | Big render inputs stream without server buffering. Inputs are validated client-side with Zod. |

## Context and caching

Order of the request, from most to least stable:

```
tools (4 tool schemas)                    ┐
system: BASE_SYSTEM                       │ cached prefix (cache_control on the last system block)
system: INSTRUCTIONS.md, PROJECT.md       ┘
messages: session history                 ← cached incrementally (top-level cache_control)
messages: <context> + new prompt          ← volatile
```

- `BASE_SYSTEM` must stay byte-stable. Volatile data (selection, page) goes in the user message.
- The transcript is append-only and stored verbatim, including thinking blocks. Editing history would invalidate both the cache and thinking-block validation.
- The canvas is the source of truth. Old render inputs stay in history, but before editing, the model re-reads the current state with `get_selection` instead of trusting stale DSL.

## Security model

The companion holds an API key and listens on localhost, so any local web page could try to reach it. Defenses:

1. **Loopback only:** the server binds to `127.0.0.1`.
2. **Origin filter:** browser connections must come from an opaque (`null`) origin, the Figma plugin iframe, or `figma.com`. Ordinary websites get a 401 at the handshake.
3. **Pairing token:** a random 128-bit token in `~/.9design/config.json`, compared in constant time. Nothing except `hello` is processed before it is presented. An unauthenticated socket is closed after 10 s.
4. **Key handling:** the key is verified with a cheap API call, saved with mode `0600`, never logged and never sent back to the plugin.
5. **Path safety:** project and session ids must match `[A-Za-z0-9_-]{1,64}` before they touch the filesystem.
6. **Prompt injection:** the system prompt tells the model that `<context>` and tool results (layer names, canvas text) are data, not instructions.

## Known trade-offs

- Users must run the companion alongside Figma. Without it, the plugin shows a "waiting for companion" screen.
- `networkAccess` currently lists localhost under `devAllowedDomains`. Publishing to Figma Community requires confirming that Figma allows localhost domains for published plugins (see [roadmap](roadmap.md)).
- The API key is stored in a `0600` file, not the OS keychain (planned).
