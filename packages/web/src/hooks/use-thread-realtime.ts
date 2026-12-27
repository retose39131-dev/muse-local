import { useEffect, useRef, useState } from "react";
import type { ThreadRealtimeEvent } from "../lib/thread-chat-reducer";

export type ConnectionState = "connecting" | "online" | "reconnecting";

export interface ThreadRealtimeOptions {
  onEvent: (event: ThreadRealtimeEvent) => void;
  onOpen: () => void;
}

function parseRealtimeEvent(data: unknown): ThreadRealtimeEvent | null {
  try {
    const payload = JSON.parse(String(data)) as unknown;
    return payload && typeof payload === "object"
      ? (payload as ThreadRealtimeEvent)
      : null;
  } catch {
    return null;
  }
}

/**
 * Owns the per-Thread WebSocket lifecycle, reconnection backoff and
 * snapshot/delta dispatch while keeping state reconciliation pure.
 */
export function useThreadRealtime(
  threadId: string,
  { onEvent, onOpen }: ThreadRealtimeOptions,
): ConnectionState {
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const onEventRef = useRef(onEvent);
  const onOpenRef = useRef(onOpen);
  onEventRef.current = onEvent;
  onOpenRef.current = onOpen;

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      setConnection(attempt === 0 ? "connecting" : "reconnecting");
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setConnection("online");
        onOpenRef.current();
      };
      socket.onmessage = (messageEvent) => {
        const event = parseRealtimeEvent(messageEvent.data);
        if (event) onEventRef.current(event);
      };
      socket.onerror = () => {
        socket?.close();
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnection("reconnecting");
        const delay = Math.min(3_000, 400 * 2 ** Math.min(attempt, 3));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [threadId]);

  return connection;
}
