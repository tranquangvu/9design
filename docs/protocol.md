# Plugin ⇄ companion protocol

JSON messages over a WebSocket at `ws://localhost:7777`. The plugin UI is the client. Types: [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts). Current `PROTOCOL_VERSION`: **4**. The same port also serves the [MCP endpoint](#mcp-endpoint).

## Handshake

```
plugin                               companion
  │── hello {token, projectId, protocol} ──►│  token checked in constant time
  │◄── hello_ok {hasApiKey, engine, …} ─────│  or auth_error + close (4003/4004/4005)
```

Any other message sent before a successful `hello` gets `auth_error` and the socket is closed. A socket that hasn't authenticated within 10 s is closed with code 4001.

| Close code | Meaning |
| --- | --- |
| 4001 | Auth timeout |
| 4003 | Missing or invalid token |
| 4004 | Protocol version mismatch |
| 4005 | Invalid project id |

## Plugin → companion

| Message | Fields | Notes |
| --- | --- | --- |
| `hello` | `token`, `projectId`, `protocol` | Must be first |
| `set_api_key` | `key` | Verified against the API, then stored. Replies `api_key_saved` or `error` |
| `prompt` | `sessionId \| null`, `text`, `context` | `null` starts a new session. Text starting with `/` is a command (`/init`, `/compact`, `/remember <text>`). One turn at a time per connection |
| `tool_result` | `callId`, `ok`, `result` \| `error` | Reply to a `tool_call` |
| `abort` | — | Cancels the running turn and pending tool calls |
| `list_sessions` | — | Replies `sessions` |
| `load_session` | `sessionId` | Replies `session` + `history` |
| `get_workspace` | — | Replies `workspace` |
| `save_brief` | `text` | Writes `PROJECT.md`. Replies `workspace` |
| `save_instructions` | `text` | Writes `~/.9design/INSTRUCTIONS.md`. Replies `workspace` |
| `delete_memory` | `scope` (`user` \| `project`), `index` | Replies `workspace` |
| `focus` | `context` | Sent on connect and whenever selection or page changes. Routes MCP tool calls to this file |
| `set_engine` | `engine` (`api` \| `claude-code`) | Saved in `config.json`. Replies `engine` |
| `check_claude_code` | — | Re-checks the local Claude Code install and sign-in. Replies `engine` |

`context` = `{ fileName, pageName, selection: [{ id, name, type }] }`.

## Companion → plugin

| Message | Fields |
| --- | --- |
| `hello_ok` | `hasApiKey`, `model`, `protocol`, `mcpUrl`, `engine`, `claudeCode` |
| `engine` | `engine`, `claudeCode: { installed, version?, loggedIn, authMethod?, plan?, error? }` |
| `auth_error` | `message` |
| `api_key_saved` | `storage`: `keychain` \| `file` |
| `session` | `session: { id, title, createdAt, updatedAt, engine }` (current session) |
| `sessions` | `items: SessionSummary[]` (newest first, max 50) |
| `history` | `sessionId`, `items: ({role: "user"\|"assistant", text} \| {role: "tool", name})[]` |
| `text_delta` | `text` (streamed assistant text) |
| `tool_call` | `callId`, `name`, `input` (validated), `assets?` (downloaded icons/images), `source` (`agent` \| `mcp`) |
| `turn_end` | `stopReason`, `usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }` |
| `workspace` | `workspace: { projectId, brief, instructions, memory: {user, project}, skills, paths }` |
| `notice` | `text`: short user-visible notification (memory saved, brief written) |
| `error` | `message` |

Every `prompt` ends with exactly one `turn_end`, whichever engine runs it. A prompt for a session created with the other engine starts a new session (with a `notice`). `stopReason` is one of `end_turn`, `aborted`, `refusal`, `max_steps`, `command` (handled without a model turn), `busy`, `error`, or another API stop reason.

## Tool round-trip

```
companion ── tool_call {callId, name, input, assets} ──► UI ── run_tool ──► main thread (figma.*)
companion ◄─ tool_result {callId, ok, result} ────────── UI ◄─ tool_done ── main thread
```

The UI validates `input` again with the shared Zod schema before forwarding it. Tool calls time out after 120 s (counted after assets are downloaded). Screenshot results (`{ kind: "image", base64, … }`) become image blocks in the model's tool result. Max incoming message size is 32 MB.

### Assets

`assets` maps keys to downloaded content:

| Key | Value |
| --- | --- |
| `icon:<set>:<name>` | `{ kind: "svg", svg }` |
| image URL | `{ kind: "image", base64, mime }` |
| either | `{ kind: "error", message }`. The plugin renders a placeholder and a warning |

## MCP endpoint

`POST http://localhost:7777/mcp`: MCP Streamable HTTP, stateless, JSON responses. For external agents such as the user's own Claude Code.

| Requirement | Failure |
| --- | --- |
| `Authorization: Bearer <pairing token>` (terminal clients) or a live per-turn token (Claude Code started by the `claude-code` engine) | 401 |
| no `Origin` header | 403 |
| `Host` is `localhost:<port>` or `127.0.0.1:<port>` | 403 |
| method `POST` | 405 |

Tools: `render`, `update`, `get_selection`, `screenshot`, `get_design_context`, `get_page_overview` (pairing token: executed in the most recently focused plugin with `source: "mcp"`; turn token: in that turn's plugin with `source: "agent"`), `get_project_context` (file/page/selection, brief, instructions, memory, skills index), `load_skill`, `remember`, `write_project_brief`. Screenshots are returned as MCP image content. The server's `instructions` carry the 9design workflow and DSL guide.

## UI ⇄ main thread (inside the plugin)

Defined in [`apps/plugin/src/messages.ts`](../apps/plugin/src/messages.ts): `ready`, `save_token`, `run_tool` (with `assets`), `notify` (UI → main), and `init`, `context`, `tool_done` (main → UI). The pairing token is kept in `figma.clientStorage`, which only the main thread can access.

## Changelog

- **v4**: engines (`set_engine`, `check_claude_code`, `engine`, `hello_ok.engine/claudeCode`, `SessionSummary.engine`), per-turn MCP tokens.
- **v3**: `focus` message, `tool_call.source`, `hello_ok.mcpUrl`, MCP endpoint on the same port.
- **v2**: `update` and `get_page_overview` tools, `instance`/`icon`/`image` nodes, `assets` on `tool_call`, workspace messages, `notice`, commands, `api_key_saved.storage`.
- **v1**: initial protocol.
