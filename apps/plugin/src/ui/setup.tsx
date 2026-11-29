import { useState } from "react";
import { Loader2Icon, PlugZapIcon } from "lucide-react";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./components/ui/card";
import { Input } from "./components/ui/input";
import { Logo } from "./logo";

const Code = ({ children }: { children: string }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
);

export function Pairing({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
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
              Start the 9design companion on this computer (<Code>9design</Code>, or <Code>pnpm dev:companion</Code>{" "}
              from the source) and paste the pairing token it prints.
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
          <CardFooter>
            <Button type="submit" className="w-full" disabled={!value.trim()}>
              Connect
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

export function WaitingForCompanion({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Logo className="mb-2 size-10" />
          <CardTitle className="flex items-center gap-2">
            <Loader2Icon className="size-4 animate-spin" /> Waiting for the companion
          </CardTitle>
          <CardDescription>
            Start it with <Code>9design</Code> (or <Code>pnpm dev:companion</Code> from the source). Retrying on{" "}
            <Code>ws://localhost:7777</Code>…
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" className="w-full" onClick={onReset}>
            Use a different pairing token
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
