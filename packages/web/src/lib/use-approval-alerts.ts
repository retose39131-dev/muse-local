import { useCallback, useEffect, useRef, useState } from "react";
import type { ActiveRunSummary } from "@muse/shared";
import { api } from "./api";

export function useApprovalAlerts(): {
  pendingCount: number;
  activeRuns: ActiveRunSummary[];
  refresh: () => Promise<void>;
} {
  const [pendingCount, setPendingCount] = useState(0);
  const [activeRuns, setActiveRuns] = useState<ActiveRunSummary[]>([]);
  const refreshTimer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.systemActivity();
      setPendingCount(result.pendingApprovals);
      setActiveRuns(result.activeRuns);
    } catch {
      // Keep the last known activity; the main views surface API errors.
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const scheduleRefresh = () => {
      if (refreshTimer.current !== null) return;
      refreshTimer.current = window.setTimeout(() => {
        refreshTimer.current = null;
        if (!disposed) void refresh();
      }, 60);
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        void refresh();
      };
      socket.onmessage = (messageEvent) => {
        try {
          const event = JSON.parse(String(messageEvent.data)) as {
            type?: string;
          };
          if (
            event.type === "approval.created" ||
            event.type === "approval.updated" ||
            event.type === "run.updated" ||
            event.type === "thread.deleted" ||
            event.type === "routine.updated"
          ) {
            scheduleRefresh();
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

    void refresh();
    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      socket?.close();
    };
  }, [refresh]);

  return { pendingCount, activeRuns, refresh };
}
