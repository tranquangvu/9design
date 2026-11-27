import { useEffect, useState, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import type { ClientMessage, MemoryScope, Workspace } from "@9design/shared";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Textarea } from "./components/ui/textarea";
import { Panel, Section } from "./Panel";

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
  useEffect(() => send({ type: "get_workspace" }), []);
  if (!workspace) return <div className="flex h-full items-center justify-center text-muted-foreground">Loading project…</div>;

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
      <Section title="Skills">
        <div className="flex flex-col divide-y rounded-lg border">
          {workspace.skills.map((s) => (
            <div key={s.name} className="flex flex-col gap-1 p-3">
              <div className="flex items-center gap-2">
                <span className="font-medium">{s.name}</span>
                <Badge variant="secondary">{s.source}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{s.description}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Add your own as <code className="font-mono">skills/&lt;name&gt;/SKILL.md</code> in {workspace.paths.home} (all projects) or {workspace.paths.project} (this project).
        </p>
      </Section>
      <Section title="Drive from a Claude Code terminal" description="Optional: register 9design in your Claude Code once, then ask it to design in this file from any terminal. Run:">
        {terminalCommand}
      </Section>
    </Panel>
  );
}

function Doc({ title, hint, value, onSave }: { title: string; hint: string; value: string; onSave: (text: string) => void }) {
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

function MemoryList({ title, scope, items, send }: { title: string; scope: MemoryScope; items: string[]; send: (msg: ClientMessage) => void }) {
  return (
    <Section title={title}>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet. The agent saves lasting preferences here; you can also type /remember …</p>
      ) : (
        <div className="flex flex-col divide-y rounded-lg border">
          {items.map((item, index) => (
            <div key={`${index}-${item}`} className="flex items-start gap-2 py-2 pr-1 pl-3">
              <span className="flex-1 text-sm">{item}</span>
              <Button variant="ghost" size="icon-xs" title="Forget" onClick={() => send({ type: "delete_memory", scope, index })}>
                <XIcon />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
