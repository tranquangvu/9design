import { useState } from "react";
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
              Run <Code>9design token</Code> on this computer and paste the token it prints, or ask the companion again
              and allow the connection there.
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
              Ask the companion again
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

/** The companion asked the user (in its terminal or a dialog) whether to allow this plugin. */
export function AwaitingApproval({ onPasteToken }: { onPasteToken: () => void }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Logo className="mb-2 size-10" />
          <CardTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4" /> Allow the connection
          </CardTitle>
          <CardDescription>
            The companion is asking whether to let this plugin connect. Answer <Code>y</Code> in the terminal where{" "}
            <Code>9design</Code> runs (or click Allow in the dialog that opened). You only do this once.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" className="w-full" onClick={onPasteToken}>
            Paste a pairing token instead
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}

export function WaitingForCompanion({ onPasteToken }: { onPasteToken: () => void }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Logo className="mb-2 size-10" />
          <CardTitle className="flex items-center gap-2">
            <Loader2Icon className="size-4 animate-spin" /> Waiting for the companion
          </CardTitle>
          <CardDescription>
            Start it in a terminal with <Code>npx @9design/companion</Code> (or <Code>9design</Code> once installed,{" "}
            <Code>pnpm dev:companion</Code> from the source). Retrying on <Code>ws://localhost:7777</Code>…
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" className="w-full" onClick={onPasteToken}>
            Paste a pairing token
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
