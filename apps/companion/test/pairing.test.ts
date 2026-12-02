import { afterEach, describe, expect, it, vi } from "vitest";
import { PairingGate, type PairingAnnouncer, type PairingTicket } from "../src/server/pairing";
import { box, codeCard, logoLines, visibleLength } from "../src/terminal";

/** Records every code shown, and whether its display was taken down. */
function recorder() {
  const shown: { code: string; signal: AbortSignal }[] = [];
  const announce: PairingAnnouncer = (code, _ms, signal) => void shown.push({ code, signal });
  return { shown, announce };
}

const ticket = (t: ReturnType<PairingGate["start"]>) => {
  if (typeof t === "string") throw new Error(`no ticket: ${t}`);
  return t as PairingTicket;
};

describe("PairingGate", () => {
  afterEach(() => void vi.useRealTimers());

  it("is unavailable with nowhere to show a code", () => {
    expect(new PairingGate(null).start()).toBe("unavailable");
  });

  it("shows a fresh six-digit code and pairs the plugin that sends it back", async () => {
    const { shown, announce } = recorder();
    const t = ticket(new PairingGate(announce).start());
    expect(shown[0]!.code).toMatch(/^\d{6}$/);
    expect(t.check(` ${shown[0]!.code.slice(0, 3)} ${shown[0]!.code.slice(3)} `)).toBe("ok"); // spaces are fine
    expect(await t.ended).toBe("paired");
    expect(shown[0]!.signal.aborted).toBe(true);
  });

  it("allows a few wrong codes, then refuses and cools down", async () => {
    let now = 0;
    const { shown, announce } = recorder();
    const gate = new PairingGate(announce, { code: () => "123456", cooldownMs: 5000, now: () => now });
    const t = ticket(gate.start());
    expect(t.check("000000")).toBe("wrong");
    expect(t.attemptsLeft).toBe(2);
    expect(t.check("111111")).toBe("wrong");
    expect(t.check("222222")).toBe("locked");
    expect(t.check("123456")).toBe("locked"); // the right code is no use any more
    expect(await t.ended).toBe("denied");
    expect(shown[0]!.signal.aborted).toBe(true);

    now = 1000;
    expect(gate.start()).toBe("busy");
    now = 6000;
    expect(ticket(gate.start()).check("123456")).toBe("ok");
  });

  it("expires the code", async () => {
    vi.useFakeTimers();
    const gate = new PairingGate(recorder().announce, { code: () => "123456", timeoutMs: 1000 });
    const t = ticket(gate.start());
    vi.advanceTimersByTime(1000);
    expect(await t.ended).toBe("timeout");
    expect(t.check("123456")).toBe("locked");
  });

  it("ends both requests when a second one comes while a code is shown", async () => {
    const { shown, announce } = recorder();
    const gate = new PairingGate(announce);
    const first = ticket(gate.start());
    expect(gate.start()).toBe("busy");
    expect(await first.ended).toBe("busy");
    expect(shown).toHaveLength(1);
  });

  it("takes the code down without a cooldown when the plugin goes away", async () => {
    const { shown, announce } = recorder();
    const gate = new PairingGate(announce, { cooldownMs: 60_000 });
    const t = ticket(gate.start());
    t.withdraw();
    expect(await t.ended).toBe("withdrawn");
    expect(shown[0]!.signal.aborted).toBe(true);
    expect(typeof gate.start()).toBe("object"); // reopening the plugin gets a new code right away
  });
});

describe("terminal cards", () => {
  it("draws boxes whose borders line up", () => {
    const lines = box(["short", "a much longer line"], { title: "Title" }).split("\n");
    expect(new Set(lines.map(visibleLength)).size).toBe(1);
  });

  it("draws the logo's mark from its geometry: a ring and a stem, ten rows of twenty", () => {
    const lines = logoLines(); // no TTY in tests: the white mark alone
    expect(lines).toHaveLength(10);
    expect(lines.every((l) => visibleLength(l) === 20)).toBe(true);
    // The stem is the rightmost column of the mark on the rows of the ring.
    expect(lines.filter((l) => /█/.test(l)).length).toBeGreaterThanOrEqual(5);
  });

  it("spaces the pairing code for reading", () => {
    expect(codeCard("482917", 120_000)).toContain("4 8 2   9 1 7");
    expect(codeCard("482917", 120_000)).toContain("Expires in 2 minutes");
  });
});
