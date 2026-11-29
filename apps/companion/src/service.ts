import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { HOME } from "./config";

/**
 * Run the companion in the background at login (macOS launchd user agent).
 * Other platforms get printed instructions instead.
 */

const LABEL = "dev.9design.companion";
const PLIST = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const run = promisify(execFile);

function plist(entry: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const args = [process.execPath, ...process.execArgv, entry, "start"]
    .map((a) => `    <string>${esc(a)}</string>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${esc(join(HOME, "companion.log"))}</string>
  <key>StandardErrorPath</key><string>${esc(join(HOME, "companion.log"))}</string>
</dict>
</plist>
`;
}

export async function service(action: string | undefined, dryRun: boolean): Promise<void> {
  const entry = resolve(process.argv[1]!);
  if (process.platform !== "darwin") {
    console.log(
      `Automatic service install is only implemented for macOS.\nRun this at login instead:\n  ${process.execPath} ${entry} start`,
    );
    return;
  }
  const uid = String(process.getuid?.() ?? "");
  if (action === "install") {
    const xml = plist(entry);
    if (dryRun) return void console.log(`Would write ${PLIST}:\n\n${xml}`);
    await mkdir(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
    await writeFile(PLIST, xml);
    await run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]).catch(() => {}); // replace a previous install
    await run("launchctl", ["bootstrap", `gui/${uid}`, PLIST]);
    console.log(`Installed. The companion now starts at login. Logs: ${join(HOME, "companion.log")}`);
  } else if (action === "uninstall") {
    if (dryRun) return void console.log(`Would remove ${PLIST}`);
    await run("launchctl", ["bootout", `gui/${uid}/${LABEL}`]).catch(() => {});
    await rm(PLIST, { force: true });
    console.log("Uninstalled.");
  } else {
    console.log("Usage: 9design service <install|uninstall> [--dry-run]");
  }
}
