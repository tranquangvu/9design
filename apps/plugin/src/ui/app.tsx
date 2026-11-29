import { useEffect, type ReactNode } from "react";
import type { MainToUi } from "../messages";
import { ChatScreen } from "./chat-screen";
import { TooltipProvider } from "./components/ui/tooltip";
import { CompanionConnection } from "./connection";
import { DraftOverlay } from "./draft-overlay";
import {
  ConnectModelScreen,
  DesignScreen,
  FirstRunDesignScreen,
  ModelsScreen,
  ProjectScreen,
  SkillsScreen,
} from "./panel-screens";
import { postToMain } from "./plugin-bridge";
import { ResizeGrip } from "./resize-grip";
import { Pairing, WaitingForCompanion } from "./setup";
import { app, useAppStore } from "./store/instance";
import { selectNeedsDesignSystem, selectNeedsSetup, selectWorking } from "./store/selectors";
import { Toast } from "./toast";

/** The plugin UI: the screen for where setup stands, plus the overlays that sit above every screen. */
export function App() {
  useMainThread();
  useCompanion();

  return (
    <TooltipProvider>
      <Screen />
      <DraftPreview />
      <Toast />
      <ResizeGrip />
    </TooltipProvider>
  );
}

/** Messages from the plugin main thread; `ready` asks it for `init`. */
function useMainThread() {
  useEffect(() => {
    window.onmessage = (ev: MessageEvent) => {
      const msg = ev.data?.pluginMessage as MainToUi | undefined;
      if (msg) app.onMainMessage(msg);
    };
    postToMain({ type: "ready" });

    return () => {
      window.onmessage = null;
      app.dispose();
    };
  }, []);
}

/** The connection to the companion, made again for a new pairing token. */
function useCompanion() {
  const ready = useAppStore((s) => s.ready);
  const token = useAppStore((s) => s.token);
  const projectId = useAppStore((s) => s.projectId);
  const connectKey = useAppStore((s) => s.connectKey);

  useEffect(() => {
    if (!ready || !token) return;

    const connection = new CompanionConnection(token, projectId, app.onServerMessage, app.onStatus);
    const detach = app.attach(connection);
    return () => {
      detach();
      connection.close();
    };
  }, [ready, token, projectId, connectKey]);
}

/** Pairing, then a model, then the first design system; after that the chat or the panel the user opened. */
function Screen(): ReactNode {
  const ready = useAppStore((s) => s.ready);
  const token = useAppStore((s) => s.token);
  const status = useAppStore((s) => s.status);
  const notice = useAppStore((s) => s.notice);
  const needsSetup = useAppStore(selectNeedsSetup);
  const needsDesignSystem = useAppStore(selectNeedsDesignSystem);
  const panel = useAppStore((s) => s.panel);

  if (!ready) return <div className="flex h-full items-center justify-center text-muted-foreground">Loading…</div>;
  if (!token || status === "unauthorized")
    return (
      <Pairing error={status === "unauthorized" ? notice || "Pairing failed." : ""} onSubmit={app.savePairToken} />
    );
  if (status !== "authed") return <WaitingForCompanion onReset={app.resetPairToken} />;
  if (needsSetup) return <ConnectModelScreen />;
  // The first-run design step does not cover a panel the user already opened (models, skills, project).
  if (needsDesignSystem && (panel === null || panel === "design")) return <FirstRunDesignScreen />;

  switch (panel) {
    case "models":
      return <ModelsScreen />;
    case "design":
      return <DesignScreen />;
    case "skills":
      return <SkillsScreen />;
    case "project":
      return <ProjectScreen />;
    default:
      return <ChatScreen />;
  }
}

/** The draft over the whole window, while the turn that writes it runs. */
function DraftPreview() {
  const open = useAppStore((s) => s.draftOpen);
  const draft = useAppStore((s) => s.draft);
  const working = useAppStore(selectWorking);
  if (!open || !draft || !working) return null;

  return <DraftOverlay draft={draft} onClose={closeDraft} />;
}

const closeDraft = () => app.setDraftOpen(false);
