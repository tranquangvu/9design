import type * as Browsers from "@puppeteer/browsers";
import type * as FsPromises from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No browser on this "computer", and a download that is simulated: nothing touches the network.
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof FsPromises>()),
  access: () => Promise.reject(new Error("ENOENT")),
}));
const install = vi.fn();
vi.mock("@puppeteer/browsers", async (original) => ({
  ...(await original<typeof Browsers>()),
  getInstalledBrowsers: async () => [],
  detectBrowserPlatform: () => "mac_arm",
  resolveBuildId: async () => "131.0.0.0",
  install: (opts: unknown) => install(opts),
}));

const { autoInstallBrowser, ensureBrowser, onBrowserSetup } = await import("../src/html/browser");

describe("the renderer download on a computer without a browser", () => {
  beforeEach(() => void (process.env.NINEDESIGN_AUTO_BROWSER = "on"));
  afterEach(() => {
    process.env.NINEDESIGN_AUTO_BROWSER = "off";
    install.mockReset();
  });

  it("downloads Chrome Headless Shell once, reporting whole percents, then uses it", async () => {
    install.mockImplementation(async (opts: { downloadProgressCallback: (d: number, t: number) => void }) => {
      for (const done of [0, 10, 11, 50, 100]) opts.downloadProgressCallback(done, 100);
      return { executablePath: "/home/u/.9design/browsers/chrome-headless-shell" };
    });
    const states: string[] = [];
    const stop = onBrowserSetup((s) => states.push(s.state === "downloading" ? `${s.done}%` : s.state));

    // Two renders at once share one download.
    const [a, b] = await Promise.all([ensureBrowser(), ensureBrowser()]);
    stop();
    expect(install).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ path: "/home/u/.9design/browsers/chrome-headless-shell", shell: true });
    expect(b).toEqual(a);
    expect(states).toEqual(["0%", "10%", "11%", "50%", "100%", "ready"]);
  });

  it("reports a failed download and does not try again on every render", async () => {
    install.mockRejectedValue(new Error("offline"));
    const states: string[] = [];
    const stop = onBrowserSetup((s) => states.push(s.state === "failed" ? `failed: ${s.error}` : s.state));
    expect(await ensureBrowser()).toBeNull();
    expect(await ensureBrowser()).toBeNull();
    stop();
    expect(install).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe("failed: offline");
  });

  it("stays off when switched off or when a browser is named", () => {
    process.env.NINEDESIGN_AUTO_BROWSER = "off";
    expect(autoInstallBrowser()).toBe(false);
    process.env.NINEDESIGN_AUTO_BROWSER = "on";
    process.env.NINEDESIGN_CHROME_BIN = "/opt/chrome";
    expect(autoInstallBrowser()).toBe(false);
    delete process.env.NINEDESIGN_CHROME_BIN;
    expect(autoInstallBrowser()).toBe(true);
  });
});
