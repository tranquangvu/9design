import { useEffect, useState } from "react";
import { BoxIcon, BrainCircuitIcon, PaintbrushIcon, PlugIcon, SparklesIcon, Undo2Icon } from "lucide-react";
import { ChatLog, useStickToBottom } from "./chat-log";
import { DraftThumbnail, UsageLine, WorkingLine } from "./chat-status";
import { COMMANDS } from "./commands";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { Composer } from "./composer";
import { FlowCard } from "./flow";
import { GettingStarted } from "./getting-started";
import { cn } from "./lib/utils";
import { IconButton } from "./icon-button";
import { ModelPicker } from "./models";
import { PlanCard } from "./plan";
import { ReviewCard } from "./review";
import { SessionsMenu } from "./sessions";
import { app, useAppStore } from "./store/instance";
import { selectCanPrompt, selectNeedsDesignSystem, selectSkills, selectWorking } from "./store/selectors";

/**
 * The chat: header, transcript, the plan/flow/review cards and the composer. Each part reads only the
 * state it shows, so a streamed reply re-renders the transcript and leaves the rest alone.
 */
export function ChatScreen() {
  return (
    <div className="flex h-full flex-col">
      <ChatHeader />
      <ChatBody />
      <PlanStatus />
      <FlowStatus />
      <UndoBar />
      <ReviewStatus />
      <ChatComposer />
    </div>
  );
}

function ChatHeader() {
  const sessions = useAppStore((s) => s.sessions);
  const session = useAppStore((s) => s.session);
  const working = useAppStore(selectWorking);
  const title = session?.title ?? "New chat";

  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 border-b px-2">
      <SessionsMenu
        sessions={sessions}
        current={session?.id ?? null}
        disabled={working}
        onNew={app.newSession}
        onOpen={app.openSession}
      />
      <div className="flex min-w-0 flex-1 items-center px-1">
        <span className="truncate text-[12px] font-medium" title={title}>
          {title}
        </span>
      </div>
      <IconButton label="Models: API keys and signed-in CLIs" onClick={() => app.openPanel("models")}>
        <BrainCircuitIcon />
      </IconButton>
      <IconButton label="Design system: style, colors, fonts and tokens" onClick={() => app.openPanel("design")}>
        <PaintbrushIcon />
      </IconButton>
      <IconButton
        label="Skills: design guides the agent follows; add your own from GitHub"
        onClick={() => app.openPanel("skills")}
      >
        <PlugIcon />
      </IconButton>
      <IconButton label="Project: brief, instructions and memory" onClick={() => app.openPanel("project")}>
        <BoxIcon />
      </IconButton>
    </header>
  );
}

/** The scrolling part: update notice, first steps, the transcript and what the turn is doing. */
function ChatBody() {
  const items = useAppStore((s) => s.items);
  const working = useAppStore(selectWorking);
  const draft = useAppStore((s) => s.draft);
  const usage = useAppStore((s) => s.usage);

  // State, not a ref: the viewport mounts with this screen, and the hooks below need to see it arrive.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  // Follows new content while the user is at the bottom; stays put once they scroll up to read.
  const stick = useStickToBottom(scrollEl);
  useEffect(() => app.bindScroll(stick), [stick]);

  return (
    <ScrollArea className="flex-1" viewportRef={setScrollEl}>
      {/* min-h-full: an empty chat centers its start screen in the whole height. */}
      <div className={cn("relative flex flex-col gap-3 p-3", items.length === 0 && "min-h-full")}>
        <UpdateNotice />
        {items.length === 0 && <FirstSteps />}
        <ChatLog items={items} working={working} scrollElement={scrollEl} />
        {working && <WorkingLine />}
        {working && draft && <DraftThumbnail draft={draft} />}
        {usage && <UsageLine usage={usage} />}
      </div>
    </ScrollArea>
  );
}

function UpdateNotice() {
  const update = useAppStore((s) => s.update);
  if (!update) return null;

  return (
    <Alert>
      <SparklesIcon />
      <AlertTitle>9design {update} is available</AlertTitle>
      <AlertDescription>
        <p>
          Update the companion with{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">
            npm i -g @9design/companion@latest --prefer-online
          </code>
          , then restart it.
        </p>
        {/* The plugin is built from the repository (it is not on the Figma Community), so it updates by hand too. */}
        <p>
          Then update the plugin in the folder you cloned:{" "}
          <code className="rounded bg-muted px-1 font-mono text-xs">
            git pull && pnpm install && pnpm --filter @9design/plugin build
          </code>
          , and reopen it.
        </p>
      </AlertDescription>
    </Alert>
  );
}

function FirstSteps() {
  const canPrompt = useAppStore(selectCanPrompt);
  const hasBrief = useAppStore((s) => !!s.workspace?.brief.trim());
  const newProject = useAppStore(selectNeedsDesignSystem);

  return (
    <GettingStarted
      canPrompt={canPrompt}
      hasBrief={hasBrief}
      newProject={newProject}
      onSend={(text) => app.sendPrompt(text)}
      onPickDesignSystem={() => app.openPanel("design")}
    />
  );
}

function PlanStatus() {
  const plan = useAppStore((s) => s.plan);
  const working = useAppStore(selectWorking);
  if (!plan) return null;

  return <PlanCard plan={plan} working={working} onApprove={app.approvePlan} onDismiss={app.dismissPlan} />;
}

function FlowStatus() {
  const flow = useAppStore((s) => s.flow);
  const working = useAppStore(selectWorking);
  if (!flow) return null;

  return <FlowCard flow={flow} working={working} onShow={app.showNode} onContinue={app.continueFlow} />;
}

function UndoBar() {
  const shown = useAppStore((s) => s.undoAvailable && !selectWorking(s));
  if (!shown) return null;

  return (
    <div className="mx-2.5 mb-1.5 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-1.5 text-xs text-muted-foreground">
      <span>Not what you wanted?</span>
      <Button variant="outline" size="xs" onClick={app.undoTurn}>
        <Undo2Icon /> Undo AI changes
      </Button>
    </div>
  );
}

function ReviewStatus() {
  const review = useAppStore((s) => s.review);
  const stale = useAppStore((s) => s.reviewStale);
  const working = useAppStore(selectWorking);
  if (!review) return null;

  return (
    <ReviewCard
      review={review}
      stale={stale}
      working={working}
      onShow={app.showNode}
      onDismiss={app.dismissReview}
      onFix={app.fixReview}
    />
  );
}

function ChatComposer() {
  const skills = useAppStore(selectSkills);
  const working = useAppStore(selectWorking);
  const context = useAppStore((s) => s.context);
  const autoReview = useAppStore((s) => s.workspace?.autoReview ?? true);
  const approvePlans = useAppStore((s) => s.workspace?.approvePlans ?? true);
  const providers = useAppStore((s) => s.providers);
  const model = useAppStore((s) => s.model);
  const ready = useAppStore(selectCanPrompt);

  return (
    <Composer
      commands={COMMANDS}
      skills={skills}
      busy={working}
      context={context}
      onSend={app.sendPrompt}
      onStop={app.abort}
      autoReview={autoReview}
      onAutoReview={app.setAutoReview}
      approvePlans={approvePlans}
      onApprovePlans={app.setApprovePlans}
      onManageSkills={() => app.openPanel("skills")}
      ready={ready}
      picker={<ModelPicker providers={providers} value={model} onChange={app.chooseModel} disabled={working} compact />}
    />
  );
}
