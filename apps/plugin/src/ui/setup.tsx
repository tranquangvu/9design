import { useEffect, useState } from "react";
import { Loader2Icon, PlugZapIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./components/ui/card";
import { Input } from "./components/ui/input";
import { Logo } from "./logo";

const Code = ({ children }: { children: string }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
);

/** Paste a pairing token: when the companion cannot ask (no terminal), or after a refused request. */
export function Pairing({
  error,
  onSubmit,
  onPairAgain,
}: {
  error: string;
  onSubmit: (token: string) => void;
  onPairAgain: () => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(value);
          }}
        >
          <CardHeader>
            <Logo className="mb-2 size-10" />
            <CardTitle className="flex items-center gap-2">
              <PlugZapIcon className="size-4" /> Pair with the companion
            </CardTitle>
            <CardDescription>
              Run <Code>9design token</Code> on this computer and paste the token it prints, or get a pairing code from
              the companion instead.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Pairing token"
              autoFocus
              aria-invalid={!!error}
            />
            {error && <p className="text-sm text-destructive-foreground">{error}</p>}
          </CardContent>
          <CardFooter className="flex flex-col gap-2">
            <Button type="submit" className="w-full" disabled={!value.trim()}>
              Connect
            </Button>
            <Button type="button" variant="outline" className="w-full" onClick={onPairAgain}>
              Get a pairing code
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

/** The companion shows a pairing code in its terminal (or a dialog): the user types it here. */
export function EnterPairingCode({
  codeLength,
  attemptsLeft,
  wrong,
  onSubmit,
  onNewCode,
  onPasteToken,
}: {
  codeLength: number;
  attemptsLeft: number;
  wrong: boolean;
  onSubmit: (code: string) => void;
  onNewCode: () => void;
  onPasteToken: () => void;
}) {
  const [value, setValue] = useState("");
  const [sent, setSent] = useState("");
  // A wrong code clears the field for the next try.
  useEffect(() => {
    if (wrong) setValue("");
  }, [wrong, attemptsLeft]);
  const submit = (code: string) => {
    if (code.length !== codeLength || code === sent) return;
    setSent(code);
    onSubmit(code);
  };
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(value);
          }}
        >
          <CardHeader>
            <Logo className="mb-2 size-10" />
            <CardTitle className="flex items-center gap-2">
              <ShieldCheckIcon className="size-4" /> Enter the pairing code
            </CardTitle>
            <CardDescription>
              The companion shows a {codeLength}-digit code in the terminal where <Code>9design</Code> runs (or in a
              dialog on your Mac). Type it here. You only do this once.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Input
              value={value}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, codeLength);
                setValue(digits);
                if (digits.length === codeLength) submit(digits);
              }}
              placeholder={"0".repeat(codeLength)}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              aria-label="Pairing code"
              aria-invalid={wrong}
              className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
            />
            {wrong && (
              <p className="text-sm text-destructive-foreground">
                That code is not right. {attemptsLeft} {attemptsLeft === 1 ? "try" : "tries"} left.
              </p>
            )}
          </CardContent>
          {/* A complete code pairs by itself; the button is there for those who look for one. The ways out stay small. */}
          <CardFooter className="flex flex-col gap-2">
            <Button type="submit" className="w-full" disabled={value.length !== codeLength}>
              Pair
            </Button>
            <div className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto px-0 text-muted-foreground"
                onClick={onNewCode}
              >
                Get a new code
              </Button>
              <span aria-hidden>·</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto px-0 text-muted-foreground"
                onClick={onPasteToken}
              >
                Paste a token instead
              </Button>
            </div>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

/** A spinner in the middle of the window: while the plugin starts, or while a paired plugin reconnects. */
export function CenteredSpinner() {
  return (
    <div className="flex h-full items-center justify-center" role="status" aria-label="Loading">
      <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}

/** How long a paired plugin waits on a spinner before it explains how to start the companion. */
const QUIET_WAIT_MS = 8000;

/**
 * No companion yet. A plugin that paired before (it has a token) usually connects within a second, so it
 * shows only a spinner; the instructions come when this is the first run, or when the companion stays away.
 * No token to paste here: a token needs a running companion, and one that cannot show a code asks for it.
 */
export function WaitingForCompanion({ paired }: { paired: boolean }) {
  const [patient, setPatient] = useState(paired);
  useEffect(() => {
    if (!patient) return;
    const t = setTimeout(() => setPatient(false), QUIET_WAIT_MS);
    return () => clearTimeout(t);
  }, [patient]);
  if (patient) return <CenteredSpinner />;

  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Logo className="mb-2 size-10" />
          <CardTitle className="flex items-center gap-2">
            <Loader2Icon className="size-4 animate-spin" /> Start 9design on your computer
          </CardTitle>
          {/* Written for designers: no commands here; the setup guide has them. */}
          <CardDescription>
            The plugin works with the 9design app on your computer. Open it and this window connects by itself. New
            here? Follow the guide at 9design.vercel.app/setup.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
