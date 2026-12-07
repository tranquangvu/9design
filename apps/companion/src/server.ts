import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { WebSocketServer } from "ws";

import { HOME, type Config } from "./config";
import { handleMcpRequest, PluginHub } from "./mcp";
import { Catalog } from "./providers";
import { loadReferenceLinks } from "./reference";
import { startReferenceSync } from "./reference-library";
import { Connection } from "./server/connection";
import { PairingGate, type PairingAnnouncer } from "./server/pairing";
import { log } from "./server/util";

export { COMMANDS_HELP } from "./server/command-prompts";
export { Connection, type TurnOptions } from "./server/connection";
export type { PairingAnnouncer } from "./server/pairing";
export { log };

const MAX_PAYLOAD = 32 * 1024 * 1024; // screenshots come back through here

/**
 * Figma plugin iframes have an opaque ("null") origin. Real websites send their
 * own origin, so rejecting those blocks drive-by connections from browser tabs.
 * The pairing token (or the pairing code shown on this side) is still the actual security boundary.
 */
const ALLOWED_ORIGINS = new Set([undefined, "null", "https://www.figma.com", "https://figma.com"]);

/**
 * One port, two endpoints:
 *  - WebSocket for the Figma plugin
 *  - POST /mcp (Streamable HTTP) for external agents such as the user's own Claude Code
 */
export interface ServerOptions {
  /** Shows a pairing code to the user (terminal or dialog); without it, the token must be pasted. */
  showPairingCode?: PairingAnnouncer;
  pairingTimeoutMs?: number;
  pairingCooldownMs?: number;
  /** Tests pick the code. */
  pairingCode?: () => string;
}

export function startServer(config: Config, opts: ServerOptions = {}): Server {
  const hub = new PluginHub();
  const catalog = new Catalog(config);
  const pairing = new PairingGate(opts.showPairingCode ?? null, {
    timeoutMs: opts.pairingTimeoutMs,
    cooldownMs: opts.pairingCooldownMs,
    code: opts.pairingCode,
    log,
  });
  const http = createServer();
  const port = () => (http.address() as AddressInfo | null)?.port ?? config.port;

  http.on("request", (req, res) => {
    if (req.url?.split("?")[0] === "/mcp")
      // A failing request answers 500; it must never take the companion (and every open plugin) down.
      return void handleMcpRequest(req, res, { config, hub, port: port() }).catch((err: unknown) => {
        if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
        res.end(err instanceof Error ? err.message : "MCP request failed");
      });
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ origin }: { origin?: string }) => ALLOWED_ORIGINS.has(origin),
  });
  wss.on("connection", (ws) => new Connection(ws, config, hub, catalog, port, pairing));
  // ws re-emits the HTTP server's errors (a port in use) here; whoever started the server reports them.
  wss.on("error", () => undefined);

  // Per-turn files (MCP token, prompt) left by a companion that was killed mid-turn. Only once
  // this process owns the port: another live companion sharing the data dir keeps its files.
  http.once("listening", () => void rm(join(HOME, "run"), { recursive: true, force: true }).catch(() => undefined));
  http.listen(config.port, "127.0.0.1");

  // The companion runs in the background (login item): this is where the reference library is kept fresh.
  const stopSync = startReferenceSync({
    enabled: () => config.referenceSync !== false,
    links: loadReferenceLinks,
    log,
  });
  http.once("close", stopSync);
  return http;
}
