import { useEffect } from "react";
import { app, useAppStore } from "./store/instance";

/** How long a toast stays up. */
const TOAST_MS = 4000;

/** A short message at the bottom of the window ("Key saved…"), hidden after a few seconds. */
export function Toast() {
  const toast = useAppStore((s) => s.toast);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(app.clearToast, TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-24 z-50 flex justify-center">
      <div className="rounded-md bg-foreground px-3 py-2 text-xs text-background shadow-lg">{toast}</div>
    </div>
  );
}
