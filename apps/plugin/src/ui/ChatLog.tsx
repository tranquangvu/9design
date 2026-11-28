import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CheckIcon, ChevronRightIcon, Loader2Icon, XIcon } from "lucide-react";
import { foldRepeats } from "./activity";
import { cn } from "./lib/utils";
import { parseMarkdown, type Inline } from "./markdown";

/**
 * The chat transcript. A long session has hundreds of rows, and a reply streams in as dozens of
 * updates a second, so the list is virtualized (only the rows in view are in the document) and
 * its rows are memoized (an update re-renders the one row that changed).
 */

export type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "tool"; callId: string; name: string; label: string; state: "running" | "ok" | "error" }
  | { kind: "error" | "info"; text: string };

type ToolItem = Extract<ChatItem, { kind: "tool" }>;
type ChatGroup = { kind: "run"; steps: ToolItem[]; key: number } | { kind: "item"; item: Exclude<ChatItem, { kind: "tool" }>; key: number };

/** Space between rows (the gap-3 of the content around the list). */
const ROW_GAP = 12;

/**
 * `scrollRef`: the element that scrolls (the ScrollArea viewport). The list may have content above
 * it in that element (alerts) and below it (the working line, the draft): it measures where it starts.
 */
export function ChatLog({ items, working, scrollRef }: { items: ChatItem[]; working: boolean; scrollRef: RefObject<HTMLDivElement | null> }) {
  const rows = useMemo(() => groupItems(items), [items]);
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  // What sits above the list can appear or go at any time (an update notice, the getting-started card).
  useLayoutEffect(() => {
    const top = listRef.current?.offsetTop ?? 0;
    if (top !== scrollMargin) setScrollMargin(top);
  });
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    // A guess for rows not measured yet; every row in view is measured (replies and tool runs vary a lot).
    estimateSize: () => 48,
    getItemKey: (index) => rows[index]!.key,
    gap: ROW_GAP,
    overscan: 6,
    scrollMargin,
  });
  if (!rows.length) return null;
  return (
    <div ref={listRef} className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) => {
        const g = rows[v.index]!;
        return (
          <div key={v.key} data-index={v.index} ref={virtualizer.measureElement} className="absolute top-0 left-0 flex w-full flex-col" style={{ transform: `translateY(${v.start - scrollMargin}px)` }}>
            {g.kind === "run" ? <ToolRun steps={g.steps} live={working && v.index === rows.length - 1} /> : <ChatRow item={g.item} />}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Keeps a scrolling element at its bottom while its content grows (a streaming reply, rows being
 * measured, the draft image), unless the user scrolled up to read. Returns a function that goes
 * back to the bottom and follows again (the user sent a prompt).
 */
export function useStickToBottom(scrollRef: RefObject<HTMLDivElement | null>): () => void {
  const atBottom = useRef(true);
  const toBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [scrollRef]);
  useEffect(() => {
    const el = scrollRef.current;
    const content = el?.firstElementChild;
    if (!el || !content) return;
    // Scroll events also come from the list itself (rows change height as they are measured), so
    // leaving the bottom only counts when the user is the one scrolling: wheel, touch, keys, the scrollbar.
    let userUntil = 0;
    let pressed = false;
    const user = () => {
      userUntil = performance.now() + 300;
    };
    const down = () => {
      pressed = true;
    };
    const up = () => {
      pressed = false;
      user();
    };
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) atBottom.current = true;
      else if (pressed || performance.now() < userUntil) atBottom.current = false;
    };
    const grown = new ResizeObserver(() => {
      if (atBottom.current) toBottom();
    });
    const root = el.parentElement ?? el;
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", user, { passive: true });
    el.addEventListener("touchmove", user, { passive: true });
    el.addEventListener("keydown", user);
    // The scrollbar is a sibling of the viewport.
    root.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    grown.observe(content);
    grown.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", user);
      el.removeEventListener("touchmove", user);
      el.removeEventListener("keydown", user);
      root.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      grown.disconnect();
    };
    // The viewport mounts with the chat screen, after the first renders (setup, loading).
  }, [scrollRef, scrollRef.current, toBottom]);
  return useCallback(() => {
    atBottom.current = true;
    toBottom();
  }, [toBottom]);
}

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.t === "bold" ? <strong key={i} className="font-semibold">{p.v}</strong> : p.t === "code" ? <code key={i} className="rounded bg-muted px-1 font-mono text-[12px]">{p.v}</code> : <span key={i}>{p.v}</span>,
      )}
    </>
  );
}

/** Assistant replies: the Markdown subset models use (see markdown.ts), as React elements. */
const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <>
      {blocks.map((b, i) =>
        b.k === "code" ? (
          <pre key={i} className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap">{b.v}</pre>
        ) : b.k === "table" ? (
          <div key={i} className="overflow-x-auto">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr>{b.head.map((c, j) => <th key={j} className="border-b px-1.5 py-1 text-left font-medium"><InlineText parts={c} /></th>)}</tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="border-b px-1.5 py-1 align-top"><InlineText parts={c} /></td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ) : (
          <p key={i} className="whitespace-pre-wrap"><InlineText parts={b.inline} /></p>
        ),
      )}
    </>
  );
});

/** One message. Memoized: while a reply streams, only the row that grows renders again. */
const ChatRow = memo(function ChatRow({ item }: { item: Exclude<ChatItem, { kind: "tool" }> }) {
  switch (item.kind) {
    case "user":
      return <div className="max-w-[85%] self-end rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap break-words">{item.text}</div>;
    case "assistant":
      return (
        <div className="flex flex-col gap-1 text-sm break-words">
          {item.model && <span className="text-[11px] text-muted-foreground">{item.model}</span>}
          <Markdown text={item.text} />
        </div>
      );
    case "error":
      return <div className="text-sm whitespace-pre-wrap text-destructive-foreground">{item.text}</div>;
    case "info":
      return <div className="text-xs whitespace-pre-wrap text-muted-foreground">{item.text}</div>;
  }
});

/** A run of tool steps: plain-language lines, repeats folded, a finished run collapsed to one line. */
const ToolRun = memo(
  function ToolRun({ steps, live }: { steps: ToolItem[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const lines = foldRepeats(steps.map((t) => ({ label: t.label, name: t.name, state: t.state })));
  const failed = steps.filter((t) => t.state === "error").length;
  const running = steps.some((t) => t.state === "running");
  // Long finished runs fold into one line; the live one stays open so the user sees progress.
  if (!live && !running && lines.length > 3 && !open)
    return (
      <button className="flex items-center gap-1.5 self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)}>
        <CheckIcon className="size-3 text-success" />
        {steps.length} steps{failed ? ` · ${failed} failed` : ""}
        <ChevronRightIcon className="size-3" />
      </button>
    );
  const shown = live && lines.length > 6 && !open ? lines.slice(-6) : lines;
  return (
    <div className="flex flex-col gap-1">
      {shown.length < lines.length && (
        <button className="self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(true)}>
          {lines.length - shown.length} earlier steps
        </button>
      )}
      {shown.map((l, i) => (
        <div key={i} title={l.name} className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", l.state === "error" && "text-destructive-foreground")}>
          {l.state === "running" ? <Loader2Icon className="size-3 animate-spin" /> : l.state === "ok" ? <CheckIcon className="size-3 text-success" /> : <XIcon className="size-3" />}
          <span className="truncate">
            {l.label}
            {l.count > 1 && <span className="text-muted-foreground/70"> ×{l.count}</span>}
          </span>
        </div>
      ))}
      {!live && !running && lines.length > 3 && open && (
        <button className="self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)}>
          Hide steps
        </button>
      )}
    </div>
  );
},
  // Grouping makes a new array on every change of the chat; the steps inside are the same objects unless one changed.
  (a, b) => a.live === b.live && a.steps.length === b.steps.length && a.steps.every((s, i) => s === b.steps[i]),
);

/** Chat items with consecutive tool steps grouped into runs. */
export function groupItems(items: ChatItem[]): ChatGroup[] {
  const out: ChatGroup[] = [];
  items.forEach((it, i) => {
    const last = out[out.length - 1];
    if (it.kind === "tool") {
      if (last?.kind === "run") last.steps.push(it);
      else out.push({ kind: "run", steps: [it], key: i });
    } else out.push({ kind: "item", item: it, key: i });
  });
  return out;
}
