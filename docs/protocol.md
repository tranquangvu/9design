# Plugin ⇄ companion protocol

JSON messages over a WebSocket at `ws://localhost:7777`. The plugin UI is the client. Types: [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts). Current `PROTOCOL_VERSION`: **1**.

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
| `set_api_key` | `key` | Verified against the API, then saved. Replies `api_key_saved` or `error` |
| `prompt` | `sessionId \| null`, `text`, `context` | `null` starts a new session. One turn at a time per connection |
| `tool_result` | `callId`, `ok`, `result` \| `error` | Reply to a `tool_call` |
| `abort` | — | Cancels the running turn and pending tool calls |
| `list_sessions` | — | Replies `sessions` |
| `load_session` | `sessionId` | Replies `session` + `history` |

`context` = `{ fileName, pageName, selection: [{ id, name, type }] }`.

## Companion → plugin

| Message | Fields |
| --- | --- |
| `hello_ok` | `hasApiKey`, `model`, `protocol` |
| `auth_error` | `message` |
| `api_key_saved` | — |
| `session` | `session: { id, title, createdAt, updatedAt }` (current session) |
| `sessions` | `items: SessionSummary[]` (newest first, max 50) |
| `history` | `sessionId`, `items: ({role: "user"\|"assistant", text} \| {role: "tool", name})[]` |
| `text_delta` | `text` (streamed assistant text) |
| `tool_call` | `callId`, `name`, `input` (already validated by the companion) |
| `turn_end` | `stopReason`, `usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }` |
| `error` | `message` |

`stopReason` is one of `end_turn`, `aborted`, `refusal`, `max_steps`, `error` (or another API stop reason).

## Tool round-trip

```
companion ── tool_call {callId, name, input} ──► UI ── run_tool ──► main thread (figma.*)
companion ◄─ tool_result {callId, ok, result} ── UI ◄─ tool_done ── main thread
```

The UI validates `input` again with the shared Zod schema before forwarding it. Tool calls time out after 120 s. Screenshot results (`{ kind: "image", base64, … }`) become image blocks in the model's tool result. Max message size is 32 MB.

## UI ⇄ main thread (inside the plugin)

Defined in [`apps/plugin/src/messages.ts`](../apps/plugin/src/messages.ts): `ready`, `save_token`, `run_tool`, `notify` (UI → main), and `init`, `context`, `tool_done` (main → UI). The pairing token is kept in `figma.clientStorage`, which only the main thread can access.
