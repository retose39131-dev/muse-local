import WebSocket from "ws";
import type { RealtimeServerEvent } from "@muse/shared";

export interface RealtimeTestClient {
  events: RealtimeServerEvent[];
  waitFor: (
    predicate: (event: RealtimeServerEvent) => boolean,
    timeoutMs?: number,
  ) => Promise<RealtimeServerEvent>;
  close: () => Promise<void>;
}

export async function connectRealtime(
  serverUrl: string,
  cookie: string,
): Promise<RealtimeTestClient> {
  const wsUrl = `${serverUrl.replace(/^http/, "ws")}/api/ws`;
  const socket = new WebSocket(wsUrl, { headers: { cookie } });
  const events: RealtimeServerEvent[] = [];
  const waiters = new Set<{
    predicate: (event: RealtimeServerEvent) => boolean;
    resolve: (event: RealtimeServerEvent) => void;
  }>();

  socket.on("message", (data) => {
    const message = JSON.parse(data.toString("utf8")) as RealtimeServerEvent;
    events.push(message);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(message)) {
        waiters.delete(waiter);
        waiter.resolve(message);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out opening authenticated WebSocket"));
    }, 5_000);
    socket.once("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once("unexpected-response", (_request, response) => {
      clearTimeout(timer);
      reject(new Error(`Unexpected HTTP ${response.statusCode}`));
    });
  });

  return {
    events,
    waitFor(predicate, timeoutMs = 5_000) {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise<RealtimeServerEvent>((resolve, reject) => {
        const waiter = {
          predicate,
          resolve: (event: RealtimeServerEvent) => {
            clearTimeout(timer);
            resolve(event);
          },
        };
        const timer = setTimeout(() => {
          waiters.delete(waiter);
          reject(
            new Error(
              `Timed out waiting for realtime event. Received: ${JSON.stringify(
                events.map((event) => event.type),
              )}`,
            ),
          );
        }, timeoutMs);
        waiters.add(waiter);
      });
    },
    close() {
      return new Promise<void>((resolve) => {
        if (socket.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        socket.once("close", () => resolve());
        socket.close();
      });
    },
  };
}

export async function connectRealtimeUnauthorized(
  serverUrl: string,
): Promise<number> {
  const wsUrl = `${serverUrl.replace(/^http/, "ws")}/api/ws`;
  return new Promise<number>((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error("Timed out waiting for unauthorized response"));
    }, 5_000);
    socket.once("unexpected-response", (_request, response) => {
      clearTimeout(timer);
      socket.terminate();
      resolve(response.statusCode ?? 0);
    });
    socket.once("open", () => {
      clearTimeout(timer);
      socket.terminate();
      reject(new Error("Unauthenticated WebSocket unexpectedly connected"));
    });
    socket.once("error", () => {
      // Some runtime versions emit error after unexpected-response; the
      // unexpected-response handler is authoritative here.
    });
  });
}
