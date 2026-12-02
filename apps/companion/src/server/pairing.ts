import { randomInt, timingSafeEqual } from "node:crypto";

/**
 * Pairing without pasting the token: a plugin that has no token asks, the companion shows a
 * six-digit code where only the user can see it (its terminal, or a system dialog), and the user
 * types that code into the plugin. The plugin gets the token once it proves it knows the code.
 *
 * Any web page can open a socket with the same opaque origin as the plugin, so the code is the
 * security boundary. It never goes over the socket, and guessing it is kept out of reach:
 *  - a fresh code per request, valid for a short while, at most a few tries, then it is gone;
 *  - only one request at a time: a second one while it waits ends both (one is not the user's);
 *  - after a request that did not end in pairing, requests are refused for a short cooldown, so a
 *    page cannot keep asking for new codes to guess.
 */

/** Shows a code to the user until `signal` aborts (paired, expired, refused or withdrawn). */
export type PairingAnnouncer = (
  code: string,
  expiresInMs: number,
  signal: AbortSignal,
  outcome: Promise<PairingEnd>,
) => void;

export type PairingEnd = "paired" | "denied" | "timeout" | "busy" | "withdrawn";

export interface PairingTicket {
  readonly expiresInMs: number;
  /** Tries left for this code. */
  readonly attemptsLeft: number;
  /** "ok": paired; "wrong": try again; "locked": no tries left (the ticket ended as denied). */
  check(code: unknown): "ok" | "wrong" | "locked";
  /** The plugin went away: withdraw the code (no cooldown). */
  withdraw(): void;
  /** How the ticket ended. */
  readonly ended: Promise<PairingEnd>;
}

export interface PairingGateOptions {
  /** How long a code is valid. */
  timeoutMs?: number;
  /** Wrong codes allowed before the code is gone. */
  attempts?: number;
  /** How long requests are refused after one that did not end in pairing. */
  cooldownMs?: number;
  now?: () => number;
  log?: (text: string) => void;
  /** Tests pick the code. */
  code?: () => string;
}

export const CODE_LENGTH = 6;

export class PairingGate {
  private pending: { end: (reason: PairingEnd) => void } | null = null;
  private refuseUntil = 0;
  private readonly timeoutMs: number;
  private readonly attempts: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly log: (text: string) => void;
  private readonly newCode: () => string;

  constructor(
    private announcer: PairingAnnouncer | null,
    opts: PairingGateOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.attempts = opts.attempts ?? 3;
    this.cooldownMs = opts.cooldownMs ?? 10_000;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
    this.newCode = opts.code ?? (() => String(randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0"));
  }

  get available() {
    return this.announcer !== null;
  }

  get timeout() {
    return this.timeoutMs;
  }

  /** A new pairing request: a ticket whose code is shown to the user, or why there is none. */
  start(): PairingTicket | "busy" | "unavailable" {
    const announcer = this.announcer;
    if (!announcer) return "unavailable";
    if (this.now() < this.refuseUntil) return "busy";
    if (this.pending) {
      // Two requests at once: one of them is not the user's plugin, and nobody can tell which.
      this.log("Two Figma plugins asked to pair at the same time; refused both. Open the plugin again to retry.");
      this.pending.end("busy");
      this.cooldown();
      return "busy";
    }

    const code = this.newCode();
    const shown = new AbortController();
    let attemptsLeft = this.attempts;
    let done = false;
    let resolveEnded!: (reason: PairingEnd) => void;
    const ended = new Promise<PairingEnd>((r) => (resolveEnded = r));

    const end = (reason: PairingEnd) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      shown.abort();
      if (this.pending === pending) this.pending = null;
      if (reason !== "paired" && reason !== "withdrawn") this.cooldown();
      resolveEnded(reason);
    };
    const pending = { end };
    const timer = setTimeout(() => end("timeout"), this.timeoutMs);
    this.pending = pending;
    announcer(code, this.timeoutMs, shown.signal, ended);

    const expected = Buffer.from(code);
    return {
      expiresInMs: this.timeoutMs,
      get attemptsLeft() {
        return attemptsLeft;
      },
      check: (given) => {
        if (done) return "locked";
        const typed = Buffer.from(typeof given === "string" ? given.replace(/\D/g, "") : "");
        if (typed.length === expected.length && timingSafeEqual(typed, expected)) {
          end("paired");
          return "ok";
        }
        if (--attemptsLeft > 0) return "wrong";
        end("denied");
        return "locked";
      },
      withdraw: () => end("withdrawn"),
      ended,
    };
  }

  private cooldown() {
    this.refuseUntil = this.now() + this.cooldownMs;
  }
}
