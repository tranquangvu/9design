import { stat } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { HOME, resolveFigmaToken, resolvePhotoKeys, type Config } from "./config";
import { findBrowser } from "./html/browser";
import { Catalog } from "./providers";
import { readKeychain } from "./secrets";
import { UPDATE_COMMAND, VERSION } from "./version";

/**
 * `9design doctor`: everything the companion depends on, checked in one go,
 * with the fix for each problem. Nothing is changed.
 */

interface Check {
  ok: boolean | "warn";
  label: string;
  detail: string;
}

export async function doctor(config: Config): Promise<{ checks: Check[]; text: string }> {
  const checks: Check[] = [];
  const add = (ok: Check["ok"], label: string, detail: string) => checks.push({ ok, label, detail });

  const major = Number(process.versions.node.split(".")[0]);
  add(
    major >= 20,
    "Node.js",
    major >= 20
      ? `v${process.versions.node}`
      : `v${process.versions.node}: 9design needs Node 20 or newer (nodejs.org)`,
  );

  const browser = await findBrowser();
  add(
    !!browser,
    "Browser for render_html",
    browser ? browser.path : "none found: install Chrome, or run `9design browser install`",
  );

  const providers = await new Catalog(config).list(true);
  const ready = providers.filter((p) => p.ready);
  add(
    ready.length > 0,
    "Models",
    ready.length
      ? ready.map((p) => p.label).join(", ")
      : "none ready: sign in to Claude Code (`claude`) or Codex, or add an API key in the plugin (Models)",
  );
  for (const p of providers.filter((x) => x.kind === "cli")) add(p.ready ? true : "warn", p.label, p.status);

  const port = await portState(config.port);
  add(
    port !== "error",
    `Port ${config.port}`,
    port === "free"
      ? "free (the companion is not running)"
      : port === "busy"
        ? "in use (the companion is probably running: that is fine)"
        : "unavailable",
  );

  try {
    const s = await stat(HOME);
    const mode = s.mode & 0o777;
    add(
      mode === 0o700 ? true : "warn",
      "Data directory",
      `${HOME} (${mode.toString(8)})${mode === 0o700 ? "" : ": expected 700, run chmod 700"}`,
    );
  } catch {
    add("warn", "Data directory", `${HOME} does not exist yet (created on first start)`);
  }
  try {
    const s = await stat(join(HOME, "config.json"));
    add(
      (s.mode & 0o077) === 0 ? true : "warn",
      "config.json permissions",
      (s.mode & 0o077) === 0 ? "private (600)" : "readable by others: run chmod 600 ~/.9design/config.json",
    );
  } catch {
    // no config yet
  }

  const keychain =
    process.env.NINEDESIGN_KEYCHAIN === "off"
      ? null
      : await readKeychain("9design-doctor-probe")
          .then(() => true)
          .catch(() => false);
  add(
    keychain === null ? "warn" : keychain,
    "OS keychain",
    keychain === null
      ? "disabled (NINEDESIGN_KEYCHAIN=off): keys are kept in config.json"
      : keychain
        ? "available: keys are stored there"
        : "unavailable: keys fall back to config.json (600)",
  );

  const photos = await resolvePhotoKeys(config);
  add(
    photos.unsplash || photos.pexels ? true : "warn",
    "Photos",
    photos.unsplash || photos.pexels
      ? [photos.unsplash && "Unsplash", photos.pexels && "Pexels"].filter(Boolean).join(", ")
      : "no Unsplash/Pexels key: placeholder photos (Models → Photos)",
  );
  add(
    (await resolveFigmaToken(config)) ? true : "warn",
    "Figma comments",
    (await resolveFigmaToken(config)) ? "token set" : "no token: /comments is off (Models → Figma comments)",
  );

  const latest = await latestVersion();
  add(
    !latest || latest === VERSION ? true : "warn",
    "Version",
    latest && latest !== VERSION ? `${VERSION}, ${latest} available: run \`${UPDATE_COMMAND}\`` : VERSION,
  );

  const icon = (ok: Check["ok"]) => (ok === true ? "✓" : ok === "warn" ? "!" : "✗");
  const text = checks.map((c) => `${icon(c.ok)} ${c.label.padEnd(26)} ${c.detail}`).join("\n");
  return { checks, text };
}

function portState(port: number): Promise<"free" | "busy" | "error"> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", (err: NodeJS.ErrnoException) => resolve(err.code === "EADDRINUSE" ? "busy" : "error"));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve("free")));
  });
}

/** The newest published version, or null when unknown (offline, not published, or NINEDESIGN_UPDATE_CHECK=off). */
export async function latestVersion(): Promise<string | null> {
  if (process.env.NINEDESIGN_UPDATE_CHECK === "off") return null;
  try {
    const res = await fetch("https://registry.npmjs.org/@9design%2Fcompanion/latest", {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const v = ((await res.json()) as { version?: string }).version;
    return v && /^\d+\.\d+\.\d+/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** a > b for x.y.z versions. */
export function newer(a: string, b: string): boolean {
  const pa = a.split(".").map(Number),
    pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}
