import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { ClientMessage, MemoryScope, Workspace } from "@9design/shared";

/** Claude Code-style project files: brief (PROJECT.md), instructions, memory, skills. */
export function ProjectPanel({
  workspace,
  send,
  onClose,
  engine,
  terminalCommand,
}: {
  workspace: Workspace | null;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
  engine: ComponentChildren;
  terminalCommand: ComponentChildren;
}) {
  useEffect(() => send({ type: "get_workspace" }), []);
  if (!workspace) return <div class="center muted">Loading project…</div>;

  return (
    <div class="panel">
      <header>
        <strong class="grow">Project</strong>
        <button class="ghost" onClick={onClose}>
          Done
        </button>
      </header>
      <div class="panel-body">
        <section>
          <h3>Who answers chats</h3>
          {engine}
        </section>
        <Doc
          title="Project brief"
          hint={`PROJECT.md: what this file is about. Shared by every session of this project. Tip: run /init to draft it.`}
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
        <section>
          <h3>Skills</h3>
          {workspace.skills.map((s) => (
            <div class="row">
              <div class="grow">
                <strong>{s.name}</strong> <span class="tag">{s.source}</span>
                <div class="muted">{s.description}</div>
              </div>
            </div>
          ))}
          <p class="muted small">
            Add your own as <code>skills/&lt;name&gt;/SKILL.md</code> in {workspace.paths.home} (all projects) or{" "}
            {workspace.paths.project} (this project).
          </p>
        </section>
        <section>
          <h3>Drive from a Claude Code terminal</h3>
          <p class="muted small">
            Optional: register 9design in your Claude Code once, then ask it to design in this file from any terminal. Run:
          </p>
          {terminalCommand}
        </section>
      </div>
    </div>
  );
}

function Doc({ title, hint, value, onSave }: { title: string; hint: string; value: string; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const dirty = draft.trim() !== value.trim();
  return (
    <section>
      <h3>{title}</h3>
      <p class="muted small">{hint}</p>
      <textarea rows={6} value={draft} onInput={(e) => setDraft((e.target as HTMLTextAreaElement).value)} />
      <button disabled={!dirty} onClick={() => onSave(draft)}>
        Save
      </button>
    </section>
  );
}

function MemoryList({ title, scope, items, send }: { title: string; scope: MemoryScope; items: string[]; send: (msg: ClientMessage) => void }) {
  return (
    <section>
      <h3>{title}</h3>
      {items.length === 0 && <p class="muted small">Nothing yet. The agent saves lasting preferences here; you can also type /remember …</p>}
      {items.map((item, index) => (
        <div class="row">
          <span class="grow">{item}</span>
          <button class="ghost icon" title="Forget" onClick={() => send({ type: "delete_memory", scope, index })}>
            ×
          </button>
        </div>
      ))}
    </section>
  );
}
