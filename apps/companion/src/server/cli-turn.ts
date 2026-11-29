import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isApiProvider, type ToolName } from "@9design/shared";

import { HOME } from "../config";
import type { LocalToolName } from "../local-tools";
import { buildCliSystem } from "../prompt";
import { CLI_DRIVERS } from "../providers";
import type { TurnResult } from "../providers/types";
import { projectDir, type Thread } from "../sessions";
import type { Connection } from "./connection";
import { draftPreview } from "./draft";
import type { Recorder } from "./recorder";

/**
 * An agent CLI the user signed in to (Claude Code, Codex), run headless for this one turn
 * (AGENTS.md, "Subscription CLIs"). It reaches the canvas through our MCP endpoint with a token
 * that only works for this turn and only routes to this plugin; the token goes to the driver,
 * which hands it over by a 0600 file or the environment, never in argv.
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
  // Per-turn files (MCP token, prompt) live in a private directory removed when the turn ends.
  const runDir = join(HOME, "run", randomUUID());
  await mkdir(runDir, { recursive: true, mode: 0o700 });
  const token = randomBytes(24).toString("base64url");
  conn.hub.bindTurn(token, {
    connection: conn,
    localTools,
    ...(canvasTools ? { canvasTools } : {}),
    onTool: (name) => {
      recorder.tool(name);
      conn.toolActivity(name);
    },
  });

  const draft = draftPreview(conn);
  try {
    const r = await driver.run(bin, {
      cwd,
      runDir,
      systemPrompt: await buildCliSystem(conn.projectId),
      mcp: { url: `http://127.0.0.1:${conn.port()}/mcp`, token },
      ...(thread.cliSessionId ? { resumeId: thread.cliSessionId } : {}),
      ...(thread.model !== "default" ? { model: thread.model } : {}),
      prompt: userText,
      signal,
      onText: (delta) => {
        conn.send({ type: "text_delta", text: delta });
        recorder.text(delta);
      },
      onStreamEvent: draft.stream,
    });
    if (r.sessionId) thread.cliSessionId = r.sessionId;
    if (r.error) conn.send({ type: "error", message: r.error });
    return { stopReason: r.stopReason, usage: r.usage };
  } finally {
    draft.preview.stop();
    conn.hub.unbindTurn(token);
    await rm(runDir, { recursive: true, force: true });
  }
}
