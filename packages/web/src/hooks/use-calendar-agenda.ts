import { useCallback, useEffect, useRef, useState } from "react";
import type { CalendarAgendaEventDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";

export interface CalendarAgendaController {
  loading: boolean;
  refreshing: boolean;
  connected: boolean;
  accountEmail: string | null;
  events: CalendarAgendaEventDto[];
  error: string | null;
  refresh: () => Promise<void>;
}

export function useCalendarAgenda({
  enabled,
}: {
  enabled: boolean;
}): CalendarAgendaController {
  const [connected, setConnected] = useState(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [events, setEvents] = useState<CalendarAgendaEventDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const loadedRef = useRef(false);
  const requestTokenRef = useRef(0);

  const refresh = useCallback(async () => {
    const token = ++requestTokenRef.current;
    const silent = loadedRef.current;
    setError(null);
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await api.calendarEvents();
      if (!mountedRef.current || requestTokenRef.current !== token) return;
      setConnected(result.connected);
      setAccountEmail(result.accountEmail);
      setEvents(result.connected ? result.events : []);
    } catch (caught) {
      if (!mountedRef.current || requestTokenRef.current !== token) return;
      setError(errorMessage(caught));
    } finally {
      if (mountedRef.current && requestTokenRef.current === token) {
        loadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestTokenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const recheck = () => void refresh();
    window.addEventListener("focus", recheck);
    window.addEventListener("muse-settings-closed", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      window.removeEventListener("muse-settings-closed", recheck);
    };
  }, [enabled, refresh]);

  return {
    loading: loading || (enabled && !loadedRef.current && !error),
    refreshing,
    connected,
    accountEmail,
    events,
    error,
    refresh,
  };
}
