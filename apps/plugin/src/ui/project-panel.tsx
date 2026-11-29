import { useEffect, useRef, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { Loader2Icon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import type { ClientMessage, MemoryScope, ReferencePlatform, Workspace } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Switch } from "./components/ui/switch";
import { Textarea } from "./components/ui/textarea";
import { Panel, Section } from "./panel";

/** Claude Code-style project files: brief (PROJECT.md), instructions, memory, skills. */
export function ProjectPanel({
  workspace,
  send,
  onClose,
  terminalCommand,
}: {
  workspace: Workspace | null;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
  terminalCommand: ReactNode;
}) {
  // The panel shows what is on disk now (the brief may have been edited outside the plugin).
  useEffect(() => send({ type: "get_workspace" }), [send]);
  if (!workspace)
    return <div className="flex h-full items-center justify-center text-muted-foreground">Loading project…</div>;

  return (
    <Panel title="Project" onClose={onClose}>
      <Doc
        title="Project brief"
        hint="PROJECT.md: what this file is about. Shared by every session of this project. Tip: run /init to draft it."
        value={workspace.brief}
        onSave={(text) => send({ type: "save_brief", text })}
      />
      <Doc
        title="My instructions"
        hint="INSTRUCTIONS.md: your preferences for every project."
        value={workspace.instructions}
        onSave={(text) => send({ type: "save_instructions", text })}
      />
      <MemoryList title="Project memory" scope="project" items={workspace.memory.project} send={send} />
      <MemoryList title="My memory" scope="user" items={workspace.memory.user} send={send} />
      <ReferenceList references={workspace.references} send={send} />
      <Section
        title="Drive from a Claude Code terminal"
        description="Optional: register 9design in your Claude Code once, then ask it to design in this file from any terminal. Run:"
      >
        {terminalCommand}
      </Section>
    </Panel>
  );
}

function Doc({
  title,
  hint,
  value,
  onSave,
}: {
  title: string;
  hint: string;
  value: string;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const dirty = draft.trim() !== value.trim();
  return (
    <Section title={title} description={hint}>
      <Textarea rows={6} className="min-h-28" value={draft} onChange={(e) => setDraft(e.target.value)} />
      <Button size="sm" className="self-end" disabled={!dirty} onClick={() => onSave(draft)}>
        Save
      </Button>
    </Section>
  );
}

function MemoryList({
  title,
  scope,
  items,
  send,
}: {
  title: string;
  scope: MemoryScope;
  items: string[];
  send: (msg: ClientMessage) => void;
}) {
  return (
    <Section title={title}>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. The agent saves lasting preferences here; you can also type /remember …
        </p>
      ) : (
        <div className="flex flex-col divide-y rounded-lg border">
          {items.map((item, index) => (
            <div key={`${index}-${item}`} className="flex items-start gap-2 py-2 pr-1 pl-3">
              <span className="flex-1 text-sm">{item}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Forget"
                onClick={() => send({ type: "delete_memory", scope, index })}
              >
                <XIcon />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

interface ReferenceFields {
  url: string;
  note: string;
  platform: ReferencePlatform;
}

/** The agent opens a site only for the platform it designs: web galleries are no model for an app. */
const PLATFORM_LABEL: Record<ReferencePlatform, string> = {
  web: "Web",
  mobile: "Mobile",
};

const isPlatform = (v: unknown): v is ReferencePlatform => v === "web" || v === "mobile";

/**
 * Sites the agent may look at for design references. It designs from its own idea first and looks
 * only when a design fell short or the user asks; these links add to the built-in galleries.
 */
function ReferenceList({
  references,
  send,
}: {
  references: Workspace["references"] | undefined;
  send: (msg: ClientMessage) => void;
}) {
  // An older companion does not send the list.
  const links = references?.links ?? [];
  const builtin = references?.builtin ?? [];
  const cached = references?.cached ?? 0;
  const library = references?.library;
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { isValid },
  } = useForm<ReferenceFields>({ mode: "onChange", defaultValues: { url: "", note: "", platform: "web" } });
  // Clear the form once the link shows up in the list (or a re-added one changes its platform); a
  // refused link stays so it can be corrected.
  const sent = useRef(false);
  const listed = links.map((l) => `${l.url} ${l.platform ?? "web"}`).join("\n");
  useEffect(() => {
    if (!sent.current) return;
    sent.current = false;
    reset();
  }, [listed, reset]);

  const add = handleSubmit(({ url, note, platform }) => {
    sent.current = true;
    send({ type: "add_reference", url: url.trim(), platform, ...(note.trim() ? { note: note.trim() } : {}) });
  });

  return (
    <Section
      title="Reference sites"
      description={`Where the agent looks for references, for all your projects. It opens only the sites for what it designs (web or mobile app). ${builtin.length ? `Built in: ${builtin.map((b) => `${b.host}${b.platform ? ` (${PLATFORM_LABEL[b.platform]})` : ""}`).join(", ")}. ` : ""}Add galleries or pages you like; a link you paste in the chat works for that conversation too.`}
    >
      {links.length > 0 && (
        <div className="flex flex-col divide-y rounded-lg border">
          {links.map((link, index) => (
            <div key={link.url} className="flex items-start gap-2 py-2 pr-1 pl-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm" title={link.url}>
                    {link.url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </span>
                  <Badge variant="secondary" className="shrink-0">
                    {PLATFORM_LABEL[link.platform ?? "web"]}
                  </Badge>
                </div>
                {link.note && <span className="text-xs text-muted-foreground">{link.note}</span>}
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Remove"
                onClick={() => send({ type: "remove_reference", index })}
              >
                <XIcon />
              </Button>
            </div>
          ))}
        </div>
      )}
      <form className="flex flex-col gap-2" onSubmit={(e) => void add(e)}>
        <Input
          {...register("url", { validate: (v) => !!v.trim() })}
          placeholder="https://mobbin.com/browse/ios/apps"
          aria-label="Link"
        />
        <Input {...register("note")} placeholder="What it is good for (optional)" maxLength={140} aria-label="Note" />
        <div className="flex gap-2">
          <Controller
            control={control}
            name="platform"
            render={({ field }) => (
              <Select value={field.value} onValueChange={(v) => isPlatform(v) && field.onChange(v)}>
                <SelectTrigger size="sm" className="flex-1" aria-label="Designs it shows">
                  <SelectValue>{(v: ReferencePlatform) => `Shows: ${PLATFORM_LABEL[v]}`}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="web">{PLATFORM_LABEL.web}</SelectItem>
                  <SelectItem value="mobile">{PLATFORM_LABEL.mobile}</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
          <Button type="submit" size="sm" className="h-9" disabled={!isValid}>
            <PlusIcon />
            Add
          </Button>
        </div>
      </form>
      {library && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm">Library on this computer</span>
              <span className="text-xs text-muted-foreground">
                {library.running
                  ? "Collecting the galleries' listings in the background…"
                  : library.syncedAt
                    ? `${library.items.toLocaleString()} designs from ${library.pages} pages, updated ${new Date(library.syncedAt).toLocaleDateString()}${library.newItems ? ` · ${library.newItems} new` : ""}`
                    : "Not collected yet. It is built in the background, then refreshed every week."}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={library.running}
              onClick={() => send({ type: "sync_references" })}
            >
              {library.running ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
              Sync
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              size="sm"
              checked={library.enabled}
              onCheckedChange={(enabled) => send({ type: "set_reference_sync", enabled })}
            />
            Refresh weekly in the background
          </label>
        </div>
      )}
      {cached > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="flex-1">
            {cached} page{cached === 1 ? "" : "s"} cached, so the agent sees them again without opening a browser. Kept
            for two weeks.
          </span>
          <Button variant="ghost" size="sm" onClick={() => send({ type: "clear_reference_cache" })}>
            Clear
          </Button>
        </div>
      )}
    </Section>
  );
}
