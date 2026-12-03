import { DEFAULT_PORT, PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "@9design/shared/protocol";

export type ConnStatus = "connecting" | "open" | "pairing" | "authed" | "offline" | "unauthorized";

/**
 * WebSocket client to the local companion. Reconnects with backoff while the
 * companion is offline; stops after an auth failure (needs a new token or another try).
 * Without a token it asks to pair: the user allows it on the companion's side and the
 * companion sends the token, which `onPaired` keeps for next time.
 */
export class CompanionConnection {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private token: string,
    private projectId: string,
    private onMessage: (msg: ServerMessage) => void,
    private onStatus: (status: ConnStatus) => void,
    private onPaired: (token: string) => void,
    private port = DEFAULT_PORT,
  ) {
    this.connect();
  }

  send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
  }

  private hello() {
    this.send({ type: "hello", token: this.token, projectId: this.projectId, protocol: PROTOCOL_VERSION });
  }

  private connect() {
    this.onStatus("connecting");
    const ws = new WebSocket(`ws://localhost:${this.port}`);
    this.ws = ws;
    let unauthorized = false;

    ws.onopen = () => {
      this.onStatus("open");
      if (this.token) this.hello();
      else this.send({ type: "pair_request", protocol: PROTOCOL_VERSION });
    };
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "hello_ok") {
        this.retry = 0;
        this.onStatus("authed");
      }
      if (msg.type === "pair_pending") this.onStatus("pairing");
      if (msg.type === "paired") {
        this.token = msg.token;
        this.onPaired(msg.token);
        this.hello();
      }
      if (msg.type === "auth_error") unauthorized = true;
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.closed) return;
      if (unauthorized) return this.onStatus("unauthorized");
      this.onStatus("offline");
      const delay = Math.min(10_000, 1000 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }
}
