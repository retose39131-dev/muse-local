import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { BROWSER_VNC_PATH, SESSION_COOKIE_NAME } from "@muse/shared";
import { WebSocket, WebSocketServer } from "ws";
import type { AuthService } from "../auth/service.js";

function parseCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const rawValue = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return undefined;
}

function toBuffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) {
    return Buffer.concat(data.map((item) => toBuffer(item)));
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(data));
  }
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  return Buffer.from(String(data));
}

function writeHttpError(socket: Duplex, status: number, statusText: string): void {
  if (socket.destroyed) return;
  socket.write(
    `HTTP/1.1 ${status} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
  socket.destroy();
}

export interface VncWebSocketProxyOptions {
  auth: AuthService;
  resolveUpstream: () => string | null | Promise<string | null>;
}

interface ProxyPair {
  downstream: WebSocket;
  upstream: WebSocket | null;
}

/**
 * Authenticated WebSocket tunnel that exposes the Sandbox websockify/noVNC
 * endpoint at /api/browser/vnc only for a valid Owner session cookie.
 */
export class VncWebSocketProxy {
  private readonly auth: AuthService;
  private readonly resolveUpstream: VncWebSocketProxyOptions["resolveUpstream"];
  private readonly pairs = new Set<ProxyPair>();
  private readonly wss: WebSocketServer;
  private readonly upgradeHandler = (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void => {
    let pathname: string;
    try {
      pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    } catch {
      return;
    }
    if (pathname !== BROWSER_VNC_PATH) return;

    const token = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    const session = this.auth.validateSession(token);
    if (!session) {
      writeHttpError(socket, 401, "Unauthorized");
      return;
    }

    const requestedProtocols = extractRequestedProtocols(request);
    void Promise.resolve()
      .then(() => this.resolveUpstream())
      .then((upstreamUrl) => {
        if (!upstreamUrl) {
          writeHttpError(socket, 503, "Service Unavailable");
          return;
        }
        if (socket.destroyed) return;
        const protocol =
          requestedProtocols.find((value) => value === "binary") ??
          requestedProtocols[0] ??
          "binary";
        this.wss.handleUpgrade(request, socket, head, (downstream) => {
          this.bridge(downstream, upstreamUrl, protocol);
        });
      })
      .catch(() => {
        writeHttpError(socket, 502, "Bad Gateway");
      });
  };

  constructor(options: VncWebSocketProxyOptions) {
    this.auth = options.auth;
    this.resolveUpstream = options.resolveUpstream;
    this.wss = new WebSocketServer({
      noServer: true,
      handleProtocols: (protocols) => {
        if (protocols.has("binary")) return "binary";
        const first = protocols.values().next();
        return first.done ? false : first.value;
      },
    });
  }

  attach(server: HttpServer): void {
    server.on("upgrade", this.upgradeHandler);
  }

  private bridge(
    downstream: WebSocket,
    upstreamUrl: string,
    protocol: string | undefined,
  ): void {
    const pair: ProxyPair = { downstream, upstream: null };
    this.pairs.add(pair);

    const queued: Array<{ data: Buffer; binary: boolean }> = [];
    let upstreamOpen = false;

    const cleanup = () => {
      this.pairs.delete(pair);
    };

    let upstream: WebSocket;
    try {
      upstream = new WebSocket(
        upstreamUrl,
        protocol ? [protocol] : undefined,
        {
          perMessageDeflate: false,
          maxPayload: 16 * 1024 * 1024,
        },
      );
    } catch {
      downstream.close(1011, "VNC upstream unavailable");
      cleanup();
      return;
    }
    pair.upstream = upstream;

    upstream.on("open", () => {
      upstreamOpen = true;
      for (const item of queued.splice(0)) {
        upstream.send(item.data, { binary: item.binary });
      }
    });

    downstream.on("message", (data, isBinary) => {
      const buffer = toBuffer(data);
      if (upstreamOpen && upstream.readyState === WebSocket.OPEN) {
        upstream.send(buffer, { binary: isBinary });
      } else if (queued.length < 256) {
        queued.push({ data: buffer, binary: isBinary });
      }
    });

    upstream.on("message", (data, isBinary) => {
      if (downstream.readyState !== WebSocket.OPEN) return;
      downstream.send(toBuffer(data), { binary: isBinary });
    });

    downstream.on("close", (code, reason) => {
      cleanup();
      if (
        upstream.readyState === WebSocket.OPEN ||
        upstream.readyState === WebSocket.CONNECTING
      ) {
        upstream.close(code === 1000 ? 1000 : 1000, reason.toString());
      }
    });

    downstream.on("error", () => {
      cleanup();
      upstream.terminate();
    });

    upstream.on("close", (code, reason) => {
      cleanup();
      if (downstream.readyState === WebSocket.OPEN) {
        downstream.close(
          code === 1000 || code === 1001 ? 1000 : 1011,
          reason.toString(),
        );
      } else if (downstream.readyState === WebSocket.CONNECTING) {
        downstream.terminate();
      }
    });

    upstream.on("error", () => {
      cleanup();
      if (downstream.readyState === WebSocket.OPEN) {
        downstream.close(1011, "VNC upstream error");
      } else if (downstream.readyState === WebSocket.CONNECTING) {
        downstream.terminate();
      }
    });
  }

  close(): void {
    for (const pair of [...this.pairs]) {
      try {
        pair.upstream?.terminate();
      } catch {
        // Ignore already closed sockets.
      }
      try {
        pair.downstream.terminate();
      } catch {
        // Ignore already closed sockets.
      }
    }
    this.pairs.clear();
    this.wss.close();
  }
}

function extractRequestedProtocols(request: IncomingMessage): string[] {
  const raw = request.headers["sec-websocket-protocol"];
  if (!raw) return [];
  const value = Array.isArray(raw) ? raw.join(",") : raw;
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
