import { HOME, loadConfig } from "./config";
import { log, startServer } from "./server";

const command = process.argv[2] ?? "start";
const config = await loadConfig();

if (command === "token") {
  console.log(config.token);
} else if (command === "start") {
  const wss = startServer(config);
  wss.on("listening", () => {
    log(`companion listening on ws://localhost:${config.port}`);
    log(`data dir: ${HOME}`);
    log(`model: ${config.model} (effort ${config.effort})`);
    console.log(`\n  Pairing token: ${config.token}\n  Paste it into the 9design plugin in Figma.\n`);
  });
  wss.on("error", (err) => {
    console.error(`Failed to start: ${err.message}`);
    process.exit(1);
  });
} else {
  console.error(`Unknown command "${command}". Usage: 9design [start|token]`);
  process.exit(1);
}
