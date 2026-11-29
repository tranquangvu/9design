import { buildKit, importKit, KIT_LIMIT, kitHash, parseKit } from "../kit";
import type { Connection } from "./connection";

const PUSH_DELAY_MS = 3000;

const kitEnabled = () => process.env.NINEDESIGN_KIT !== "off";

/**
 * The team kit in the Figma file (shared plugin data): pulled into this computer on connect, then
 * pushed back a moment after the workspace changes. Never holds keys, instructions or memory of
 * the user (kit.ts decides what goes in).
 */
export class KitSync {
  private timer?: NodeJS.Timeout;
  /** Hash of the kit the file holds, as far as this connection knows. */
  private pushed = "";
  /** Pushing starts only after the first pull, so a fresh computer never overwrites the team's kit. */
  private ready = false;

  constructor(private conn: Connection) {}

  /** On connect: fill what this computer lacks from the file's kit, then keep the file up to date. */
  async start() {
    if (!kitEnabled()) return;

    try {
      const kit = await this.read();
      if (kit) {
        this.pushed = kitHash(kit);
        const imported = await importKit(this.conn.projectId, kit, true);
        if (imported.length) {
          this.conn.send({ type: "notice", text: `Team kit from this file: ${imported.join(", ")}.` });
          await this.conn.sendWorkspace();
        }
      }
    } catch {
      // older plugin or no access: the kit just is not shared
    }

    this.ready = true;
    this.schedulePush();
  }

  /** Push soon; changes in quick succession make one push. */
  schedulePush() {
    if (!this.ready || !kitEnabled()) return;

    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.push(false).catch(() => undefined), PUSH_DELAY_MS);
    this.timer.unref?.();
  }

  /** The plugin left: a push now would only wait for a tool call nobody answers. */
  stop() {
    this.ready = false;
    clearTimeout(this.timer);
  }

  /** /kit pull: import the file's kit, replacing what this computer has. */
  async pull() {
    const kit = await this.read();
    if (!kit) return this.conn.notify("This file has no team kit yet.");

    const imported = await importKit(this.conn.projectId, kit, false);
    this.conn.notify(`Pulled the team kit from the file: ${imported.join(", ") || "nothing new"}.`);
    await this.conn.sendWorkspace();
  }

  /** Write the project's kit into the file when it changed (`force`: even when it did not). */
  async push(force: boolean): Promise<string> {
    const { kit, skipped } = await buildKit(this.conn.projectId);
    const hash = kitHash(kit);
    if (!force && hash === this.pushed) return "The file's team kit is up to date.";
    if (!kit.designSystem && !kit.brief && !kit.memory && !kit.skills)
      return "Nothing to share yet (no design system, brief, memory or project skills).";

    let text = JSON.stringify(kit);
    if (text.length > KIT_LIMIT) {
      delete kit.skills;
      skipped.push("project skills (the kit is too large)");
      text = JSON.stringify(kit);
    }
    await this.conn.callTool("kit_write", { kit: text }, "agent");
    this.pushed = hash;

    const shared = [
      kit.designSystem && "design system",
      kit.brief && "brief",
      kit.memory && `${kit.memory.length} memory items`,
      kit.skills && `${kit.skills.length} skills`,
    ].filter(Boolean);
    return `Saved the team kit into this file (${shared.join(", ")}).${skipped.length ? ` Skipped: ${skipped.join("; ")}.` : ""}`;
  }

  private async read() {
    const result = (await this.conn.callTool("kit_read", {}, "agent")) as { kit: string | null };
    return parseKit(result.kit ?? undefined);
  }
}
