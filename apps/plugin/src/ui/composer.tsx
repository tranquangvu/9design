import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpIcon,
  FileIcon,
  FileTextIcon,
  FolderIcon,
  FrameIcon,
  PaperclipIcon,
  PlusIcon,
  PlugIcon,
  SquareIcon,
  SquareSlashIcon,
  XIcon,
} from "lucide-react";
import type { PromptContext, SkillSummary } from "@9design/shared";
import { filesFromDrop, readAttached, type AttachedImage, type TextFile } from "./attachments";
import type { Command } from "./commands";
import { Button } from "./components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { Switch } from "./components/ui/switch";
import { Textarea } from "./components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip";
import { cn } from "./lib/utils";

export type { Command };

/** One-tap edits offered while layers are selected. */
const SELECTION_SUGGESTIONS = [
  "Tighten the spacing",
  "More whitespace and clearer hierarchy",
  "Make a dark version",
  "Use the design system's components and tokens",
  "Make a mobile version (390px)",
  "Give me 3 variations",
];

/** The prompt box: text, attachments (images, files, folders), model, plan approval, review, send. */
export function Composer({
  commands,
  skills,
  busy,
  context,
  onSend,
  onStop,
  picker,
  autoReview,
  onAutoReview,
  approvePlans,
  onApprovePlans,
  onManageSkills,
  ready = true,
}: {
  commands: Command[];
  skills: SkillSummary[];
  busy: boolean;
  context: PromptContext;
  onSend: (text: string, attachments: AttachedImage[], files: TextFile[]) => void;
  onStop: () => void;
  picker: ReactNode;
  autoReview: boolean;
  onAutoReview: (enabled: boolean) => void;
  approvePlans: boolean;
  onApprovePlans: (enabled: boolean) => void;
  onManageSkills: () => void;
  /** A model is set up: without one the box stays usable for typing, but nothing is sent. */
  ready?: boolean;
}) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [files, setFiles] = useState<TextFile[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const add = async (list: File[]) => {
    if (!list.length) return;
    const r = await readAttached(list, {
      images: images.length,
      files: files.length,
      textChars: files.reduce((n, f) => n + f.text.length, 0),
    });
    setImages((prev) => [...prev, ...r.images]);
    setFiles((prev) => [...prev, ...r.files.filter((f) => !prev.some((p) => p.path === f.path))]);
    setSkipped(r.skipped);
  };

  // The listeners below live as long as the composer; this sees the attachments of the latest render.
  const addDropped = useEffectEvent((list: File[]) => add(list));

  // Drop files or folders anywhere on the plugin window, with a cue while dragging.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const items = e.dataTransfer!.items;
      void (
        items?.length && typeof items[0]?.webkitGetAsEntry === "function"
          ? filesFromDrop(items)
          : Promise.resolve(Array.from(e.dataTransfer!.files))
      ).then((list) => addDropped(list));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // ⌘U / Ctrl+U attaches files while the plugin has focus.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "u") {
        e.preventDefault();
        fileInput.current?.click();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const submit = () => {
    if (busy || !ready || !text.trim()) return;
    onSend(text.trim(), images, files);
    setText("");
    setImages([]);
    setFiles([]);
    setSkipped([]);
  };
  const insert = (value: string) => {
    setText(value);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(value.length, value.length);
    });
  };

  const sel = context.selection;
  // Slash suggestions: commands, then skills (/<name> applies a skill to this prompt).
  const all = [...commands, ...skills.map((s) => ({ name: `/${s.name}`, help: `Skill · ${s.description}` }))];
  const suggestions =
    text.startsWith("/") && !text.includes(" ")
      ? all.filter((c) => c.name.startsWith(text.toLowerCase())).slice(0, 8)
      : [];
  // A PDF or Word file shows once, whatever it became (page images, its text); other files show
  // grouped by the folder they came from.
  const docs = [...new Set([...images, ...files].flatMap((a) => (a.from ? [a.from] : [])))];
  const groups = new Map<string, number>();
  for (const f of files) {
    if (f.from) continue;
    const top = f.path.includes("/") ? `${f.path.split("/")[0]}/` : f.path;
    groups.set(top, (groups.get(top) ?? 0) + 1);
  }
  const removeGroup = (top: string) =>
    setFiles((prev) => prev.filter((f) => f.from || (top.endsWith("/") ? !f.path.startsWith(top) : f.path !== top)));
  const removeDoc = (doc: string) => {
    setImages((prev) => prev.filter((a) => a.from !== doc));
    setFiles((prev) => prev.filter((f) => f.from !== doc));
  };

  return (
    <footer className="flex shrink-0 flex-col gap-2 px-2.5 pt-1 pb-2.5">
      {suggestions.length > 0 && (
        <div className="flex flex-col rounded-xl border bg-popover p-1 shadow-md">
          {suggestions.map((c) => (
            <button
              key={c.name}
              className="flex items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
              onClick={() => insert(c.name === "/remember" || c.help.startsWith("Skill") ? `${c.name} ` : c.name)}
            >
              <span className="shrink-0 font-medium">{c.name}</span>
              <span className="truncate text-xs text-muted-foreground">{c.help}</span>
            </button>
          ))}
        </div>
      )}
      {sel.length > 0 && !text && !busy && (
        <div className="-mx-2.5 flex gap-1.5 overflow-x-auto px-2.5 pb-0.5 [scrollbar-width:none]">
          {SELECTION_SUGGESTIONS.map((s) => (
            <Button
              key={s}
              variant="outline"
              size="xs"
              className="rounded-full font-normal text-muted-foreground hover:text-foreground"
              onClick={() => insert(s)}
            >
              {s}
            </Button>
          ))}
        </div>
      )}
      <div
        className={cn(
          "relative flex flex-col rounded-2xl border bg-background shadow-sm transition-[border-color,box-shadow] dark:bg-secondary/50",
          "focus-within:border-ring/70 focus-within:ring-[3px] focus-within:ring-ring/20",
        )}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/90 text-sm font-medium">
            Drop images, files or folders to attach
          </div>
        )}
        {/* What the prompt acts on: the selection, or the page. */}
        <div
          className="flex min-w-0 items-center gap-1.5 px-3 pt-2.5 text-[11px] text-muted-foreground"
          title={sel.length ? "Only the selected layers change" : undefined}
        >
          {sel.length ? <FrameIcon className="size-3.5 shrink-0" /> : <FileIcon className="size-3.5 shrink-0" />}
          <span className="min-w-0 truncate">
            {sel.length ? (
              <>
                Editing <span className="font-medium text-foreground">{sel.map((s) => s.name).join(", ")}</span> · only
                the selection changes
              </>
            ) : (
              <>
                <span className="font-medium text-foreground">{context.pageName || "This page"}</span> · select a layer
                to edit it
              </>
            )}
          </span>
        </div>
        {(images.length > 0 || groups.size > 0 || docs.length > 0) && (
          <div className="flex flex-wrap gap-2 px-3 pt-2">
            {images.map((a, i) =>
              a.from ? null : (
                <div key={`i${i}`} className="relative">
                  <img
                    src={`data:${a.mediaType};base64,${a.data}`}
                    alt={a.name ?? "attachment"}
                    className="size-12 rounded-lg border object-cover"
                  />
                  <RemoveChip label="Remove image" onClick={() => setImages(images.filter((_, j) => j !== i))} />
                </div>
              ),
            )}
            {docs.map((doc) => (
              <div
                key={`d${doc}`}
                className="relative flex h-12 max-w-48 items-center gap-2 rounded-lg border bg-background px-2.5 text-xs"
                title={doc}
              >
                <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{doc.split("/").pop()}</span>
                <RemoveChip label={`Remove ${doc}`} onClick={() => removeDoc(doc)} />
              </div>
            ))}
            {[...groups].map(([top, count]) => (
              <div
                key={top}
                className="relative flex h-12 max-w-48 items-center gap-2 rounded-lg border bg-background px-2.5 text-xs"
              >
                {top.endsWith("/") ? (
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 truncate">
                  {top}
                  {top.endsWith("/") && <span className="text-muted-foreground"> · {count} files</span>}
                </span>
                <RemoveChip label={`Remove ${top}`} onClick={() => removeGroup(top)} />
              </div>
            ))}
          </div>
        )}
        <Textarea
          ref={textarea}
          value={text}
          rows={1}
          className="max-h-48 min-h-11 rounded-none border-0 bg-transparent px-3 pt-1.5 pb-1 text-[12px] leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent"
          placeholder={
            !ready
              ? "Connect a model to start designing"
              : sel.length
                ? "What should change? Type / for commands"
                : "What are we designing today? Type / for commands"
          }
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (pasted.length) {
              e.preventDefault();
              void add(pasted);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex min-w-0 items-center gap-1 px-2 pb-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 rounded-full text-muted-foreground hover:text-foreground"
                  aria-label="Add files, folders, commands or skills"
                />
              }
            >
              <PlusIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="w-60">
              <DropdownMenuItem onClick={() => fileInput.current?.click()}>
                <PaperclipIcon /> Add files or photos <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => folderInput.current?.click()}>
                <FolderIcon /> Add folder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => insert("/")}>
                <SquareSlashIcon /> Slash commands
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <PlugIcon /> Skills
                </DropdownMenuSubTrigger>
                <DropdownMenuContent side="right" className="max-h-72 w-56">
                  {skills.map((s) => (
                    <DropdownMenuItem key={s.name} title={s.description} onClick={() => insert(`/${s.name} `)}>
                      <span className="truncate">{s.name}</span>
                    </DropdownMenuItem>
                  ))}
                  {skills.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem onClick={onManageSkills}>Manage skills…</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex-1" />
          <div className="flex min-w-0 items-center">{picker}</div>
          <Tooltip>
            <TooltipTrigger
              render={
                <label className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                  <Switch size="sm" checked={approvePlans} onCheckedChange={(v) => onApprovePlans(v)} />
                  Plan
                </label>
              }
            />
            <TooltipContent>Approve the plan for new screens and flows before the agent builds them</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <label className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                  <Switch size="sm" checked={autoReview} onCheckedChange={(v) => onAutoReview(v)} />
                  Review
                </label>
              }
            />
            <TooltipContent>
              Review each new design with fresh eyes, then fix what the reviewer finds (uses more tokens)
            </TooltipContent>
          </Tooltip>
          {busy ? (
            <Button
              size="icon-sm"
              className="ml-0.5 size-7 rounded-full bg-foreground text-background hover:bg-foreground/85"
              aria-label="Stop"
              title="Stop"
              onClick={onStop}
            >
              <SquareIcon className="size-2.5 fill-current" />
            </Button>
          ) : (
            <Button
              size="icon-sm"
              className="ml-0.5 size-7 rounded-full"
              aria-label="Send"
              title="Send (Enter)"
              onClick={submit}
              disabled={!ready || !text.trim()}
            >
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
      {skipped.length > 0 && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <div className="min-w-0 flex-1">
            Not attached: {skipped.slice(0, 3).join("; ")}
            {skipped.length > 3 && ` and ${skipped.length - 3} more`}
          </div>
          <button className="shrink-0 hover:text-foreground" aria-label="Dismiss" onClick={() => setSkipped([])}>
            <XIcon className="size-3.5" />
          </button>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => e.target.files && void add(Array.from(e.target.files)).then(() => (e.target.value = ""))}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        hidden
        // Non-standard but supported by Chromium (Figma's plugin iframe): pick a whole folder.
        {...({ webkitdirectory: "" } as Record<string, string>)}
        onChange={(e) => e.target.files && void add(Array.from(e.target.files)).then(() => (e.target.value = ""))}
      />
    </footer>
  );
}

function RemoveChip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      className={cn(
        "absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background",
      )}
      onClick={onClick}
    >
      <XIcon className="size-3" />
    </button>
  );
}
