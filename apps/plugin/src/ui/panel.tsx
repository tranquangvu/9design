import type { ReactNode } from "react";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { cn } from "./lib/utils";

/** Full-height screen with a title bar, a scrolling body and an optional action footer. */
export function Panel({
  title,
  onClose,
  footer,
  children,
}: {
  title: ReactNode;
  onClose?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <div className="flex-1 truncate font-semibold">{title}</div>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>
            Done
          </Button>
        )}
      </header>
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-6 p-3">{children}</div>
      </ScrollArea>
      {footer && <footer className="flex shrink-0 items-center justify-end gap-2 border-t p-3">{footer}</footer>}
    </div>
  );
}

/** A titled group inside a panel. */
export function Section({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      {children}
    </section>
  );
}
