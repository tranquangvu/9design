import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName } from "@9design/shared";
import { PLUGIN_TOOL_DESCRIPTIONS } from "./agent";
import type { Config } from "./config";
import { LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "./localTools";
import { MCP_INSTRUCTIONS, workspaceSections } from "./prompt";
import type { Connection } from "./server";

/**
 * MCP endpoint for external agents running on the user's machine, primarily
 * the user's own Claude Code (signed in with their own Claude subscription).
 * 9design never sees or handles those credentials: Claude Code is the agent and
 * calls these tools, which run in the Figma plugin the user is working in.
 *
 * Registered by the user with:
 *   claude mcp add --transport http --scope user 9design http://localhost:7777/mcp \
 *     --header "Authorization: Bearer <pairing token>"
 */

const MAX_BODY = 4 * 1024 * 1024;
const VERSION = "0.3.0";

/** Tracks connected plugins; MCP calls go to the one the user touched last. */
export class PluginHub {
  private connections: Connection[] = [];

  add(c: Connection) {
    this.touch(c);
  }
  touch(c: Connection) {
    this.remove(c);
    this.connections.push(c);
  }
  remove(c: Connection) {
    this.connections = this.connections.filter((x) => x !== c);
  }
  active(): Connection | undefined {
    return this.connections.at(-1);
  }
  get size() {
    return this.connections.length;
  }
}

export async function handleMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  { config, hub, port }: { config: Config; hub: PluginHub; port: number },
): Promise<void> {
  // Only local, non-browser clients: block browser pages and DNS rebinding.
  if (req.headers.origin) return reply(res, 403, "Browser requests are not allowed");
  const host = req.headers.host ?? "";
  if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) return reply(res, 403, "Invalid Host header");
  if (!authorized(req.headers.authorization, config.token)) {
    return reply(res, 401, "Missing or invalid bearer token (use the 9design pairing token)");
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, "Only POST is supported (stateless server)");
  }

  let body: unknown;
  try {
    body = await readJson(req);
  } catch (err) {
    return reply(res, 400, err instanceof Error ? err.message : "Bad request");
  }

  // Stateless: a fresh server + transport per request (no session state to leak or expire).
  const server = buildServer(hub);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

function buildServer(hub: PluginHub): McpServer {
  const server = new McpServer({ name: "9design", version: VERSION }, { instructions: MCP_INSTRUCTIONS });

  const readOnly = new Set<ToolName>(["get_selection", "screenshot", "get_design_context", "get_page_overview"]);
  for (const name of Object.keys(TOOL_INPUTS) as ToolName[]) {
    server.registerTool(
      name,
      {
        description: PLUGIN_TOOL_DESCRIPTIONS[name],
        inputSchema: TOOL_INPUTS[name],
        annotations: { readOnlyHint: readOnly.has(name), destructiveHint: name === "update" || name === "render" },
      },
      (args: unknown) => guard(async () => toResult(await requirePlugin(hub).callTool(name, args, "mcp"))),
    );
  }

  server.registerTool(
    "get_project_context",
    {
      description:
        "Call first in every 9design task. Returns the open Figma file, page and selection, the project brief, the user's instructions, remembered preferences and the available design skills.",
      annotations: { readOnlyHint: true },
    },
    () =>
      guard(async () => {
        const c = requirePlugin(hub);
        const { fileName, pageName, selection } = c.context;
        const sel = selection.length ? selection.map((n) => `- ${n.name} (${n.type}, id ${n.id})`).join("\n") : "none";
        const sections = await workspaceSections(c.projectId);
        const brief = sections.some((s) => s.startsWith("# Project brief"))
          ? ""
          : "\n\n# Project brief\n(none yet — offer to set up the project: inspect the file and call write_project_brief)";
        return text(`# Figma\nFile: ${fileName}\nPage: ${pageName}\nSelection:\n${sel}${brief}\n\n${sections.join("\n\n")}`.trim());
      }),
  );

  for (const name of Object.keys(LOCAL_TOOLS) as LocalToolName[]) {
    const t = LOCAL_TOOLS[name];
    server.registerTool(name, { description: t.description, inputSchema: t.schema }, (args: unknown) =>
      guard(async () => {
        const c = requirePlugin(hub);
        const ctx: LocalToolContext = {
          projectId: c.projectId,
          notify: (msg) => c.notify(msg),
          workspaceChanged: () => void c.sendWorkspace().catch(() => {}),
        };
        return toResult(await (t.run as (input: unknown, ctx: LocalToolContext) => Promise<unknown>)(args, ctx));
      }),
    );
  }
  return server;
}

function requirePlugin(hub: PluginHub): Connection {
  const c = hub.active();
  if (!c) throw new Error("No Figma file is connected. Ask the user to open the 9design plugin in Figma (Plugins → 9design).");
  return c;
}

async function guard(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
  }
}

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });

function toResult(result: unknown): CallToolResult {
  if (typeof result === "object" && result !== null && (result as ScreenshotResult).kind === "image") {
    const shot = result as ScreenshotResult;
    return {
      content: [
        { type: "image", data: shot.base64, mimeType: shot.mediaType },
        { type: "text", text: `Screenshot ${shot.width}x${shot.height}px` },
      ],
    };
  }
  return text(typeof result === "string" ? result : JSON.stringify(result));
}

function authorized(header: string | undefined, token: string): boolean {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  if (!m) return false;
  const given = Buffer.from(m[1]!.trim());
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function reply(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("Request body too large");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Invalid JSON");
  }
}
