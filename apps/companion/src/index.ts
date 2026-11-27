import { claudeMcpAddCommand } from "@9design/shared";
import type { Engine } from "@9design/shared";
import { claudeCodeStatus } from "./claudeCode";
import { HOME, loadConfig, migrateApiKey, saveConfig } from "./config";
import { log, startServer } from "./server";
import { service } from "./service";

const HELP = `9design companion

Usage:
  9design [start]                      Run the companion (default)
  9design token                        Print the pairing token
  9design engine [api|claude-code]     Show or set who answers chats in the plugin
  9design claude-code                  Print the command that registers 9design in a Claude Code terminal
  9design service install [--dry-run]  Start the companion at login (macOS)
  9design service uninstall            Remove the login item
  9design help                         Show this help

Data directory: ${HOME}`;

const [command = "start", ...args] = process.argv.slice(2);
const config = await loadConfig();

switch (command) {
  case "start": {
    await migrateApiKey(config);
    const server = startServer(config);
    server.on("listening", () => {
      log(`companion listening on ws://localhost:${config.port} (plugin) and http://localhost:${config.port}/mcp (Claude Code)`);
      log(`data dir: ${HOME}`);
      log(`engine: ${config.engine ?? "auto"} · API model ${config.model} (effort ${config.effort})`);
      void claudeCodeStatus().then((s) =>
        log(`Claude Code: ${s.installed ? `${s.version}, ${s.loggedIn ? `signed in${s.plan ? ` (${s.plan})` : ""}` : "not signed in"}` : "not found"}`),
      );
      console.log(`\n  Pairing token: ${config.token}\n  Paste it into the 9design plugin in Figma.\n`);
    });
    server.on("error", (err) => {
      console.error(`Failed to start: ${err.message}`);
      process.exit(1);
    });
    break;
  }
  case "token":
    console.log(config.token);
    break;
  case "engine": {
    const value = args[0] as Engine | undefined;
    if (value) {
      if (value !== "api" && value !== "claude-code") {
        console.error('Engine must be "api" or "claude-code".');
        process.exit(1);
      }
      config.engine = value;
      await saveConfig(config);
    }
    console.log(`engine: ${config.engine ?? "auto (API key if saved, otherwise Claude Code)"}`);
    break;
  }
  case "claude-code":
    console.log(claudeMcpAddCommand(`http://localhost:${config.port}/mcp`, config.token));
    break;
  case "service":
    await service(args[0], args.includes("--dry-run"));
    break;
  case "help":
  case "--help":
  case "-h":
    console.log(HELP);
    break;
  default:
    console.error(`Unknown command "${command}".\n\n${HELP}`);
    process.exit(1);
}
