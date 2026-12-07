import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema, type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { TOOL_INPUTS, type ScreenshotResult, type ToolName, type ToolSource } from "@9design/shared";
import { droppedKeys, forModel, jsonSchema, PLUGIN_TOOL_DESCRIPTIONS } from "./tools";
import type { Config } from "./config";
import { LOCAL_TOOLS, type LocalToolContext, type LocalToolName } from "./local-tools";
import { MCP_INSTRUCTIONS, workspaceSections } from "./prompt";
import type { Connection } from "./server";
import { VERSION } from "./version";

/**
 * MCP endpoint used by the user's own agent CLIs (signed in with their own
 * plans), in two ways:
 *  - started by the companion for one chat turn (Claude Code or Codex as a CLI provider), with a
 *    per-turn token that routes to the plugin that sent the prompt
 *  - started by the user in a terminal, with the pairing token
 * 9design never sees or handles those credentials: Claude Code is the agent and
 * calls these tools, which run in the Figma plugin the user is working in.
 *
 * Registered by the user with:
 *   claude mcp add --transport http --scope user 9design http://localhost:7777/mcp \
 *     --header "Authorization: Bearer <pairing token>"
 */

const MAX_BODY = 4 * 1024 * 1024;

/**
 * A short-lived token handed to a Claude Code process the companion started for
 * one chat turn (CLI providers). Its tool calls go to the plugin that
 * sent the prompt and count as that turn's own calls (`source: "agent"`).
 */
export interface TurnBinding {
  connection: Connection;
  localTools: readonly LocalToolName[];
  /** Canvas tools the turn may use (default: all). */
  canvasTools?: readonly ToolName[];
  /** Records tool use in the session log. */
  onTool?: (name: string) => void;
}

/** Tracks connected plugins; MCP calls go to the one the user touched last. */
export class PluginHub {
  private connections: Connection[] = [];
  private turns = new Map<string, TurnBinding>();

  bindTurn(token: string, binding: TurnBinding) {
    this.turns.set(token, binding);
  }
  unbindTurn(token: string) {
    this.turns.delete(token);
  }
  turn(token: string): TurnBinding | undefined {
    for (const [t, b] of this.turns) if (safeEqual(t, token)) return b;
    return undefined;
  }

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
  const given = bearer(req.headers.authorization);
  const turn = given ? hub.turn(given) : undefined;
  if (!turn && !(given && safeEqual(given, config.token))) {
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

  // The SDK validates arguments before a handler sees them, which also strips the keys the schema
  // does not know. Keep the ones the client actually sent, so the result can say what was ignored.
  const rawArgs = callArguments(body);

  // Stateless: a fresh server + transport per request (no session state to leak or expire).
  const server = buildServer(
    turn
      ? {
          resolve: () => turn.connection,
          source: "agent",
          localTools: turn.localTools,
          ...(turn.canvasTools ? { canvasTools: turn.canvasTools } : {}),
          instructions: BASE_SYSTEM_NOTE,
          onTool: turn.onTool,
          rawArgs,
        }
      : {
          resolve: () => requirePlugin(hub),
          source: "mcp",
          localTools: DEFAULT_MCP_LOCAL_TOOLS,
          instructions: MCP_INSTRUCTIONS,
          rawArgs,
        },
  );
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}

interface Routing {
  resolve: () => Connection;
  source: ToolSource;
  localTools: readonly LocalToolName[];
  canvasTools?: readonly ToolName[];
  instructions: string;
  onTool?: (name: string) => void;
  /** The arguments as the client wrote them, before the SDK validated them away. */
  rawArgs?: unknown;
}

/** The `arguments` of a single tools/call request; undefined for anything else (a batch included). */
function callArguments(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  const { method, params } = body as { method?: unknown; params?: { arguments?: unknown } };
  return method === "tools/call" ? params?.arguments : undefined;
}

/** External clients (the user's Claude Code terminal) get every local tool, including the /init one. */
const DEFAULT_MCP_LOCAL_TOOLS = Object.keys(LOCAL_TOOLS) as LocalToolName[];
/** Turn-scoped clients already got the full 9design system prompt from the companion. */
const BASE_SYSTEM_NOTE = "Tools for the 9design Figma canvas. Follow the system prompt.";

function buildServer({ resolve, source, localTools, canvasTools, instructions, onTool, rawArgs }: Routing): McpServer {
  const server = new McpServer({ name: "9design", version: VERSION }, { instructions });
  // What tools/list sends: the same JSON Schema as the built-in agent's (shared parts in $defs), not the
  // SDK's own inlined conversion, which repeats the DSL's node properties for every node type.
  const listed: { name: string; description: string; schema?: z.ZodType; annotations?: Tool["annotations"] }[] = [];

  const readOnly = new Set<ToolName>([
    "get_selection",
    "screenshot",
    "get_design_context",
    "get_page_overview",
    "check_design",
  ]);
  for (const name of Object.keys(TOOL_INPUTS) as ToolName[]) {
    if (canvasTools && !canvasTools.includes(name)) continue;
    const annotations = { readOnlyHint: readOnly.has(name), destructiveHint: name === "update" || name === "render" };
    listed.push({ name, description: PLUGIN_TOOL_DESCRIPTIONS[name], schema: TOOL_INPUTS[name], annotations });
    server.registerTool(
      name,
      {
        description: PLUGIN_TOOL_DESCRIPTIONS[name],
        inputSchema: TOOL_INPUTS[name],
        annotations,
      },
      (args: unknown) =>
        guard(async () => {
          const c = resolve();
          refuseBlocked(c, source, name, args);
          onTool?.(name);
          return toResult(forModel(name, args, await c.callTool(name, args, source)), droppedKeys(rawArgs, args));
        }),
    );
  }

  const contextTool = {
    name: "get_project_context",
    description:
      "Call first in every 9design task. Returns the open Figma file, page and selection, the project brief, the user's instructions, remembered preferences and the available design skills.",
    annotations: { readOnlyHint: true },
  };
  listed.push(contextTool);
  server.registerTool(
    "get_project_context",
    { description: contextTool.description, annotations: contextTool.annotations },
    () =>
      guard(async () => {
        const c = resolve();
        const { fileName, pageName, selection } = c.context;
        const sel = selection.length ? selection.map((n) => `- ${n.name} (${n.type}, id ${n.id})`).join("\n") : "none";
        const sections = await workspaceSections(c.projectId);
        const brief = sections.some((s) => s.startsWith("# Project brief"))
          ? ""
          : "\n\n# Project brief\n(none yet — offer to set up the project: inspect the file and call write_project_brief)";
        return text(
          `# Figma\nFile: ${fileName}\nPage: ${pageName}\nSelection:\n${sel}${brief}\n\n${sections.join("\n\n")}`.trim(),
        );
      }),
  );

  // Once each: the SDK throws on a second registration of the same name.
  for (const name of new Set(localTools)) {
    const t = LOCAL_TOOLS[name];
    listed.push({ name, description: t.description, schema: t.schema });
    server.registerTool(name, { description: t.description, inputSchema: t.schema }, (args: unknown) =>
      guard(async () => {
        const c = resolve();
        // The same context as the built-in agent's local tools: the tools behave the same either way.
        const ctx = c.toolContext(source);
        refuseBlocked(c, source, name, args, ctx);
        onTool?.(name);
        const run = t.run as (input: unknown, ctx: LocalToolContext) => Promise<unknown>;
        return toResult(await run(args, ctx), droppedKeys(rawArgs, args));
      }),
    );
  }

  // Replaces the handler registerTool installed (calls still go through the SDK, validated by the Zod schemas).
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: listed.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: (t.schema ? jsonSchema(t.schema) : { type: "object", properties: {} }) as Tool["inputSchema"],
      ...(t.annotations ? { annotations: t.annotations } : {}),
    })),
  }));
  return server;
}

/** The same approval gate as executeTool: a turn whose plan waits for the user may not draw. */
function refuseBlocked(
  c: Connection,
  source: ToolSource,
  name: string,
  args: unknown,
  ctx: LocalToolContext = c.toolContext(source),
) {
  const blocked = ctx.blocked?.(name, args);
  if (blocked) throw new Error(blocked);
}

function requirePlugin(hub: PluginHub): Connection {
  const c = hub.active();
  if (!c)
    throw new Error(
      "No Figma file is connected. Ask the user to open the 9design plugin in Figma (Plugins → 9design).",
    );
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

function toResult(result: unknown, note?: string | null): CallToolResult {
  if (typeof result === "object" && result !== null && (result as ScreenshotResult).kind === "image") {
    const shot = result as ScreenshotResult;
    return {
      content: [
        { type: "image", data: shot.base64, mimeType: shot.mediaType },
        { type: "text", text: shot.text ?? `Screenshot ${shot.width}x${shot.height}px` },
      ],
    };
  }
  const body = typeof result === "string" ? result : JSON.stringify(result);
  return text(note ? `${body}\n${note}` : body);
}

function bearer(header: string | undefined): string | undefined {
  return /^Bearer\s+(.+)$/i.exec(header ?? "")?.[1]?.trim();
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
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
