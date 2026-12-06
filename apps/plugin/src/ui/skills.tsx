import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { DownloadIcon, Loader2Icon, RefreshCwIcon, ShieldAlertIcon, Trash2Icon } from "lucide-react";
import type { ClientMessage, SkillSummary, Workspace } from "@9design/shared";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Switch } from "./components/ui/switch";
import { Panel, Section } from "./panel";

type Scope = "user" | "project";
const SCOPE_LABEL: Record<Scope, string> = { user: "All projects", project: "This project" };

interface InstallFields {
  /** A GitHub repository or folder, owner/repo, or a SKILL.md link. */
  source: string;
  scope: Scope;
}

/**
 * Skills: built-in design guides plus any the user installs from GitHub
 * (e.g. github.com/leonxlnx/taste-skill). The agent loads a matching one by
 * itself; /<name> in the chat applies one on purpose.
 */
export function SkillsPanel({
  workspace,
  send,
  error,
  onClose,
}: {
  workspace: Workspace | null;
  send: (msg: ClientMessage) => void;
  error: string;
  onClose: () => void;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { isValid },
  } = useForm<InstallFields>({ mode: "onChange", defaultValues: { source: "", scope: "user" } });
  const source = useWatch({ control, name: "source" }).trim();
  /** The source being installed or updated ("" when nothing is). */
  const [busy, setBusy] = useState("");

  // The list shows the skills on disk now (a folder may have been added by hand).
  useEffect(() => send({ type: "get_workspace" }), [send]);
  // Any answer to an install (the new list or an error) ends it.
  useEffect(() => setBusy(""), [workspace, error]);

  const install = (src: string, sc: Scope) => {
    setBusy(src);
    send({ type: "install_skill", source: src, scope: sc });
  };
  const submit = handleSubmit((v) => install(v.source.trim(), v.scope));
  const skills = workspace?.skills ?? [];
  const installing = !!busy && busy === source;

  return (
    <Panel title="Skills" onClose={onClose}>
      <Section
        title="Add a skill"
        description="Paste a GitHub repository or folder with a SKILL.md (Claude Code skill format), owner/repo, or a link to a SKILL.md."
      >
        <form className="flex flex-col gap-2" onSubmit={(e) => void submit(e)}>
          <Input
            {...register("source", { validate: (v) => !!v.trim() })}
            placeholder="Paste a GitHub link or owner/repo"
          />
          <div className="flex gap-2">
            <Controller
              control={control}
              name="scope"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => (v === "user" || v === "project") && field.onChange(v)}
                >
                  <SelectTrigger size="sm" className="flex-1">
                    <SelectValue>{(v: Scope) => SCOPE_LABEL[v]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">All projects</SelectItem>
                    <SelectItem value="project">This project</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
            <Button type="submit" size="sm" disabled={!isValid || !!busy}>
              {installing ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
              {installing ? "Installing…" : "Install"}
            </Button>
          </div>
        </form>
        {error && <p className="text-sm text-destructive-foreground">{error}</p>}
        <Alert>
          <ShieldAlertIcon />
          <AlertDescription className="text-xs">
            A skill is a set of instructions the agent follows, so install only from sources you trust. Text files are
            kept; images, binaries and very large files are skipped. Scripts and hooks in a skill are never run.
          </AlertDescription>
        </Alert>
      </Section>

      <Section
        title={`Skills (${skills.filter((s) => s.enabled).length} on)`}
        description="The agent loads a matching skill by itself. Type / and the skill name in the chat to use one on purpose."
      >
        <div className="flex flex-col divide-y rounded-lg border">
          {skills.map((s) => (
            <SkillRow
              key={`${s.source}-${s.name}`}
              skill={s}
              busy={busy === s.origin?.url}
              onToggle={(enabled) => send({ type: "set_skill_enabled", name: s.name, enabled })}
              onUpdate={
                s.origin ? () => install(s.origin!.url, s.source === "project" ? "project" : "user") : undefined
              }
              onRemove={
                s.source === "builtin"
                  ? undefined
                  : () =>
                      send({ type: "remove_skill", name: s.name, scope: s.source === "project" ? "project" : "user" })
              }
            />
          ))}
        </div>
        {workspace && (
          <p className="text-xs text-muted-foreground">
            Or add folders by hand: <code className="font-mono">skills/&lt;name&gt;/SKILL.md</code> in{" "}
            {workspace.paths.home} (all projects) or {workspace.paths.project} (this project).
          </p>
        )}
      </Section>
    </Panel>
  );
}

function SkillRow({
  skill: s,
  busy,
  onToggle,
  onUpdate,
  onRemove,
}: {
  skill: SkillSummary;
  busy: boolean;
  onToggle: (enabled: boolean) => void;
  onUpdate?: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
        <Badge variant="secondary">
          {s.source === "builtin" ? "built-in" : s.source === "user" ? "all projects" : "this project"}
        </Badge>
        <Switch checked={s.enabled} onCheckedChange={(v) => onToggle(v)} aria-label={`Use ${s.name} in this project`} />
      </div>
      <p className="line-clamp-2 text-xs text-muted-foreground">{s.description}</p>
      <div className="flex items-center gap-1">
        <code className="rounded bg-muted px-1 font-mono text-[11px]">/{s.name}</code>
        {s.origin?.repo && <span className="truncate text-[11px] text-muted-foreground">from {s.origin.repo}</span>}
        <span className="flex-1" />
        {onUpdate && (
          <Button variant="ghost" size="xs" onClick={onUpdate} disabled={busy}>
            <RefreshCwIcon className={busy ? "animate-spin" : ""} /> Update
          </Button>
        )}
        {onRemove && (
          <Button variant="ghost" size="icon-xs" title="Remove" onClick={onRemove}>
            <Trash2Icon />
          </Button>
        )}
      </div>
    </div>
  );
}
