import type { HistoryItem } from "@9design/shared";

/** Writes the assistant side of a turn into the session log as it streams. */
export class Recorder {
  private current: Extract<HistoryItem, { role: "assistant" }> | null = null;

  constructor(
    private log: HistoryItem[],
    private model: string,
  ) {}

  text(delta: string) {
    if (!this.current) {
      this.current = { role: "assistant", text: "", model: this.model };
      this.log.push(this.current);
    }
    this.current.text += delta;
  }

  /** A tool call ends the current text item: text after it starts a new one. */
  tool(name: string) {
    this.current = null;
    this.log.push({ role: "tool", name });
  }
}
