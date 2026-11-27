import { useRef, useState } from "preact/hooks";
import { claudeMcpAddCommand } from "@9design/shared";

/** Copyable `claude mcp add` command for driving 9design from a Claude Code terminal. */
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
