import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isApiProvider, type ToolName } from "@9design/shared";

import { claudeProcesses, keepAliveEnabled } from "../cli/claude-process";
import type { CliTurnResult } from "../cli/common";
import { HOME } from "../config";
import { effortFor } from "../model-tuning";
import type { LocalToolName } from "../local-tools";
import { CLI_SYSTEM, cliWorkspaceBlock } from "../prompt";
import { CLI_DRIVERS } from "../providers";
import type { TurnResult } from "../providers/types";
import { projectDir, type Thread } from "../sessions";
import type { Connection } from "./connection";
import { draftPreview } from "./draft";
import type { Recorder } from "./recorder";

/**
 * An agent CLI the user signed in to (Claude Code, Codex), run headless (AGENTS.md, "Subscription
 * CLIs"). It reaches the canvas through our MCP endpoint with a token that only works while this
 * turn runs and only routes to this plugin; the token goes to the CLI by a 0600 file or the
 * environment, never in argv. Claude Code stays warm between the turns of a chat
 * (`cli/claude-process.ts`); Codex runs once per turn.
 */
export async function runCliTurn(
  conn: Connection,
  thread: Thread,
  userText: string,
  localTools: LocalToolName[],
  recorder: Recorder,
  signal: AbortSignal,
  canvasTools?: ToolName[],
): Promise<TurnResult> {
  if (isApiProvider(thread.provider)) throw new Error("not a CLI provider");
  const driver = CLI_DRIVERS[thread.provider];
  const { bin } = await conn.catalog.cliState(thread.provider);
  if (!bin) throw new Error(`${driver.label} is not installed.`);

  const cwd = projectDir(conn.projectId);
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const systemPrompt = CLI_SYSTEM;
  // A new CLI session, or a workspace changed since it last saw it: the turn opens with it.
  const workspace = await cliWorkspaceBlock(conn.projectId);
  const fresh = !thread.cliSessionId || thread.workspaceHash !== workspace.hash;
  const prompt = fresh ? `${workspace.text}\n\n${userText}` : userText;
  const mcpUrl = `http://127.0.0.1:${conn.port()}/mcp`;
  const model = thread.model !== "default" ? thread.model : undefined;
  const effort = effortFor(conn.config, { provider: thread.provider, model: thread.model });
  const binding = (token: string) =>
    conn.hub.bindTurn(token, {
      connection: conn,
      localTools,
      ...(canvasTools ? { canvasTools } : {}),
      onTool: (name) => {
        recorder.tool(name);
        conn.toolActivity(name);
      },
    });
  const onText = (delta: string) => {
    conn.send({ type: "text_delta", text: delta });
    recorder.text(delta);
  };

  const draft = draftPreview(conn);
  let r: CliTurnResult;
  try {
    if (thread.provider === "claude-code" && keepAliveEnabled()) {
      // A warm Claude Code process for this chat: no start-up, MCP handshake or session load per prompt.
      const proc = await claudeProcesses.acquire({
        bin,
        cwd,
        systemPrompt,
        mcpUrl,
        ...(model ? { model } : {}),
        ...(thread.cliSessionId ? { resumeId: thread.cliSessionId } : {}),
      });
      // The process's token only works while this turn runs.
      binding(proc.token);
      try {
        r = await proc.turn(prompt, { signal, onText, onStreamEvent: draft.stream });
      } finally {
        conn.hub.unbindTurn(proc.token);
      }
    } else {
      // Per-turn files (MCP token, prompt) live in a private directory removed when the turn ends.
      const runDir = join(HOME, "run", randomUUID());
      await mkdir(runDir, { recursive: true, mode: 0o700 });
      const token = randomBytes(24).toString("base64url");
      binding(token);
      try {
        r = await driver.run(bin, {
          cwd,
          runDir,
          systemPrompt,
          mcp: { url: mcpUrl, token },
          ...(thread.cliSessionId ? { resumeId: thread.cliSessionId } : {}),
          ...(model ? { model } : {}),
          ...(effort ? { effort } : {}),
          prompt,
          signal,
          onText,
          onStreamEvent: draft.stream,
        });
      } finally {
        conn.hub.unbindTurn(token);
        await rm(runDir, { recursive: true, force: true });
      }
    }
  } finally {
    draft.preview.stop();
  }
  if (r.sessionId) {
    // A session other than the one resumed did not see the workspace: send it again next turn.
    const seen = fresh || r.sessionId === thread.cliSessionId;
    thread.cliSessionId = r.sessionId;
    thread.workspaceHash = seen && !r.error ? workspace.hash : undefined;
  }
  if (r.error) conn.send({ type: "error", message: r.error });
  return { stopReason: r.stopReason, usage: r.usage };
}
