import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  BookmarkIcon,
  BoxIcon,
  ChartColumnIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CodeXmlIcon,
  CompassIcon,
  ComponentIcon,
  CopyIcon,
  EyeIcon,
  FileTextIcon,
  FolderTreeIcon,
  GlobeIcon,
  HistoryIcon,
  ImageIcon,
  InfoIcon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  Loader2Icon,
  MessageSquareReplyIcon,
  MessageSquareTextIcon,
  MousePointer2Icon,
  MousePointerClickIcon,
  NetworkIcon,
  PaintbrushIcon,
  PaletteIcon,
  PencilIcon,
  PenToolIcon,
  PlugIcon,
  RouteIcon,
  SendHorizontalIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SplitIcon,
  SquareMousePointerIcon,
  StickyNoteIcon,
  TypeIcon,
  WorkflowIcon,
  WrenchIcon,
  type LucideIcon,
  ScanSearchIcon,
  StampIcon,
  StarIcon,
  Table2Icon,
} from "lucide-react";
import type { JobSummary } from "@9design/shared";
import { foldRepeats, summarizeRun, type ToolLine } from "./activity";
import { cn } from "./lib/utils";
import { parseMarkdown, type Block, type Inline, type ListBlock } from "./markdown";

/**
 * The chat transcript. A long session has hundreds of rows, and a reply streams in as dozens of
 * updates a second, so the list is virtualized (only the rows in view are in the document) and
 * its rows are memoized (an update re-renders the one row that changed).
 */

export type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string }
  | { kind: "tool"; callId: string; name: string; label: string; detail?: string; state: "running" | "ok" | "error" }
  | { kind: "error" | "info"; text: string }
  /** The recap when a prompt's whole job is over (turn, flow, review). */
  | { kind: "summary"; summary: JobSummary };

type ToolItem = Extract<ChatItem, { kind: "tool" }>;
type ChatGroup =
  | { kind: "run"; steps: ToolItem[]; key: number }
  /** showModel: the first reply after a prompt names the model that wrote it. */
  | { kind: "item"; item: Exclude<ChatItem, { kind: "tool" }>; key: number; showModel?: boolean };

/** Space between rows (the gap of the content around the list). */
const ROW_GAP = 14;

/**
 * `scrollElement`: the element that scrolls (the ScrollArea viewport). The list may have content above
 * it in that element (alerts) and below it (the working line, the draft): it measures where it starts.
 */
export function ChatLog({
  items,
  working,
  scrollElement,
}: {
  items: ChatItem[];
  working: boolean;
  scrollElement: HTMLDivElement | null;
}) {
  const rows = useMemo(() => groupItems(items), [items]);
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const hasRows = rows.length > 0;

  // What sits above the list can appear or go at any time (an update notice, the getting-started card),
  // and that resizes the column the list is in: measure where the list starts whenever it does.
  useLayoutEffect(() => {
    const list = listRef.current;
    const column = list?.parentElement;
    if (!list || !column) return;

    const measure = () => setScrollMargin(list.offsetTop);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, [hasRows]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollElement,
    // A guess for rows not measured yet; every row in view is measured (replies and tool runs vary a lot).
    estimateSize: () => 48,
    getItemKey: (index) => rows[index]!.key,
    gap: ROW_GAP,
    overscan: 6,
    scrollMargin,
  });
  if (!hasRows) return null;

  return (
    <div ref={listRef} className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) => {
        const g = rows[v.index]!;
        return (
          <div
            key={v.key}
            data-index={v.index}
            ref={virtualizer.measureElement}
            className="absolute top-0 left-0 flex w-full flex-col"
            style={{ transform: `translateY(${v.start - scrollMargin}px)` }}
          >
            {g.kind === "run" ? (
              <ToolRun steps={g.steps} live={working && v.index === rows.length - 1} />
            ) : (
              <ChatRow item={g.item} showModel={!!g.showModel} />
            )}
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
 *
 * `el` is the element itself (from a callback ref), so the listeners move with it when the chat
 * screen mounts again.
 */
export function useStickToBottom(el: HTMLDivElement | null): () => void {
  const atBottom = useRef(true);
  const toBottom = useCallback(() => {
    if (el) el.scrollTop = el.scrollHeight;
  }, [el]);

  useEffect(() => {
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
  }, [el, toBottom]);

  return useCallback(() => {
    atBottom.current = true;
    toBottom();
  }, [toBottom]);
}

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.t) {
          case "bold":
            return (
              <strong key={i} className="font-semibold">
                {p.v}
              </strong>
            );
          case "italic":
            return <em key={i}>{p.v}</em>;
          case "strike":
            return (
              <s key={i} className="text-muted-foreground">
                {p.v}
              </s>
            );
          case "code":
            return (
              <code key={i} className="rounded-[4px] bg-muted px-[0.3em] py-px font-mono text-[0.9em]">
                {p.v}
              </code>
            );
          case "link":
            // Shown, not followed: links come from model text.
            return (
              <span key={i} title={p.href} className="underline decoration-muted-foreground/50 underline-offset-2">
                {p.v}
              </span>
            );
          default:
            return <span key={i}>{p.v}</span>;
        }
      })}
    </>
  );
}

function List({ list }: { list: ListBlock }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag
      start={list.ordered && list.start !== 1 ? list.start : undefined}
      className={cn(
        "flex flex-col gap-1 pl-[1.3em] marker:text-muted-foreground",
        list.ordered ? "list-decimal" : "list-disc [&_ul]:list-[circle]",
      )}
    >
      {list.items.map((item, i) => (
        <li key={i} className="pl-0.5 whitespace-pre-line">
          <InlineText parts={item.inline} />
          {item.children.map((c, j) => (
            <div key={j} className="mt-1">
              <List list={c} />
            </div>
          ))}
        </li>
      ))}
    </Tag>
  );
}

const HEADING_CLASS = ["", "text-[14px]", "text-[13px]", "text-[12px]", "text-[12px]", "text-[12px]", "text-[12px]"];

function MarkdownBlock({ b }: { b: Block }) {
  switch (b.k) {
    case "heading":
      return (
        <p
          role="heading"
          aria-level={b.level}
          className={cn("mt-1.5 font-semibold leading-snug first:mt-0", HEADING_CLASS[b.level])}
        >
          <InlineText parts={b.inline} />
        </p>
      );
    case "list":
      return <List list={b} />;
    case "quote":
      return (
        <blockquote className="border-l-2 pl-3 whitespace-pre-line text-muted-foreground">
          <InlineText parts={b.inline} />
        </blockquote>
      );
    case "rule":
      return <hr className="my-1 border-border" />;
    case "code":
      return (
        <pre className="overflow-x-auto rounded-lg border bg-muted/50 px-3 py-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap">
          {b.v}
        </pre>
      );
    case "table":
      return (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-[11px]">
            <thead className="bg-muted/50">
              <tr>
                {b.head.map((c, j) => (
                  <th key={j} className="border-b px-2 py-1.5 text-left font-medium">
                    <InlineText parts={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, j) => (
                <tr key={j} className="[&:not(:last-child)>td]:border-b">
                  {r.map((c, k) => (
                    <td key={k} className="px-2 py-1.5 align-top">
                      <InlineText parts={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return (
        <p className="whitespace-pre-line">
          <InlineText parts={b.inline} />
        </p>
      );
  }
}

/** Assistant replies: the Markdown models write (see markdown.ts), as React elements. */
const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((b, i) => (
        <MarkdownBlock key={i} b={b} />
      ))}
    </div>
  );
});

/** One message. Memoized: while a reply streams, only the row that grows renders again. */
const ChatRow = memo(function ChatRow({
  item,
  showModel,
}: {
  item: Exclude<ChatItem, { kind: "tool" }>;
  showModel: boolean;
}) {
  switch (item.kind) {
    case "user":
      return (
        <div className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-secondary px-3 py-2 text-[12px] leading-normal whitespace-pre-wrap break-words">
          {item.text}
        </div>
      );
    case "assistant":
      return (
        <div className="flex flex-col gap-1.5 text-[12px] leading-[1.55] break-words">
          {showModel && item.model && (
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <SparklesIcon className="size-3" />
              {item.model}
            </span>
          )}
          <Markdown text={item.text} />
        </div>
      );
    case "error":
      return (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11.5px] whitespace-pre-wrap text-destructive-foreground">
          <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{item.text}</span>
        </div>
      );
    case "info":
      return (
        <div className="flex items-start gap-2 text-xs whitespace-pre-wrap text-muted-foreground">
          <InfoIcon className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{item.text}</span>
        </div>
      );
    case "summary":
      return <SummaryRow summary={item.summary} />;
  }
});

/** The recap at the end of a job, like Claude's: done or stopped, what was made, then what is left. */
function SummaryRow({ summary }: { summary: JobSummary }) {
  const done = summary.status === "done";
  const Icon = done ? CircleCheckIcon : CircleAlertIcon;
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2.5 text-[12px] leading-[1.55]">
      <span className={cn("flex items-center gap-1.5 font-medium", done ? "text-success" : "text-warning")}>
        <Icon className="size-3.5 shrink-0" />
        {summary.title}
      </span>
      <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
        {summary.points.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
      {summary.next.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-muted-foreground">Next</span>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground marker:text-muted-foreground">
            {summary.next.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One icon per kind of step (exported for the test that every tool has one). */
export const TOOL_ICONS: Record<string, LucideIcon> = {
  render: PenToolIcon,
  update: PencilIcon,
  get_selection: MousePointer2Icon,
  screenshot: EyeIcon,
  check_design: SquareMousePointerIcon,
  get_texts: TypeIcon,
  find_layers: ScanSearchIcon,
  get_design_context: PaintbrushIcon,
  apply_design_system: PaintbrushIcon,
  get_page_overview: LayoutGridIcon,
  duplicate: CopyIcon,
  annotate: MessageSquareTextIcon,
  prototype: WorkflowIcon,
  link_flow: WorkflowIcon,
  motion: SparklesIcon,
  organize: FolderTreeIcon,
  save_version: HistoryIcon,
  audit_design_system: ShieldCheckIcon,
  componentize: ComponentIcon,
  wire_states: MousePointerClickIcon,
  sticky_notes: StickyNoteIcon,
  figjam_diagram: NetworkIcon,
  load_skill: PlugIcon,
  read_skill_file: PlugIcon,
  submit_review: SendHorizontalIcon,
  submit_usability: SendHorizontalIcon,
  render_html: LayoutTemplateIcon,
  plan_flow: RouteIcon,
  plan_design: ClipboardListIcon,
  plan_variants: SplitIcon,
  export_code: CodeXmlIcon,
  export_tokens: PaletteIcon,
  draw_diagram: NetworkIcon,
  make_chart: ChartColumnIcon,
  reply_comment: MessageSquareReplyIcon,
  view_attachment: ImageIcon,
  read_attachment: FileTextIcon,
  read_data: Table2Icon,
  save_brand_asset: StampIcon,
  brand_from_url: GlobeIcon,
  browse_reference: CompassIcon,
  set_design_system: PaintbrushIcon,
  import_tokens: PaletteIcon,
  remember: BookmarkIcon,
  save_example: StarIcon,
  load_example: StarIcon,
  write_project_brief: BoxIcon,
  get_project_context: BoxIcon,
};

/** How many steps a live run shows before "earlier steps" (the newest stay in view). */
const LIVE_STEPS = 12;

/**
 * Step lines under a thin guide line: the tool's icon (a spinner while it runs), what it does, and
 * what it worked on. `bare`: a run of one or two steps, without the line.
 */
function Steps({ lines, bare }: { lines: ToolLine[]; bare?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-1", !bare && "ml-[7px] border-l py-0.5 pl-3")}>
      {lines.map((l, i) => {
        const Icon =
          l.state === "running"
            ? Loader2Icon
            : l.state === "error"
              ? CircleAlertIcon
              : (TOOL_ICONS[l.name] ?? WrenchIcon);
        return (
          <div key={i} title={l.name} className="flex min-w-0 items-center gap-2 text-[11.5px] leading-5">
            <span className="flex size-[15px] shrink-0 items-center justify-center">
              <Icon
                className={cn(
                  "size-3.5 text-muted-foreground",
                  l.state === "running" && "animate-spin text-foreground",
                  l.state === "error" && "text-destructive-foreground",
                )}
              />
            </span>
            <span
              className={cn(
                "min-w-0 truncate",
                l.state === "error"
                  ? "text-destructive-foreground"
                  : l.state === "running"
                    ? "text-foreground"
                    : "text-foreground/85",
              )}
            >
              {l.label}
              {l.detail && <span className="text-muted-foreground"> · {l.detail}</span>}
              {l.count > 1 && <span className="text-muted-foreground"> ×{l.count}</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A run of tool steps. Open while the turn works on it, so the user sees each step as it happens;
 * once done it folds into one line saying what was done, which opens again on a click.
 */
const ToolRun = memo(
  function ToolRun({ steps, live }: { steps: ToolItem[]; live: boolean }) {
    // null: follow the run (open while live); a click pins it open or closed.
    const [open, setOpen] = useState<boolean | null>(null);
    const [all, setAll] = useState(false);
    const lines = foldRepeats(
      steps.map((t) => ({ label: t.label, ...(t.detail ? { detail: t.detail } : {}), name: t.name, state: t.state })),
    );
    const failed = steps.filter((t) => t.state === "error").length;
    const active = live || steps.some((t) => t.state === "running");
    if (lines.length <= 2 && !failed) return <Steps lines={lines} bare />;
    const expanded = open ?? active;
    const shown = active && !all && lines.length > LIVE_STEPS ? lines.slice(-LIVE_STEPS) : lines;
    const done = steps.filter((t) => t.state !== "running").map((t) => t.name);
    return (
      <div className="flex flex-col">
        <button
          className="-mx-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-expanded={expanded}
          onClick={() => setOpen(!expanded)}
        >
          {active ? (
            <Loader2Icon className="size-[15px] shrink-0 animate-spin text-foreground" />
          ) : failed ? (
            <CircleAlertIcon className="size-[15px] shrink-0 text-destructive-foreground" />
          ) : (
            <CircleCheckIcon className="size-[15px] shrink-0 text-success" />
          )}
          <span className={cn("min-w-0 flex-1 truncate", active && "text-foreground")}>
            {done.length ? summarizeRun(done) : "Getting started"}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums">
            {steps.length} steps{failed ? ` · ${failed} failed` : ""}
          </span>
          <ChevronRightIcon className={cn("size-3.5 shrink-0 transition-transform", expanded && "rotate-90")} />
        </button>
        {expanded && (
          <div className="flex flex-col pt-1">
            {shown.length < lines.length && (
              <button
                className="mb-1 ml-[20px] self-start text-[11.5px] text-muted-foreground hover:text-foreground"
                onClick={() => setAll(true)}
              >
                Show {lines.length - shown.length} earlier steps
              </button>
            )}
            <Steps lines={shown} />
          </div>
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
  let named = false;
  items.forEach((it, i) => {
    const last = out[out.length - 1];
    if (it.kind === "tool") {
      if (last?.kind === "run") last.steps.push(it);
      else out.push({ kind: "run", steps: [it], key: i });
      return;
    }
    if (it.kind === "user") named = false;
    const showModel = it.kind === "assistant" && !named;
    if (showModel) named = true;
    out.push({ kind: "item", item: it, key: i, ...(showModel ? { showModel } : {}) });
  });
  return out;
}
