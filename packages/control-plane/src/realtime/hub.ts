import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { MAIN_THREAD_ID, SESSION_COOKIE_NAME } from "@muse/shared";
import type {
  RealtimeClientEvent,
  RealtimeServerEvent,
  RealtimeServerMessage,
} from "@muse/shared";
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

export class RealtimeHub {
  private readonly auth: AuthService;
  private readonly clients = new Set<WebSocket>();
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
    if (pathname !== "/api/ws") return;

    const token = parseCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    const session = this.auth.validateSession(token);
    if (!session) {
      socket.write(
        "HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      socket.destroy();
      return;
    }

    if (!this.wss) {
      this.wss = new WebSocketServer({ noServer: true });
    }
    this.wss.handleUpgrade(request, socket, head, (ws) => {
      this.registerClient(ws);
    });
  };

  private wss: WebSocketServer | null = null;

  constructor(auth: AuthService) {
    this.auth = auth;
  }

  attach(server: HttpServer): void {
    server.on("upgrade", this.upgradeHandler);
  }

  private registerClient(ws: WebSocket): void {
    this.clients.add(ws);
    const remove = () => {
      this.clients.delete(ws);
    };
    ws.on("close", remove);
    ws.on("error", remove);
    ws.on("message", (data) => {
      try {
        const parsed = JSON.parse(data.toString("utf8")) as RealtimeClientEvent;
        if (parsed.type === "ping") {
          this.sendTo(ws, { type: "pong" });
        }
      } catch {
        // Ignore malformed client frames.
      }
    });
    this.sendTo(ws, { type: "connected", threadId: MAIN_THREAD_ID });
  }

  private sendTo(ws: WebSocket, message: RealtimeServerMessage): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(message));
  }

  broadcast(event: RealtimeServerEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  close(): void {
    for (const client of this.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore already closed sockets.
      }
    }
    this.clients.clear();
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
  }
}
