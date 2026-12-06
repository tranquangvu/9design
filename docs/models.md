# Models

Open **Models** in the plugin (or the first-run steps, which start with the model) and connect any of these:

| Provider | Needs | Models |
| --- | --- | --- |
| Anthropic API | API key | listed from your account (new models as soon as Anthropic ships them; the built-in list if listing fails), or any id |
| OpenAI API | API key | listed from your account, or any id |
| Gemini API | API key ([AI Studio](https://aistudio.google.com/apikey)) | listed from your account, or any id |
| OpenAI-compatible | base URL + key (optional for local servers) | listed from the endpoint, or any id |
| Claude Code | installed and signed in (`claude`, `/login`) | default, then the aliases opus, fable, sonnet, haiku (Claude Code moves each to the newest model of its line), then, with an Anthropic API key, the exact models it lists; or any id. Uses your Claude plan |
| Codex | installed and signed in (`codex login`) | default, or any id. Uses your ChatGPT plan |

Then pick the model in the picker under the chat input. The choice applies to the next prompt and is remembered as the default. Use **Other … model** to type any model id.

**New models without an update.** Claude Code has no command that lists models, and 9design never uses its sign-in for anything but running it, so the Claude Code picker offers its aliases: `--model opus` always runs the newest Opus (Claude Code's own advice, "Use an alias for the latest model"). Replies on an alias are named by the line ("Opus"). With an Anthropic API key, the key lists the exact models (`models.list` in the official SDK, cached for a while) for both the Anthropic API and Claude Code, named by the API ("Opus 5.5"). Without a routine model, reviews and routine jobs run on the newest Sonnet: Claude Code's `sonnet` alias, or the newest Sonnet the key lists.

**Switching models mid-session.** Each model keeps its own native thread inside the session (full API transcript, or the CLI's own session). When you come back to a model, it gets a short recap of the turns it missed (user and assistant messages, not tool payloads). The canvas is the shared source of truth, and every model can re-read it with `get_selection` and `screenshot`. A good pattern: draft with a strong model, iterate with a fast one, ask another model for a second opinion.

**Keys** are verified (by listing models) before they are saved, and stored in the OS keychain (fallback `config.json`, mode `0600`). Environment variables win: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `NINEDESIGN_COMPATIBLE_API_KEY`. OpenAI-compatible endpoints must use `https://`, except on `localhost`.

## Thinking effort and your own eval

Models → **Thinking effort** sets how hard each model thinks: Anthropic effort (low to max), OpenAI `reasoning_effort` (low, medium, high), Gemini's thinking level (low, high) and Codex's `model_reasoning_effort`. Higher effort designs more carefully and takes longer. Claude Code keeps its own setting.

Run `9design eval --model <provider>/<model>` for the models you use: the picker then shows each model's score ("eval 82%") and marks the best one for design on your computer.

## Claude Code and Codex (your own plan)

The companion runs the CLI you installed on your machine for each message, headless: `claude -p` (stream-json) or `codex exec --json`. Both are locked down the same way:

- No built-in tools: no shell, no file editing, no web. Claude Code: `--tools ""`, `--permission-mode dontAsk`. Codex: `features.shell_tool=false`, read-only sandbox, approval policy `never`, `--ignore-user-config`.
- Only 9design's MCP server, with a token that works only while a message is being answered and only reaches the plugin that sent it. Claude Code stays running between the messages of a chat (faster replies); it exits after 10 idle minutes. Codex reads the token from an environment variable and starts a process per message: `codex exec` is one-shot, and no supported interface keeps one running.
- 9design's own prompt, brief, memory and skills index. Claude Code: `--system-prompt-file`. Codex: developer instructions.
- API keys held by the companion are removed from the CLI's environment, so the turn runs on your plan.

The companion never reads the CLIs' credentials. It runs `claude auth status` / `codex login status` to show whether you are signed in, and keeps only the sign-in state, the auth method and the plan name. Codex replies arrive as whole messages, not token by token.

> **Terms.** Anthropic and OpenAI do not allow third-party products to offer their consumer login or to handle subscription credentials. 9design does neither: you sign in to the unmodified CLI yourself, and 9design starts it on your own machine. Whether a third-party app may run these CLIs headless like this is not spelled out in their terms ([Claude Code](https://code.claude.com/docs/en/legal-and-compliance.md), [OpenAI](https://openai.com/policies/terms-of-use/)). Check them before you distribute a build. API keys have no such question. **Gemini CLI is not supported**: Google's [terms for Gemini CLI](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md) say that using its Google-account login from third-party software may get the account suspended. Use a Gemini API key instead.

## Driving it from a Claude Code terminal

You can also register 9design as an MCP server in Claude Code and work from the terminal (`9design claude-code` prints the command, as does **Project → Drive from a Claude Code terminal**):

```bash
claude mcp add --transport http --scope user 9design http://localhost:7777/mcp \
  --header "Authorization: Bearer <pairing token>"
```

Then ask Claude Code: *"Use 9design to design an onboarding flow in my open Figma file."* Tool calls go to the file you interacted with last.

9design's design skills also install into Claude Code on their own, as a plugin:

```bash
9design plugin
```

That writes them to `~/.9design/claude-plugin` and prints the two commands to run (`/plugin marketplace add …`, `/plugin install 9design@9design`). Claude Code then loads a skill when a request matches it, and `/9design:<skill>` invokes one on purpose. The plugin is guidance only and holds no credentials: to draw in Figma from there, register the MCP server above as well.
