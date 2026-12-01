/**
 * Pairing without typing the token: a plugin that has no token asks, the user allows it on the
 * companion's side (the terminal it runs in, or a dialog), and the plugin gets the token.
 *
 * Any web page can open a socket with the same opaque origin as the plugin, so the user's "yes"
 * is the security boundary here. Two rules keep a page from slipping its request past that yes:
 *  - only one request waits at a time; a second one while it waits refuses both (the user cannot
 *    tell which one they would be allowing), and
 *  - after a refusal, a timeout or such a collision, requests are refused for a short cooldown,
 *    so a page cannot keep the prompt up or retry until the user opens the plugin.
 */

/** Asks the user whether to allow a pairing request; resolves false when they refuse or `signal` aborts. */
export type PairingApprover = (signal: AbortSignal) => Promise<boolean>;

export type PairingOutcome = "approved" | "denied" | "busy" | "timeout" | "unavailable";

export interface PairingGateOptions {
  /** How long the question stays open. */
  timeoutMs?: number;
  /** How long requests are refused after one that did not end in a yes. */
  cooldownMs?: number;
  now?: () => number;
  log?: (text: string) => void;
}

export class PairingGate {
  private pending: { abort: AbortController; settle: (outcome: PairingOutcome) => void } | null = null;
  private refuseUntil = 0;
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly log: (text: string) => void;

  constructor(
    private approver: PairingApprover | null,
    opts: PairingGateOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    this.cooldownMs = opts.cooldownMs ?? 10_000;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
  }

  get available() {
    return this.approver !== null;
  }

  get timeout() {
    return this.timeoutMs;
  }

  /** Ask the user. `cancel` aborts the question (the plugin went away), which ends it as "denied". */
  request(cancel: AbortSignal): Promise<PairingOutcome> {
    const approver = this.approver;
    if (!approver) return Promise.resolve("unavailable");
    if (this.now() < this.refuseUntil) return Promise.resolve("busy");

    if (this.pending) {
      // Two requests at once: one of them is not the user's plugin, and nobody can tell which.
      this.log("Two Figma plugins asked to connect at the same time; refused both. Open the plugin again to retry.");
      this.pending.settle("busy");
      this.cooldown();
      return Promise.resolve("busy");
    }

    return new Promise<PairingOutcome>((resolve) => {
      const abort = new AbortController();
      const timer = setTimeout(() => settle("timeout"), this.timeoutMs);
      // The plugin closing is not a refusal: reopening it right away may ask again.
      const onCancel = () => settle("denied", false);
      let done = false;

      const settle = (outcome: PairingOutcome, cool = outcome !== "approved") => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cancel.removeEventListener("abort", onCancel);
        abort.abort();
        if (this.pending?.abort === abort) this.pending = null;
        if (cool) this.cooldown();
        resolve(outcome);
      };

      this.pending = { abort, settle };
      if (cancel.aborted) return settle("denied", false);
      cancel.addEventListener("abort", onCancel);

      approver(abort.signal).then(
        (yes) => settle(yes ? "approved" : "denied"),
        () => settle("denied"),
      );
    });
  }

  private cooldown() {
    this.refuseUntil = this.now() + this.cooldownMs;
  }
}
