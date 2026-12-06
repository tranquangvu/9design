import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { claudeMcpAddCommand } from "@9design/shared";
import { HOME, loadConfig, migrateApiKey } from "./config";
import { htmlToDsl } from "./html";
import { prepareBrowser, installBrowserNow } from "./browser-setup";
import { autoInstallBrowser, browserPool, findBrowser } from "./html/browser";
import { Catalog } from "./providers";
import { pairingDisplay } from "./pairing-display";
import { log, startServer } from "./server";
import { service } from "./service";
import { banner, yellow } from "./terminal";
import { UPDATE_COMMAND, VERSION } from "./version";

const HELP = `9design companion

Usage:
  9design [start]                      Run the companion (default)
  9design token                        Print the pairing token (to paste when the plugin cannot ask here)
  9design models                       List providers and models you can use
  9design model [<provider> <model>]   Show or set the default model (e.g. "model openai gpt-5", "model claude-code opus")
  9design claude-code                  Print the command that registers 9design in a Claude Code terminal
  9design plugin [dir]                 Write 9design's design skills as a Claude Code plugin (default ~/.9design/claude-plugin)
  9design browser [install]            Show the browser used by render_html, or download Chrome Headless Shell
  9design convert <file.html> [width]  Print the DSL that render_html would draw (for debugging)
  9design eval [--model <provider>/<model>] [--limit N] [--only id,id]
                                       Run the design eval (real model calls, costs money) and compare with the last run
  9design service install [--dry-run]  Start the companion at login (macOS)
  9design service uninstall            Remove the login item
  9design doctor                       Check everything 9design depends on (browser, models, port, keys, version)
  9design --version                    Print the version
  9design help                         Show this help

Data directory: ${HOME}`;

const [command = "start", ...args] = process.argv.slice(2);
// Before the config: printing the version touches nothing on disk.
if (command === "--version" || command === "-v" || command === "version") {
  console.log(VERSION);
  process.exit(0);
}
const config = await loadConfig();

switch (command) {
  case "start": {
    await migrateApiKey(config);
    const display = pairingDisplay();
    const server = startServer(config, { ...(display ? { showPairingCode: display.announce } : {}) });
    // The welcome card waits for the model list and the browser, which take a moment.
    const welcome = async () => {
      const [providers, browser] = await Promise.all([
        new Catalog(config).list().catch(() => []),
        findBrowser().catch(() => null),
      ]);
      console.log(
        banner({
          version: VERSION,
          port: config.port,
          home: HOME,
          providers,
          renderer: browser?.path ?? null,
          downloadingRenderer: !browser && autoInstallBrowser(),
          pairing: display?.where ?? "token",
        }),
      );
      // No browser to render with: download one now, so the first design does not wait for it.
      if (!browser && autoInstallBrowser()) prepareBrowser();
      // Nowhere to show a code (a background service off macOS): the token is pasted instead.
      if (!display) console.log(`  Pairing token: ${config.token}\n`);
      void import("./doctor").then(async ({ latestVersion, newer }) => {
        const latest = await latestVersion();
        if (latest && newer(latest, VERSION))
          log(`${yellow("↑")} 9design ${latest} is available (you have ${VERSION}): ${UPDATE_COMMAND}`);
      });
    };
    server.on("listening", () => void welcome());
    server.on("error", (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === "EADDRINUSE"
          ? `Port ${config.port} is already in use, most likely by another 9design companion. Stop that one, or set "port" in ${HOME}/config.json (the plugin connects to 7777).`
          : `Failed to start: ${err.message}`,
      );
      process.exit(1);
    });
    break;
  }
  case "token":
    console.log(config.token);
    break;
  case "models": {
    const catalog = new Catalog(config);
    const providers = await catalog.list(true);
    const def = catalog.defaultModel(providers);
    for (const p of providers) {
      console.log(`${p.id.padEnd(12)} ${p.label} — ${p.status}`);
      for (const m of p.ready ? p.models.slice(0, 15) : []) {
        const mark = def && def.provider === p.id && def.model === m.id ? "*" : " ";
        console.log(`   ${mark} ${m.id}${m.note ? `  (${m.note})` : ""}`);
      }
    }
    break;
  }
  case "model": {
    const catalog = new Catalog(config);
    if (args[0]) {
      await catalog.setDefault({ provider: args[0] as never, model: args[1] ?? "default" });
    }
    const def = catalog.defaultModel(await catalog.list());
    console.log(
      def
        ? `default model: ${def.provider} ${def.model}`
        : "no model set up yet (add a key in the plugin, or sign in to Claude Code / Codex)",
    );
    break;
  }
  case "claude-code":
    console.log(claudeMcpAddCommand(`http://localhost:${config.port}/mcp`, config.token));
    break;
  case "plugin": {
    const { buildClaudePlugin, PLUGIN_NAME } = await import("./claude-plugin");
    const built = await buildClaudePlugin(args[0] ? resolve(args[0]) : undefined);
    console.log(`Wrote ${built.skills.length} skills (${built.files} files) to ${built.pluginDir}\n`);
    console.log("In Claude Code:\n");
    console.log(`  /plugin marketplace add ${built.dir}`);
    console.log(`  /plugin install ${PLUGIN_NAME}@${PLUGIN_NAME}\n`);
    // The skills guide; the canvas tools come from the MCP server, with the token the user adds themselves.
    console.log("To design in Figma from there, register the MCP server too: 9design claude-code");
    break;
  }
  case "browser": {
    if (args[0] === "install") {
      console.log("Downloading Chrome Headless Shell (about 100 MB) into ~/.9design/browsers…");
      console.log(`installed: ${await installBrowserNow()}`);
    } else {
      const b = await findBrowser();
      console.log(
        b ? `render_html uses: ${b.path}` : "No Chrome, Chromium, Edge or Brave found. Run `9design browser install`.",
      );
    }
    break;
  }
  case "convert": {
    if (!args[0]) throw new Error("Usage: 9design convert <file.html> [width]");
    const result = await htmlToDsl({ html: await readFile(args[0], "utf8"), width: Number(args[1] ?? 1440) });
    console.log(JSON.stringify(result, null, 2));
    await browserPool.close();
    break;
  }
  case "eval": {
    const flag = (name: string) => {
      const i = args.indexOf(`--${name}`);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const m = flag("model");
    const slash = m?.indexOf("/") ?? -1;
    const model =
      m && slash > 0 ? { provider: m.slice(0, slash), model: m.slice(slash + 1) } : (config.defaultModel ?? null);
    const { runEval } = await import("./eval");
    await runEval(config, {
      model: model as never,
      ...(flag("limit") ? { limit: Number(flag("limit")) } : {}),
      ...(flag("only") ? { only: flag("only")!.split(",") } : {}),
      ...(flag("out") ? { out: flag("out")! } : {}),
    });
    process.exit(0);
    break; // process.exit does not return; the linter cannot know
  }
  case "doctor": {
    const { doctor } = await import("./doctor");
    const r = await doctor(config);
    console.log(`9design doctor\n\n${r.text}\n`);
    await browserPool.close();
    process.exit(r.checks.some((c) => c.ok === false) ? 1 : 0);
    break; // process.exit does not return; the linter cannot know
  }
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
