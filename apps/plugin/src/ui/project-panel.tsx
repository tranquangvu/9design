import { useEffect, useRef, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { GlobeIcon, LibraryBigIcon, Loader2Icon, PlusIcon, RefreshCwIcon, SmartphoneIcon, XIcon } from "lucide-react";
import type { ClientMessage, MemoryScope, ReferencePlatform, Workspace } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Switch } from "./components/ui/switch";
import { Textarea } from "./components/ui/textarea";
import { cn } from "./lib/utils";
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
const PLATFORMS: { value: ReferencePlatform; label: string; Icon: typeof GlobeIcon }[] = [
  { value: "web", label: "Web", Icon: GlobeIcon },
  { value: "mobile", label: "Mobile", Icon: SmartphoneIcon },
];

const platformOf = (p: ReferencePlatform | undefined) => PLATFORMS.find((x) => x.value === p) ?? PLATFORMS[0]!;

/** A link as people read it: no scheme, no www, no trailing slash. */
const shortUrl = (url: string) => url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");

/**
 * Sites the agent may look at for design references, for all projects: the built-in galleries and
 * the user's own, each marked web or mobile. Below them, the library kept on this computer.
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
      description="Galleries the agent studies for ideas, in every project. It only opens sites that match what it designs. A link you paste in the chat works too."
    >
      <div className="flex flex-col overflow-hidden rounded-lg border">
        <div className="flex flex-col divide-y">
          {builtin.map((site) => (
            <SiteRow key={site.host} platform={site.platform} title={site.host} detail={site.about}>
              <Badge variant="outline" className="text-muted-foreground">
                Built in
              </Badge>
            </SiteRow>
          ))}
          {links.map((link, index) => (
            <SiteRow
              key={link.url}
              platform={link.platform}
              title={shortUrl(link.url)}
              detail={link.note}
              titleHint={link.url}
            >
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${shortUrl(link.url)}`}
                title="Remove"
                onClick={() => send({ type: "remove_reference", index })}
              >
                <XIcon />
              </Button>
            </SiteRow>
          ))}
        </div>

        <form className="flex flex-col gap-2 border-t bg-muted/40 p-3" onSubmit={(e) => void add(e)}>
          <Input
            {...register("url", { validate: (v) => !!v.trim() })}
            placeholder="Add a site, e.g. mobbin.com/browse/ios/apps"
            aria-label="Link"
          />
          <Input {...register("note")} placeholder="What it is good for (optional)" maxLength={140} aria-label="Note" />
          <div className="flex items-center gap-2">
            <Controller
              control={control}
              name="platform"
              render={({ field }) => <PlatformToggle value={field.value} onChange={field.onChange} />}
            />
            <div className="flex-1" />
            <Button type="submit" size="sm" disabled={!isValid}>
              <PlusIcon />
              Add
            </Button>
          </div>
        </form>
      </div>

      {library && (
        <div className="flex flex-col rounded-lg border">
          <div className="flex items-center gap-3 p-3">
            <IconTile>
              <LibraryBigIcon />
            </IconTile>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-medium">Library on this computer</span>
              <span className="text-xs text-muted-foreground">
                {library.running
                  ? "Collecting the galleries' listings…"
                  : library.syncedAt
                    ? `${library.items.toLocaleString()} designs · ${library.pages} pages · ${new Date(library.syncedAt).toLocaleDateString()}${library.newItems ? ` · ${library.newItems} new` : ""}`
                    : "Not collected yet. Built in the background, then weekly."}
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
          <div className="flex items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
            <label className="flex flex-1 items-center gap-2">
              <Switch
                size="sm"
                checked={library.enabled}
                onCheckedChange={(enabled) => send({ type: "set_reference_sync", enabled })}
              />
              Refresh weekly
            </label>
            {cached > 0 && (
              <>
                <span title="Pages the agent opened, kept for two weeks so they open again without a browser">
                  {cached} page{cached === 1 ? "" : "s"} cached
                </span>
                <Button variant="ghost" size="xs" onClick={() => send({ type: "clear_reference_cache" })}>
                  Clear
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}

/** One reference site: its platform as an icon, its name and what it is for, and an action. */
function SiteRow({
  platform,
  title,
  titleHint,
  detail,
  children,
}: {
  platform: ReferencePlatform | undefined;
  title: string;
  titleHint?: string;
  detail?: string | undefined;
  children: ReactNode;
}) {
  const { label, Icon } = platformOf(platform);
  return (
    <div className="flex items-center gap-3 py-2 pr-2 pl-3">
      <IconTile title={label}>
        <Icon />
      </IconTile>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm" title={titleHint ?? title}>
          {title}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={detail}>
          {label}
          {detail ? ` · ${detail}` : ""}
        </span>
      </div>
      {children}
    </div>
  );
}

/** A small square that holds a row's icon. */
function IconTile({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <span
      title={title}
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&>svg]:size-4"
    >
      {children}
    </span>
  );
}

/** Web or mobile, as a two-way switch: every site shows one of them. */
function PlatformToggle({ value, onChange }: { value: ReferencePlatform; onChange: (v: ReferencePlatform) => void }) {
  return (
    <div role="radiogroup" aria-label="Designs it shows" className="inline-flex rounded-md border bg-background p-0.5">
      {PLATFORMS.map(({ value: v, label, Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors [&>svg]:size-3.5",
            value === v ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon />
          {label}
        </button>
      ))}
    </div>
  );
}
