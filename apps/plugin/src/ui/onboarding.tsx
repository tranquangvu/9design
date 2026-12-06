import { useState } from "react";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { Button } from "./components/ui/button";
import { cn } from "./lib/utils";
import { ModelPicker, ModelsPanel } from "./models";
import { Panel, Section } from "./panel";
import { selectModelReady } from "./store/selectors";
import { app, useAppStore } from "./store/instance";

const STEPS = ["Model", "Photos", "Comments"] as const;

/**
 * The first-run steps, once per computer (existing users see them once too): a model to design
 * with, the photo keys that make photos match the design, and the Figma token /comments needs.
 * Only the model is required. Steps already set up show a check.
 * The project's design system comes after, per file.
 */
export function OnboardingScreen() {
  const providers = useAppStore((s) => s.providers);
  const notice = useAppStore((s) => s.notice);
  const photos = useAppStore((s) => s.workspace?.photos);
  const workspace = useAppStore((s) => s.workspace);
  const model = useAppStore((s) => s.model);
  const modelReady = useAppStore(selectModelReady);
  const [step, setStep] = useState(0);

  const photosReady = !!photos && (photos.unsplash || photos.pexels);
  const figmaReady = !!workspace?.figma.token;
  const done = [modelReady, photosReady, figmaReady];
  const last = step === STEPS.length - 1;
  const next = () => (last ? app.finishOnboarding() : setStep(step + 1));

  return (
    <Panel
      title="Welcome to 9design"
      footer={
        step === 0 ? (
          <Button size="sm" disabled={!modelReady} onClick={() => setStep(1)}>
            Continue <ArrowRightIcon />
          </Button>
        ) : (
          <>
            <Button variant="ghost" size="sm" className="mr-auto" onClick={() => setStep(step - 1)}>
              Back
            </Button>
            {!done[step] && (
              <Button variant="outline" size="sm" onClick={next}>
                Skip for now
              </Button>
            )}
            <Button size="sm" disabled={!done[step]} onClick={next}>
              {last ? (
                "Start designing"
              ) : (
                <>
                  Continue <ArrowRightIcon />
                </>
              )}
            </Button>
          </>
        )
      }
    >
      <ol className="flex items-center gap-2 text-xs">
        {STEPS.map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-border" />}
            <span
              className={cn(
                "flex items-center gap-1.5",
                i === step ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full border text-[11px]",
                  done[i] && "border-primary bg-primary text-primary-foreground",
                  !done[i] && i === step && "border-foreground",
                )}
              >
                {done[i] ? <CheckIcon className="size-3" /> : i + 1}
              </span>
              {label}
            </span>
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <>
          <Intro
            title="Choose the model that designs"
            text="9design runs on a model you bring: your Claude Code or Codex plan through its signed-in CLI, or an API key. Connect one, then pick the model new prompts start with."
          />
          <ModelsPanel providers={providers} send={app.send} error={notice} only="providers" />
          {modelReady && (
            <Section title="Default model">
              <ModelPicker
                providers={providers}
                value={model}
                onChange={app.chooseModel}
                disabled={false}
                className="w-1/2 max-w-none justify-between"
              />
              <p className="text-xs text-muted-foreground">You can switch models for any prompt in the chat.</p>
            </Section>
          )}
        </>
      ) : step === 1 ? (
        <>
          <Intro
            title="Real photos for your designs"
            text="Designs describe the photos they need. Add a free Unsplash or Pexels key and 9design finds a matching photo for each one. You can also do this later in Models."
          />
          <ModelsPanel providers={providers} send={app.send} error={notice} photos={photos} only="photos" />
        </>
      ) : (
        <>
          <Intro
            title="Answer Figma comments"
            text="Figma does not let plugins read comments, so /comments uses Figma's API with a personal access token (scope: file_comments). It stays on this computer and only goes to api.figma.com."
          />
          <ModelsPanel providers={providers} send={app.send} error={notice} workspace={workspace} only="figma" />
        </>
      )}
    </Panel>
  );
}

function Intro({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-xs text-muted-foreground">{text}</p>
    </div>
  );
}
