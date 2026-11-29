"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Shell commands with a copy button; lines starting with # are comments and are not copied. */
export function CodeBlock({ lines, compact = false }: { lines: string[]; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const commands = lines.filter((l) => !l.startsWith("#")).join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(commands);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // The clipboard can be blocked (insecure origin, permissions); the text stays selectable.
    }
  };

  return (
    <div className="group relative mt-4 rounded-xl border border-line bg-soft">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={copied ? "Copied" : "Copy commands"}
        className={`absolute top-2.5 right-2.5 flex items-center ${compact ? "size-7" : "size-8"} justify-center rounded-lg border border-line bg-paper text-muted transition-colors hover:text-ink`}
      >
        {copied ? <Check className="size-4 text-brand" /> : <Copy className="size-4" />}
      </button>
      <pre
        className={`overflow-x-auto font-mono leading-7 ${compact ? "p-3.5 pr-11 text-[12px]" : "p-4 pr-14 text-[13px]"}`}
      >
        {lines.map((line, i) => (
          <div key={i} className={line.startsWith("#") ? "text-faint" : "text-ink"}>
            {line.startsWith("#") ? (
              line
            ) : (
              <>
                <span className="text-faint select-none">$ </span>
                {line}
              </>
            )}
          </div>
        ))}
      </pre>
    </div>
  );
}
