import { useCallback, useEffect, useRef, useState } from "react";
import { isActiveRunStatus, type ActiveRunSummary } from "@muse/shared";
import { statusPhraseForStep, statusPhraseForSubagent } from "../lib/activity-status";
import { api } from "../lib/api";

export function useApprovalAlerts(): {
  pendingCount: number;
  activeRuns: ActiveRunSummary[];
  refresh: () => Promise<void>;
} {
  const [pendingCount, setPendingCount] = useState(0);
  const [activeRuns, setActiveRuns] = useState<ActiveRunSummary[]>([]);
  const refreshTimer = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const result = await api.systemActivity();
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setPendingCount(result.pendingApprovals);
      setActiveRuns(result.activeRuns);
    } catch {
      // Keep the last known activity; the main views surface API errors.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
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
        if (disposed || !mountedRef.current) return;
        try {
          const event = JSON.parse(String(messageEvent.data)) as {
            type?: string;
            run?: {
              id: string;
              threadId: string;
              status: string;
              statusPhrase?: string | null;
              createdAt: string;
            };
            runId?: string;
            subagent?: Parameters<typeof statusPhraseForSubagent>[0];
            step?: Parameters<typeof statusPhraseForStep>[0];
          };
          if (event.type === "run.updated" && event.run) {
            const run = event.run;
            const active = isActiveRunStatus(run.status);
            setActiveRuns((current) => {
              const others = current.filter((item) => item.runId !== run.id);
              if (!active) return others;
              const next: ActiveRunSummary = {
                threadId: run.threadId,
                runId: run.id,
                status: run.status as ActiveRunSummary["status"],
                statusPhrase: run.statusPhrase ?? null,
                createdAt: run.createdAt,
              };
              return [next, ...others];
            });
            return;
          }
          if (event.type === "run.subagent" && event.subagent) {
            const phrase = statusPhraseForSubagent(event.subagent);
            const runId = event.runId;
            if (!phrase || !runId) return;
            setActiveRuns((current) =>
              current.map((item) =>
                item.runId === runId
                  ? { ...item, statusPhrase: phrase }
                  : item,
              ),
            );
            return;
          }
          if (event.type === "run.step" && event.step) {
            const phrase = statusPhraseForStep(event.step);
            const runId = event.runId;
            if (!phrase || !runId) return;
            setActiveRuns((current) =>
              current.map((item) =>
                item.runId === runId
                  ? { ...item, statusPhrase: phrase }
                  : item,
              ),
            );
            return;
          }
          if (
            event.type === "approval.created" ||
            event.type === "approval.updated" ||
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
      mountedRef.current = false;
      refreshSeqRef.current += 1;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (refreshTimer.current !== null) {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = null;
      }
      socket?.close();
    };
  }, [refresh]);

  return { pendingCount, activeRuns, refresh };
}
