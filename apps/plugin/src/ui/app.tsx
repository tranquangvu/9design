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
import { CenteredSpinner, EnterPairingCode, Pairing, WaitingForCompanion } from "./setup";
import { app, appStore, useAppStore } from "./store/instance";
import { OnboardingScreen } from "./onboarding";
import { selectNeedsDesignSystem, selectNeedsOnboarding, selectNeedsSetup, selectWorking } from "./store/selectors";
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

/**
 * The connection to the companion, made again for a new pairing token (`connectKey`). Without a token it
 * asks to pair; the token it gets back does not reconnect, the same socket goes on with it.
 */
function useCompanion() {
  const ready = useAppStore((s) => s.ready);
  const projectId = useAppStore((s) => s.projectId);
  const connectKey = useAppStore((s) => s.connectKey);

  useEffect(() => {
    if (!ready) return;

    const token = appStore.getState().token;
    const connection = new CompanionConnection(token, projectId, app.onServerMessage, app.onStatus, app.onPaired);
    const detach = app.attach(connection);
    return () => {
      detach();
      connection.close();
    };
  }, [ready, projectId, connectKey]);
}

/** Pairing, then the first-run steps (or a model, when none is ready), then the first design system; after that the chat or the panel the user opened. */
function Screen(): ReactNode {
  const ready = useAppStore((s) => s.ready);
  const pairManually = useAppStore((s) => s.pairManually);
  const pairing = useAppStore((s) => s.pairing);
  const status = useAppStore((s) => s.status);
  const notice = useAppStore((s) => s.notice);
  const token = useAppStore((s) => s.token);
  const needsSetup = useAppStore(selectNeedsSetup);
  const needsOnboarding = useAppStore(selectNeedsOnboarding);
  const needsDesignSystem = useAppStore(selectNeedsDesignSystem);
  const panel = useAppStore((s) => s.panel);

  if (!ready) return <CenteredSpinner />;
  if (pairManually || status === "unauthorized")
    return (
      <Pairing
        error={status === "unauthorized" ? notice || "Pairing failed." : ""}
        onSubmit={app.savePairToken}
        onPairAgain={app.pairAgain}
      />
    );
  if (status === "pairing" && pairing)
    return (
      <EnterPairingCode
        {...pairing}
        onSubmit={app.sendPairCode}
        onNewCode={app.pairAgain}
        onPasteToken={app.pasteToken}
      />
    );
  if (status !== "authed") return <WaitingForCompanion paired={!!token} />;
  // First run on this computer: a model, then photo keys. A panel the user opened (the chat's links) stays on top.
  if (needsOnboarding && panel === null) return <OnboardingScreen />;
  if (needsSetup) return <ConnectModelScreen />;
  // A new file opens on the chat: the first prompt and what it attaches (a brand guide, a brief) set the
  // design system up. Choosing it by hand is the Design panel, in its first-run form.
  if (needsDesignSystem && panel === "design") return <FirstRunDesignScreen />;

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
