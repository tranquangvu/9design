import { execFile } from "node:child_process";
import type { PairingAnnouncer } from "./server";
import { codeCard } from "./terminal";

/**
 * Where the companion shows a pairing code: in the terminal it runs in, else (the login item on
 * macOS) in a system dialog. Elsewhere there is nowhere to show it, and the token is pasted instead
 * (`9design token`).
 */
export function pairingDisplay(): { announce: PairingAnnouncer; where: "terminal" | "dialog" } | undefined {
  if (process.stdout.isTTY) return { announce: showInTerminal, where: "terminal" };
  if (process.platform === "darwin") return { announce: showInDialog, where: "dialog" };
  return undefined;
}

// How the request ends is logged by the connection (here and in the login item's log file).
const showInTerminal: PairingAnnouncer = (code, expiresInMs) => {
  console.log(codeCard(code, expiresInMs));
};

const showInDialog: PairingAnnouncer = (code, expiresInMs, signal) => {
  // Fixed text and the digits only: nothing from the request reaches the script. The dialog closes
  // itself when the plugin pairs, the code expires or the request ends otherwise.
  const digits = `${code.slice(0, 3)} ${code.slice(3)}`;
  const script = `display dialog "Type this code into the 9design plugin in Figma:\\n\\n${digits}\\n\\nOnly enter it if you just opened the plugin." with title "9design" buttons {"OK"} default button "OK" with icon note giving up after ${Math.ceil(expiresInMs / 1000)}`;
  execFile("osascript", ["-e", script], { signal }, () => {});
};
