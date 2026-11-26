import { useRef, useState } from "preact/hooks";
import { claudeMcpAddCommand } from "@9design/shared";
import type { ComponentChildren } from "preact";

/**
 * "Use your Claude subscription": the user runs their own Claude Code (signed in
 * with their own plan) and registers the companion as a local MCP server.
 * 9design never handles Claude.ai credentials.
 */
export function CopyCommand({ url, token }: { url: string; token: string }) {
  const command = claudeMcpAddCommand(url, token);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = () => {
    // navigator.clipboard is often blocked in the plugin iframe; execCommand still works.
    ref.current?.select();
    setCopied(document.execCommand("copy"));
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div class="command">
      <textarea ref={ref} readOnly rows={4} value={command} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />
      <button class="ghost" onClick={copy}>
        {copied ? "Copied" : "Copy command"}
      </button>
    </div>
  );
}

export function ClaudeCodeSteps({ command }: { command: ComponentChildren }) {
  return (
    <ol class="steps">
      <li>
        Sign in to Claude Code with your Claude plan (<code>claude</code>, then <code>/login</code>).
      </li>
      <li>Run this once in a terminal (keep the companion running):</li>
      {command}
      <li>In Claude Code, ask for a design, e.g. “Use 9design to design a settings screen in my open Figma file”.</li>
    </ol>
  );
}

export function ClaudeCodeCard({ command, onUseApiKey }: { command: ComponentChildren; onUseApiKey: () => void }) {
  return (
    <footer class="claude-code">
      <strong>Driven by Claude Code</strong>
      <ClaudeCodeSteps command={command} />
      <button class="ghost" onClick={onUseApiKey}>
        Use an API key and chat here instead
      </button>
    </footer>
  );
}
