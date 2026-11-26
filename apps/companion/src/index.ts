import { claudeMcpAddCommand } from "@9design/shared";
import { HOME, loadConfig, migrateApiKey } from "./config";
import { log, startServer } from "./server";
import { service } from "./service";

const HELP = `9design companion

Usage:
  9design [start]                      Run the companion (default)
  9design token                        Print the pairing token
  9design claude-code                  Print the command that connects Claude Code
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
      log(`model: ${config.model} (effort ${config.effort})`);
      console.log(`\n  Pairing token: ${config.token}\n  Paste it into the 9design plugin in Figma.\n`);
      console.log(`  Use your Claude subscription via Claude Code instead of an API key:\n    ${claudeMcpAddCommand(`http://localhost:${config.port}/mcp`, config.token)}\n`);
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
