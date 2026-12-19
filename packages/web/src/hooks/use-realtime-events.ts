import { useEffect, useRef } from "react";

export interface RealtimeEventPayload {
  type: string;
  [key: string]: unknown;
}

/**
 * Subscribes to selected Control Plane WebSocket events. The callback always
 * sees the latest render closure while the socket itself stays open across
 * re-renders. Reconnects with bounded backoff like the thread channel.
 */
export function useRealtimeEvents(
  eventTypes: readonly string[],
  onEvent: (event: RealtimeEventPayload) => void,
): void {
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;
  const typesKey = eventTypes.join("|");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const types = new Set(typesKey ? typesKey.split("|") : []);
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      if (typeof WebSocket === "undefined") return;
      try {
        const protocol = window.location.protocol === "https:" ? "wss" : "ws";
        socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
      } catch {
        return;
      }
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
      };
      socket.onmessage = (messageEvent) => {
        try {
          const event = JSON.parse(
            String(messageEvent.data),
          ) as RealtimeEventPayload;
          if (
            !event ||
            typeof event !== "object" ||
            typeof event.type !== "string"
          ) {
            return;
          }
          if (types.size === 0 || types.has(event.type)) {
            handlerRef.current(event);
          }
        } catch {
          // Ignore malformed frames.
        }
      };
      socket.onerror = () => {
        socket?.close();
      };
      socket.onclose = () => {
        if (disposed) return;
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
  }, [typesKey]);
}
