# Plugin ⇄ companion protocol

JSON messages over a WebSocket at `ws://localhost:7777`. The plugin UI is the client. Types: [`packages/shared/src/protocol.ts`](../packages/shared/src/protocol.ts). Current `PROTOCOL_VERSION`: **15**. The same port also serves the [MCP endpoint](#mcp-endpoint).

## Handshake

```
plugin                               companion
  │── hello {token, projectId, protocol} ──►│  token checked in constant time
  │◄── hello_ok {providers, defaultModel} ──│  or auth_error + close (4003/4004/4005)
```

A plugin without a token asks to pair instead. The companion shows a six-digit code where only the user sees it (the terminal it runs in, or a system dialog when it runs as the macOS login item); the user types it into the plugin, and the companion sends the token only for the right code:

```
plugin                                    companion
  │── pair_request {protocol} ──────────────────►│  shows a code: terminal card or dialog
  │◄── pair_pending {codeLength, expiresInMs, attempts}
  │── pair_code {code} ─────────────────────────►│  constant-time check
  │◄── pair_wrong {attemptsLeft} ────────────────│  (wrong code: try again)
  │◄── paired {token} ───────────────────────────│  or auth_error {reason: denied | unavailable} + close 4003
  │── hello {token, projectId, protocol} ───────►│  as above; the plugin keeps the token
```

The code never goes over the socket. It is new for each request, valid for 2 minutes and for 3 tries. Only one request waits at a time: a second one while a code is shown ends both. A request that ends without pairing (wrong code three times, expired, collision) refuses further requests for 10 s, so codes cannot be guessed by asking again and again. A plugin that closes withdraws its code, without the cooldown. A companion with nowhere to show a code (no terminal, not macOS) answers `auth_error` with reason `unavailable`, and the token is pasted (`9design token`).

Any other message sent before a successful `hello` gets `auth_error` and the socket is closed. A socket that hasn't authenticated within 10 s (130 s while a code is shown) is closed with code 4001.

| Close code | Meaning |
| --- | --- |
| 4001 | Auth timeout |
| 4003 | Missing or invalid token, or a refused pairing request |
| 4004 | Protocol version mismatch |
| 4005 | Invalid project id |

## Plugin → companion

| Message | Fields | Notes |
| --- | --- | --- |
| `hello` | `token`, `projectId`, `protocol` | Must be first |
| `pair_request` | `protocol` | Instead of `hello` without a token. A code is shown on the companion's side; replies `pair_pending`, or `auth_error` |
| `pair_code` | `code` | The code the user read. Replies `paired`, `pair_wrong`, or `auth_error` (no tries left) |
| `set_api_key` | `provider` (`anthropic` \| `openai` \| `gemini` \| `compatible`), `key`, `baseUrl?` (compatible only; key may be empty for local servers) | Verified by listing models, then stored. Replies `api_key_saved` + `providers`, or `error` |
| `remove_api_key` | `provider` | Deletes the key (and the compatible base URL). Replies `providers` |
| `prompt` | `sessionId \| null`, `text`, `context`, `model: {provider, model} \| null`, `approvePlan?` | `null` session starts a new one; `null` model uses the default. Text starting with `/` is a command (`/init`, `/compact`, `/remember <text>`). One turn at a time per connection. `approvePlan`: the id of the session's pending plan this prompt approves (Approve & build) |
| `tool_result` | `callId`, `ok`, `result` \| `error` | Reply to a `tool_call` |
| `abort` | — | Cancels the running turn and pending tool calls. With nothing running (e.g. after a companion restart) it still answers `turn_end` (`aborted`) |
| `list_sessions` | — | Replies `sessions` |
| `load_session` | `sessionId` | Replies `session` + `history` |
| `get_workspace` | — | Replies `workspace` |
| `set_design_system` | `system`, `apply` | Saves the design system; with `apply`, writes it into the file (ends the file's-own mode). Replies `workspace`, or `error` (a first apply refuses to overwrite the user's same-named collection or styles) |
| `use_file_design_system` | `enabled` | Keep the file's own design system (no 9design system is added), or stop. Replies `workspace` (`fileDesignSystem`) |
| `save_brief` | `text` | Writes `PROJECT.md`. Replies `workspace` |
| `save_instructions` | `text` | Writes `~/.9design/INSTRUCTIONS.md`. Replies `workspace` |
| `delete_memory` | `scope` (`user` \| `project`), `index` | Replies `workspace` |
| `add_reference` | `url`, `note?`, `platform?` (`web` \| `mobile`, default web) | Saves a design reference link (adding a saved URL again updates it) (https, a public website; all projects). Replies `notice` and `workspace`, or `error` when the link is refused |
| `remove_reference` | `index` | Replies `workspace` |
| `clear_reference_cache` | — | Forgets the cached reference pages. Replies `notice` and `workspace` |
| `set_approve_plans` | `enabled` | Plans for new screens and flows wait for the user's approval (default on). Replies `workspace` (`approvePlans`) |
| `finish_onboarding` | — | The user went through the first-run steps (model, photo keys, Figma token); saved in `config.json` (`onboarding`) for every file. Replies `workspace` (`onboarded: true`) |
| `set_reference_sync` | `enabled` | Weekly background refresh of the reference library on or off. Replies `workspace` |
| `sync_references` | — | Refresh the reference library now, in the background. Replies `workspace` at once (`library.running`), then `notice` and `workspace` when it is done |
| `focus` | `context` | Sent on connect and whenever selection or page changes. Routes MCP tool calls to this file |
| `set_default_model` | `model: {provider, model}` | Saved in `config.json`. Replies `providers` |
| `refresh_providers` | — | Re-checks CLIs (install, sign-in) and reloads model lists. Replies `providers` |

`context` = `{ fileName, pageName, selection: [{ id, name, type }] }`.

## Companion → plugin

| Message | Fields |
| --- | --- |
| `hello_ok` | `protocol`, `mcpUrl`, `providers`, `defaultModel` |
| `providers` | `providers: ProviderInfo[]`, `defaultModel: ModelRef \| null` |
| `auth_error` | `message`, `reason?`: `token` (unknown token: pair again) \| `denied` \| `unavailable` \| `protocol` \| `project` \| `unpaired` |
| `pair_pending` | `codeLength`, `expiresInMs`, `attempts` (a code is shown on the companion's side) |
| `pair_wrong` | `attemptsLeft` |
| `paired` | `token` (the pairing token, after the right code) |
| `api_key_saved` | `provider`, `storage`: `keychain` \| `file` |
| `session` | `session: { id, title, createdAt, updatedAt, lastModel?, turns? }` (current session; `turns` = prompts sent) |
| `sessions` | `items: SessionSummary[]` (newest first, max 50) |
| `history` | `sessionId`, `items: ({role: "user", text} \| {role: "assistant", text, model?} \| {role: "tool", name})[]` |
| `text_delta` | `text` (streamed assistant text) |
| `tool_call` | `callId`, `name`, `input` (validated), `assets?` (downloaded icons/images), `source` (`agent` \| `mcp`) |
| `turn_end` | `stopReason`, `usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }`, `model?` |
| `workspace` | `workspace: { projectId, brief, instructions, memory: {user, project}, skills, paths, references: { builtin: [{host, about, platform}], links: [{url, note?, platform?}], cached, library: {enabled, running, syncedAt, pages, items, newItems} } }` |
| `notice` | `text`: user-visible notification (memory saved, brief written), `action?` (`photo_keys`, `design_system`). One line: a toast; several lines (a report such as `/selftest`), or an `action`: kept in the chat, the action as a button (`photo_keys` opens Models at the photo keys; `design_system` opens the Design System panel, sent with a brief saved while the project has no system) |
| `draft_preview` | `image` (JPEG base64) or `null`, `width`, `height` (the design's size in CSS pixels; the picture is denser, up to 2x, for Retina screens): a picture of the `render_html` HTML the model is still writing (Claude Code and the Claude API); `null` when the call is complete. Plugins that do not know it ignore it |
| `plan` | `plan: DesignPlan \| null`: the session's plan for a new screen (`plan_design`): `{ id, goal, platform, research, direction, sections: {name, purpose, content}[], states?, checks, learned?, designSystem?: {system: DesignSystem, why}, approval: pending \| approved \| not_required, createdAt }` |
| `tool_activity` | `name`: a companion-side tool the agent ran (`render_html`, `plan_design`, `browse_reference`, …), for the phase the plugin shows |
| `summary` | `summary: {status: done \| stopped \| failed, title, points[], next[]}`: the recap when a prompt's whole job (turn, flow, review) is over. Also in `history` as `{role: "summary", summary}` |
| `error` | `message` |

`ProviderInfo` = `{ id, label, kind: "api" | "cli", ready, status, models: {id, label, note?, contextWindow?}[], defaultModel, customModels, baseUrl?, cli?: { installed, version?, loggedIn, authMethod?, plan?, error? } }`. CLI status never includes account details.

Every `prompt` ends with exactly one `turn_end`, whichever model runs it. Any prompt in a session may use a different model. `stopReason` is one of `end_turn`, `aborted`, `refusal`, `max_steps`, `command` (handled without a model turn), `busy`, `error`, or another API stop reason.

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
| `Authorization: Bearer <pairing token>` (terminal clients) or a live per-turn token (a CLI started by the companion for one turn) | 401 |
| no `Origin` header | 403 |
| `Host` is `localhost:<port>` or `127.0.0.1:<port>` | 403 |
| method `POST` | 405 |

Tools: `render`, `update`, `get_selection`, `screenshot`, `get_design_context`, `get_page_overview`, `check_design`, `prototype`, `motion` (pairing token: executed in the most recently focused plugin with `source: "mcp"`; turn token: in that turn's plugin with `source: "agent"`), `get_project_context` (file/page/selection, brief, instructions, memory, skills index), `render_html` (HTML → DSL in the companion, then a `render` call in the plugin), `load_skill`, `remember`, `write_project_brief`. Screenshots are returned as MCP image content. The server's `instructions` carry the 9design workflow and DSL guide.

## UI ⇄ main thread (inside the plugin)

Defined in [`apps/plugin/src/messages.ts`](../apps/plugin/src/messages.ts): `ready`, `save_token`, `run_tool` (with `assets`), `notify` (UI → main), and `init`, `context`, `tool_done` (main → UI). The pairing token is kept in `figma.clientStorage`, which only the main thread can access.

## Changelog

- **v15**: pairing by code: the companion shows a six-digit code, the plugin sends it back (`pair_code {code}`; server `pair_wrong {attemptsLeft}`, `pair_pending {codeLength, expiresInMs, attempts}`). Optional additions: `notice.action` (`photo_keys`, later `design_system`: a button in the chat), `finish_onboarding` and `Workspace.onboarded` (missing: an older companion, no onboarding shown). Replaces v14's yes/no approval. Later additions in v15: prototype `variables`/`bind`/`set`/`if`/`else` and actions `set-mode`/`none`, `set_effort {model, effort}`, `ProviderInfo.efforts/defaultEffort`, `ModelInfo.effort/evalScore/bestInEval`, canvas tool `find_layers`, frame `gridStyle`, `get_design_context` `numberVariables`/`gridStyles`, `fix_review {context}` (one more fix round on the last review's open issues; an older companion ignores it). Internal tool `user_edits {agent?}` → `{ids, all}` (frames changed since the last ask; an older plugin rejects it and the companion reads every tracked frame).
- **v14**: pairing without typing the token: `pair_request {protocol}` (plugin), `pair_pending` and `paired {token}` (server), `auth_error.reason`. Also (optional additions): `use_file_design_system {enabled}`, `Workspace.fileDesignSystem`, `Workspace.learnedDesignSystem`, `apply_design_system.adopt`, internal tools `file_design_system` and `survey_designs`; `Flow.figmaPage` (a multi-screen flow's own Figma page); `summary {summary}` and `HistoryItem` `{role: "summary"}` (the job recap).
- **v13**: research → plan → execute → verify. `plan {plan}` and `tool_activity {name}` (server), `prompt.approvePlan`, `set_approve_plans {enabled}`, `Workspace.approvePlans`, `Session.plan`; `Flow.status` gains `awaiting_approval` (a v12 plugin would not offer a way to start such a flow) and `Flow.research/direction/journeys/scope/checks`; `link_flow` returns `edges` (`"from>to"` page pairs); `plan_design` tool; `DesignPlan.learned` and `Flow.learned` (`{principle, source}[]`, what research took from references). Optional additions: `ReferenceLink.platform`, `add_reference.platform`, `references.builtin[].platform` (which designs a reference site shows; older plugins ignore them). `DesignPlan.designSystem` and `Flow.designSystem` (`{system, why}`, the design system a plan proposes for a project that has none; older plugins ignore them).
- **v12** (additions, all optional): `prompt.files` (text files and folders, read with `read_attachment`), `draft_preview` (server), `selftest_cleanup.nodeIds`; `Flow.device`, `Flow.breakpoints`, `FlowPage.presentation`, `link_flow.platform` and `pages[].presentation`, `DesignSystem.platforms`; `turn_end.costUsd`; `hello_ok.version/update`; `PromptContext.editor`; `Workspace.spend/fastModel/figma`; `set_budget`, `set_fast_model`, `set_figma_token`; internal tools `inspect_node`, `selftest_cleanup`, `kit_read`, `kit_write`, `prototype_map`, `figjam_diagram`, `use_page` (an older plugin without it only leaves the user on the Design System page after a model sets up a design system); canvas tools `componentize`, `sticky_notes`. Earlier in v12: jobs (`Flow.kind`: flow | responsive | states | directions; `FlowPage.brief/sourceId/width/height`; `Flow.diagramId`), prompt `attachments` (images), `get_selection.ids`, `render.beside`, image URLs `figma://node/<id>`; canvas tools `duplicate`, `get_texts`, `annotate`, `organize`, `save_version`, `audit_design_system`, internal `wire_states`; motion tools `prototype` and `motion` (canvas, model-visible), `animationStyles` in get_design_context; design review: `review {review}` (server), `set_auto_review {enabled}`, `Workspace.autoReview`, `check_design` tool, internal `node_info` returns `top`. Photos: `set_photo_key {provider, key}`, `remove_photo_key {provider}`, `Workspace.photos` (which services have a key; keys never leave the companion).
- **v11**: flows: `flow {flow}` (server), `continue_flow {context, model}`, `Session.flow`, DSL `link`, `render.section`, internal `link_flow`, `plan_flow` tool and render_html `flowPage`.
- **v10**: skills: `install_skill {source, scope}`, `remove_skill {name, scope}`, `set_skill_enabled {name, enabled}`, `SkillSummary.enabled/origin`; `/<skill>` prompts; `read_skill_file` tool.
- **v9**: Tailwind-named tokens: frame `effectStyle`; `apply_design_system` gains `strings`, `effectStyles`, `renames`, per-token `codeSyntax`/`description` and text style `bind`.
- **v8**: components and spacing: frame `component`/`variant`/`strokeInLayout`, text `property`, `render` results with `components`, internal `swap_components` and `nodes_exist` tools, `DesignSystemState.components`.
- **v7**: design system: `set_design_system {system, apply}`, `Workspace.designSystem`, the internal `apply_design_system` tool call, `render.page` and `render.mode`.
- **v6**: DSL paints (gradients, image fills, fill lists), shadow lists and inner shadows, layer and background blur, per-corner radius, per-side and dashed strokes, negative gaps, `position: "absolute"`, text `italic`/`decoration`/`textCase`/`maxLines`/`spans`, gradient text. Older plugins would reject these inputs. The `render_html` tool runs in the companion and reaches the plugin as `render`.
- **v5**: per-prompt models across providers (`prompt.model`, `providers`, `set_default_model`, `refresh_providers`, `remove_api_key`, `set_api_key.provider/baseUrl`, `history` model labels, `turn_end.model`). Replaces the v4 engine messages.
- **v4**: engines (`set_engine`, `check_claude_code`, `engine`, `hello_ok.engine/claudeCode`, `SessionSummary.engine`), per-turn MCP tokens.
- **v3**: `focus` message, `tool_call.source`, `hello_ok.mcpUrl`, MCP endpoint on the same port.
- **v2**: `update` and `get_page_overview` tools, `instance`/`icon`/`image` nodes, `assets` on `tool_call`, workspace messages, `notice`, commands, `api_key_saved.storage`.
- **v1**: initial protocol.
