import { CopyCommand } from "./claude-code";
import { DesignSystemPanel } from "./design-system";
import { ModelsPanel } from "./models";
import { Logo } from "./logo";
import { Panel } from "./panel";
import { ProjectPanel } from "./project-panel";
import { SkillsPanel } from "./skills";
import { app, useAppStore } from "./store/instance";

/**
 * The full-window panels, each wired to the store. The panels themselves take plain props, so they
 * stay easy to read without knowing where the state lives.
 */

/** No provider can run a prompt yet: connecting one comes first. */
export function ConnectModelScreen() {
  const providers = useAppStore((s) => s.providers);
  const notice = useAppStore((s) => s.notice);

  return (
    <Panel title="Connect a model">
      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
        <Logo className="size-9 shrink-0" />
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold">One step before your first design</span>
          <span className="text-xs text-muted-foreground">
            9design designs with a model you bring: your Claude Code or Codex plan, or an API key. Connect one below and
            the chat opens.
          </span>
        </div>
      </div>
      <ModelsPanel providers={providers} send={app.send} error={notice} />
    </Panel>
  );
}

/** A new project: the design system before the first design. */
export function FirstRunDesignScreen() {
  const notice = useAppStore((s) => s.notice);
  return (
    <DesignSystemPanel
      state={null}
      send={app.send}
      error={notice}
      firstRun
      onSkip={app.skipDesignSystem}
      onClose={() => app.closePanel(true)}
    />
  );
}

export function ModelsScreen() {
  const providers = useAppStore((s) => s.providers);
  const notice = useAppStore((s) => s.notice);
  const workspace = useAppStore((s) => s.workspace);
  const focus = useAppStore((s) => s.panelFocus);

  return (
    <Panel title="Models" onClose={() => app.closePanel()}>
      <ModelsPanel
        providers={providers}
        send={app.send}
        error={notice}
        photos={workspace?.photos}
        workspace={workspace}
        focus={focus}
      />
    </Panel>
  );
}

export function DesignScreen() {
  const state = useAppStore((s) => s.workspace?.designSystem ?? null);
  const fileSystem = useAppStore((s) => !!s.workspace?.fileDesignSystem);
  const learned = useAppStore((s) => s.workspace?.learnedDesignSystem ?? null);
  const notice = useAppStore((s) => s.notice);
  return (
    <DesignSystemPanel
      state={state}
      fileSystem={fileSystem}
      learned={learned}
      send={app.send}
      error={notice}
      onClose={() => app.closePanel(true)}
      onApply={app.applyingDesignSystem}
    />
  );
}

export function SkillsScreen() {
  const workspace = useAppStore((s) => s.workspace);
  const notice = useAppStore((s) => s.notice);
  return <SkillsPanel workspace={workspace} send={app.send} error={notice} onClose={() => app.closePanel(true)} />;
}

export function ProjectScreen() {
  const workspace = useAppStore((s) => s.workspace);
  const mcpUrl = useAppStore((s) => s.mcpUrl);
  const token = useAppStore((s) => s.token);

  return (
    <ProjectPanel
      workspace={workspace}
      send={app.send}
      onClose={() => app.closePanel()}
      terminalCommand={mcpUrl ? <CopyCommand url={mcpUrl} token={token} /> : null}
    />
  );
}
