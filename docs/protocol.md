# Plugin ⇄ companion protocol

JSON messages over a WebSocket at `ws://localhost:7777`. The plugin UI is the client. Types: [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts). Current `PROTOCOL_VERSION`: **2**.

## Handshake

```
plugin                               companion
  │── hello {token, projectId, protocol} ──►│  token checked in constant time
  │◄── hello_ok {hasApiKey, model} ─────────│  or auth_error + close (4003/4004/4005)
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

`context` = `{ fileName, pageName, selection: [{ id, name, type }] }`.

## Companion → plugin

| Message | Fields |
| --- | --- |
| `hello_ok` | `hasApiKey`, `model`, `protocol` |
| `auth_error` | `message` |
| `api_key_saved` | `storage`: `keychain` \| `file` |
| `session` | `session: { id, title, createdAt, updatedAt }` (current session) |
| `sessions` | `items: SessionSummary[]` (newest first, max 50) |
| `history` | `sessionId`, `items: ({role: "user"\|"assistant", text} \| {role: "tool", name})[]` |
| `text_delta` | `text` (streamed assistant text) |
| `tool_call` | `callId`, `name`, `input` (validated), `assets?` (downloaded icons/images) |
| `turn_end` | `stopReason`, `usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }` |
| `workspace` | `workspace: { projectId, brief, instructions, memory: {user, project}, skills, paths }` |
| `notice` | `text`: short user-visible notification (memory saved, brief written) |
| `error` | `message` |

Every `prompt` ends with exactly one `turn_end`. `stopReason` is one of `end_turn`, `aborted`, `refusal`, `max_steps`, `command` (handled without a model turn), `busy`, `error`, or another API stop reason.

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

## UI ⇄ main thread (inside the plugin)

Defined in [`apps/plugin/src/messages.ts`](../apps/plugin/src/messages.ts): `ready`, `save_token`, `run_tool` (with `assets`), `notify` (UI → main), and `init`, `context`, `tool_done` (main → UI). The pairing token is kept in `figma.clientStorage`, which only the main thread can access.

## Changelog

- **v2**: `update` and `get_page_overview` tools, `instance`/`icon`/`image` nodes, `assets` on `tool_call`, workspace messages, `notice`, commands, `api_key_saved.storage`.
- **v1**: initial protocol.
