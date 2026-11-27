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
      // Never run the real Claude Code from tests. Tests that need it point this at test/fakeClaude.mjs.
      NINEDESIGN_CLAUDE_BIN: join(tmpdir(), "9design-no-claude"),
    },
    testTimeout: 20_000,
  },
});
