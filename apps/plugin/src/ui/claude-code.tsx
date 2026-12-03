import { useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { claudeMcpAddCommand } from "@9design/shared/protocol";
import { Button } from "./components/ui/button";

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
    <div className="flex flex-col gap-2">
      <textarea
        ref={ref}
        readOnly
        rows={4}
        value={command}
        onFocus={(e) => e.target.select()}
        className="w-full resize-none rounded-md border bg-muted p-2 font-mono text-xs outline-none"
      />
      <Button variant="outline" size="sm" className="self-end" onClick={copy}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "Copied" : "Copy command"}
      </Button>
    </div>
  );
}
