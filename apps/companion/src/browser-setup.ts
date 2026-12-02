import { ensureBrowser, installBrowser, onBrowserSetup, type BrowserSetup } from "./html/browser";
import { colors, dim, green, logLine, progressBar, red } from "./terminal";

/**
 * The renderer download in the terminal: one line that fills up (a log line every quarter when the
 * output is a file), then whether it worked.
 */
export function showBrowserDownload(): () => void {
  let lastQuarter = -1;
  const label = `  ${dim("Renderer".padEnd(9))} Downloading Chrome Headless Shell`;
  return onBrowserSetup((s: BrowserSetup) => {
    if (s.state === "downloading") {
      if (colors) return void process.stdout.write(`\r\x1b[2K${label} ${progressBar(s.done, s.total)}`);
      const quarter = s.total ? Math.floor((s.done / s.total) * 4) : 0;
      if (quarter !== lastQuarter) console.log(logLine(`Downloading Chrome Headless Shell: ${quarter * 25}%`));
      lastQuarter = quarter;
      return;
    }
    if (colors) process.stdout.write("\r\x1b[2K");
    if (s.state === "ready")
      console.log(logLine(green("✓ Renderer ready: Chrome Headless Shell (~/.9design/browsers).")));
    if (s.state === "failed")
      console.log(
        logLine(red(`Could not download the renderer: ${s.error}. Install Chrome, or run 9design browser install.`)),
      );
  });
}

/** Start the download in the background when the computer has no browser to render with. */
export function prepareBrowser() {
  const stop = showBrowserDownload();
  void ensureBrowser().finally(stop);
}

/** `9design browser install`: the same download, in the foreground. */
export async function installBrowserNow(): Promise<string> {
  let line = "";
  const path = await installBrowser((done, total) => {
    const next = `\r\x1b[2K  ${progressBar(done, total)}`;
    if (colors && next !== line) process.stdout.write((line = next));
  });
  if (colors) process.stdout.write("\n");
  return path;
}
