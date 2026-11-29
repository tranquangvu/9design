import { lookup } from "node:dns/promises";
import { createServer, request as httpRequest } from "node:http";
import { connect, isIP, type AddressInfo } from "node:net";
import { isPrivateAddress } from "./assets";

/**
 * The reference browser's only way out: a forward proxy on a loopback port that connects to
 * public addresses on port 443 and to nothing else.
 *
 * Request interception alone is not a boundary for pages that run scripts: it does not see
 * WebSockets, requests made by workers, or the connections Chrome opens ahead of a request.
 * Behind a proxy every connection of the browser context is a CONNECT we answer. The proxy
 * resolves the name itself and connects to the address it checked, so a DNS answer cannot
 * change between the check and the connection.
 */

export interface ReferenceProxy {
  /** For the browser context's proxyServer. */
  url: string;
  close(): Promise<void>;
}

/** The host's first address, or an error when the name is local or any of its addresses is private. */
export async function publicAddress(hostname: string): Promise<string> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
    throw new Error("local hosts are not allowed");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isPrivateAddress))
    throw new Error("private network addresses are not allowed");
  return addresses[0]!;
}

/**
 * `localOrigins`: exact origins (http://127.0.0.1:port) that are let through as they are.
 * Tests only: nothing in the companion passes one.
 */
export async function startReferenceProxy(localOrigins: () => readonly string[]): Promise<ReferenceProxy> {
  const isLocal = (host: string, port: number) => localOrigins().some((o) => new URL(o).host === `${host}:${port}`);

  // Plain http through the proxy: refused, except to a test origin.
  const server = createServer((req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
    } catch {
      res.writeHead(400);
      return res.end();
    }
    if (url.protocol !== "http:" || !localOrigins().includes(url.origin)) {
      res.writeHead(403);
      return res.end("Only https to public addresses is allowed");
    }
    const upstream = httpRequest(
      {
        host: url.hostname,
        port: url.port || 80,
        method: req.method,
        path: url.pathname + url.search,
        headers: req.headers,
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });

  server.on("connect", (req, socket, head) => {
    socket.on("error", () => {});
    void (async () => {
      try {
        const m = /^(.+):(\d{1,5})$/.exec(req.url ?? "");
        if (!m) throw new Error("bad target");
        const host = m[1]!.replace(/^\[|\]$/g, "");
        const port = Number(m[2]);
        let address: string;
        if (isLocal(host, port)) address = host;
        else {
          if (port !== 443) throw new Error("only port 443");
          address = await publicAddress(host);
        }
        const upstream = connect(port, address, () => {
          socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (head.length) upstream.write(head);
          upstream.pipe(socket);
          socket.pipe(upstream);
        });
        upstream.on("error", () => socket.destroy());
        socket.on("close", () => upstream.destroy());
      } catch {
        socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
