import { afterEach, describe, expect, it, vi } from "vitest";
import { PairingGate } from "../src/server/pairing";

/** An approver that waits until the test answers (or the gate withdraws the question). */
function manualApprover() {
  const asked: { signal: AbortSignal; answer: (yes: boolean) => void }[] = [];
  const approver = (signal: AbortSignal) => new Promise<boolean>((answer) => asked.push({ signal, answer }));
  return { approver, asked };
}

describe("PairingGate", () => {
  afterEach(() => void vi.useRealTimers());

  it("is unavailable without an approver", async () => {
    const gate = new PairingGate(null);
    expect(gate.available).toBe(false);
    expect(await gate.request(new AbortController().signal)).toBe("unavailable");
  });

  it("passes the user's answer on", async () => {
    const { approver, asked } = manualApprover();
    const gate = new PairingGate(approver);
    const result = gate.request(new AbortController().signal);
    asked[0]!.answer(true);
    expect(await result).toBe("approved");
  });

  it("times out, withdraws the question and refuses requests for a while", async () => {
    vi.useFakeTimers();
    let now = 0;
    const { approver, asked } = manualApprover();
    const gate = new PairingGate(approver, { timeoutMs: 1000, cooldownMs: 5000, now: () => now });

    const result = gate.request(new AbortController().signal);
    now = 1000;
    vi.advanceTimersByTime(1000);
    expect(await result).toBe("timeout");
    expect(asked[0]!.signal.aborted).toBe(true);
    asked[0]!.answer(true); // a yes after the timeout changes nothing

    now = 3000;
    expect(await gate.request(new AbortController().signal)).toBe("busy");
    expect(asked).toHaveLength(1); // not even asked

    now = 6001;
    const again = gate.request(new AbortController().signal);
    expect(asked).toHaveLength(2);
    asked[1]!.answer(true);
    expect(await again).toBe("approved");
  });

  it("cools down after a refusal", async () => {
    let now = 0;
    const gate = new PairingGate(async () => false, { cooldownMs: 5000, now: () => now });
    expect(await gate.request(new AbortController().signal)).toBe("denied");
    now = 1000;
    expect(await gate.request(new AbortController().signal)).toBe("busy");
  });

  it("refuses both requests when a second one comes while the first waits", async () => {
    const { approver, asked } = manualApprover();
    const gate = new PairingGate(approver);
    const first = gate.request(new AbortController().signal);
    const second = gate.request(new AbortController().signal);
    expect(await first).toBe("busy");
    expect(await second).toBe("busy");
    expect(asked).toHaveLength(1);
    expect(asked[0]!.signal.aborted).toBe(true);
  });

  it("withdraws the question when the plugin goes away, without a cooldown", async () => {
    const { approver, asked } = manualApprover();
    const gate = new PairingGate(approver, { cooldownMs: 60_000 });
    const cancel = new AbortController();
    const result = gate.request(cancel.signal);
    cancel.abort();
    expect(await result).toBe("denied");
    expect(asked[0]!.signal.aborted).toBe(true);

    // Reopening the plugin right away asks again.
    const again = gate.request(new AbortController().signal);
    expect(asked).toHaveLength(2);
    asked[1]!.answer(false);
    expect(await again).toBe("denied");
  });
});
