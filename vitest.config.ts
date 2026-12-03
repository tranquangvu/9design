import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    env: {
      // Isolate tests from the real ~/.9design and the OS keychain.
      NINEDESIGN_HOME: join(tmpdir(), `9design-test-${process.pid}`),
      NINEDESIGN_KEYCHAIN: "off",
      // Never run the real CLIs from tests. Tests that need them point these at test/fake-*.mjs.
      NINEDESIGN_CLAUDE_BIN: join(tmpdir(), "9design-no-claude"),
      NINEDESIGN_CODEX_BIN: join(tmpdir(), "9design-no-codex"),
      // One Claude Code process per turn (the fake CLI's log counts runs) unless a test keeps it warm.
      NINEDESIGN_CLI_KEEPALIVE: "off",
      // render_html tests use the local Chrome when there is one, without fetching Google Fonts.
      NINEDESIGN_HTML_FONTS: "off",
      // No automatic design review unless a test turns it on (set_auto_review).
      NINEDESIGN_AUTO_REVIEW: "off",
      // Plans are built without waiting for approval unless a test turns the gate on (set_approve_plans).
      NINEDESIGN_APPROVE_PLANS: "off",
      // No edit tracking (extra get_selection calls) unless a test turns it on.
      NINEDESIGN_EDIT_TRACKING: "off",
      // No team kit sync (kit_read/kit_write calls) in tests.
      NINEDESIGN_KIT: "off",
      // No check for a newer published companion (network).
      NINEDESIGN_UPDATE_CHECK: "off",
      // No background walk of the reference sites.
      NINEDESIGN_REFERENCE_SYNC: "off",
      // No default design system written before a test's first design (apply_design_system and render calls).
      NINEDESIGN_AUTO_DESIGN_SYSTEM: "off",
      // Never download Chrome Headless Shell in tests (render tests use a local browser or are skipped).
      NINEDESIGN_AUTO_BROWSER: "off",
      // No Chrome launched ahead of a turn's first render (tests that render launch it themselves).
      NINEDESIGN_BROWSER_PREWARM: "off",
      // Icons are never fetched from Iconify in tests (a closed local port); tests that need icons serve their own.
      NINEDESIGN_ICONIFY_URL: "http://127.0.0.1:9",
    },
    testTimeout: 20_000,
  },
});
