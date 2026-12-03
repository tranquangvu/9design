import { describe, expect, it } from "vitest";
import { launchSpec, shimScript } from "../src/cli/launcher";

/**
 * Windows installs the CLIs as a `.cmd` shim, which Node will not spawn without a shell — and a
 * shell would mangle Codex's developer instructions (one argument with quotes and newlines). The
 * shim names the CLI's own script, so that is what gets run, with this Node.
 */

const claudeShim = `@ECHO off
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\\node.exe" (
  SET "_prog=%dp0%\\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%~dp0\\..\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*
`;

describe("Windows npm shims", () => {
  it("finds the script the shim runs", () => {
    expect(shimScript(claudeShim)).toBe("..\\node_modules\\@anthropic-ai\\claude-code\\cli.js");
    expect(shimScript('node  "%~dp0\\..\\node_modules\\@openai\\codex\\bin\\codex.js" %*')).toBe(
      "..\\node_modules\\@openai\\codex\\bin\\codex.js",
    );
  });

  it("says nothing when the shim runs a real executable", () => {
    expect(shimScript('"%~dp0\\codex.exe" %*')).toBeNull();
    expect(shimScript("")).toBeNull();
  });

  it("spawns the binary itself everywhere but Windows", async () => {
    expect(await launchSpec("/usr/local/bin/claude")).toEqual({ file: "/usr/local/bin/claude", prefix: [] });
    // A .cmd path on a machine that is not Windows is still spawned as it is.
    expect(await launchSpec("C:\\npm\\claude.cmd")).toEqual({ file: "C:\\npm\\claude.cmd", prefix: [] });
  });
});
