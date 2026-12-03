import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * What to actually spawn for a CLI the user installed.
 *
 * Everywhere but Windows that is the binary itself. On Windows, npm writes a `claude.cmd` /
 * `codex.cmd` shim instead of an executable, and Node refuses to spawn a `.cmd` without a shell
 * (CVE-2024-27980). A shell is not an option here: Codex's developer instructions are one argument
 * holding quotes and newlines, and `cmd.exe` would mangle them.
 *
 * The shim is a two-line batch file that runs the CLI's own entry script with Node, so that is what
 * we run — same program, same public flags, no shell:
 *
 *     @IF EXIST "%~dp0\node.exe" (
 *       "%~dp0\node.exe"  "%~dp0\..\node_modules\@anthropic-ai\claude-code\cli.js" %*
 *     ) ELSE (
 *       node  "%~dp0\..\node_modules\@anthropic-ai\claude-code\cli.js" %*
 *     )
 */

export interface Launch {
  /** The executable to spawn. */
  file: string;
  /** Arguments that come before the CLI's own (the entry script, when Node runs it). */
  prefix: string[];
}

const SHIM = /\.(cmd|bat)$/i;

/** The script a Windows npm shim runs, relative to the shim's folder, or null if it names none. */
export function shimScript(text: string): string | null {
  // "%~dp0\..\node_modules\pkg\cli.js" — the first .js path the shim passes on.
  const match = /"%~dp0\\((?:[^"\n]*?)\.(?:js|mjs|cjs))"/i.exec(text) ?? /%~dp0\\(\S+?\.(?:js|mjs|cjs))\b/i.exec(text);
  return match?.[1] ?? null;
}

/** How to spawn `bin`: itself, or (a Windows shim) the script it points at, run with this Node. */
export async function launchSpec(bin: string): Promise<Launch> {
  if (process.platform !== "win32" || !SHIM.test(bin)) return { file: bin, prefix: [] };
  const text = await readFile(bin, "utf8").catch(() => "");
  const script = shimScript(text);
  // No script found: spawn the shim as it is and let the error say so, rather than guess.
  return script ? { file: process.execPath, prefix: [resolve(dirname(bin), script)] } : { file: bin, prefix: [] };
}
