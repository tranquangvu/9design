import { execFile } from "node:child_process";
import { createInterface } from "node:readline/promises";
import type { PairingApprover } from "./server";

const QUESTION = "The 9design plugin in Figma wants to connect to this companion.";
const HINT = "Only allow it if you just opened the plugin.";

/**
 * How the companion asks the user to allow a plugin that has no token yet: in the terminal it runs
 * in, else (the login item on macOS) in a system dialog. Elsewhere there is nobody to ask, and the
 * token has to be pasted (`9design token`).
 */
export function pairingApprover(): PairingApprover | undefined {
  if (process.stdin.isTTY && process.stdout.isTTY) return askInTerminal;
  if (process.platform === "darwin") return askInDialog;
  return undefined;
}

async function askInTerminal(signal: AbortSignal): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`\n  ${QUESTION}\n  ${HINT}\n  Allow? [y/N] `, { signal });
    const yes = /^y(es)?$/i.test(answer.trim());
    console.log(yes ? "  Allowed.\n" : "  Refused.\n");
    return yes;
  } catch {
    console.log("\n  The request was withdrawn or timed out.\n");
    return false;
  } finally {
    rl.close();
  }
}

function askInDialog(signal: AbortSignal): Promise<boolean> {
  // Fixed text only: nothing from the request reaches the script. "Deny" is the default and the
  // cancel button, so a stray Return never allows a request.
  const script = `display dialog "${QUESTION}\\n\\n${HINT}" with title "9design" buttons {"Deny", "Allow"} default button "Deny" cancel button "Deny" with icon caution`;
  return new Promise((resolve) => {
    execFile("osascript", ["-e", script], { signal }, (err, stdout) => {
      resolve(!err && /button returned:Allow/.test(stdout));
    });
  });
}
