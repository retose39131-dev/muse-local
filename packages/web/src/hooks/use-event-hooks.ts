import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_EVENT_HOOK_CRON,
  MAIN_THREAD_ID,
  type EventHookDto,
  type EventHookEventDto,
} from "@muse/shared";
import type { EventHookDraft } from "../components/event-hooks/event-hook-form-card";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export interface EventHookNotice {
  kind: "ok" | "error" | "info";
  text: string;
}

const INITIAL_DRAFT: EventHookDraft = {
  name: "",
  url: "",
  cronExpression: DEFAULT_EVENT_HOOK_CRON,
  extractMode: "json_items",
  itemsPath: "",
  idField: "",
  titleField: "",
  urlTemplate: "",
  regexMatch: "",
  actionMode: "run",
  instruction: "",
  threadId: MAIN_THREAD_ID,
};

export function useEventHooks() {
  const { t } = useI18n();
  const [hooks, setHooks] = useState<EventHookDto[]>([]);
  const [eventsByHook, setEventsByHook] = useState<
    Record<string, EventHookEventDto[]>
  >({});
  const [loadedHistoryIds, setLoadedHistoryIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<EventHookNotice | null>(null);
  const [draft, setDraft] = useState<EventHookDraft>(INITIAL_DRAFT);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateDraft = useCallback((patch: Partial<EventHookDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await api.eventHooks();
      if (!mountedRef.current) return;
      setHooks(Array.isArray(response?.hooks) ? response.hooks : []);
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({
        kind: "error",
        text: translateError(errorMessage(error)),
      });
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(
    [
      "event_hook.created",
      "event_hook.updated",
      "event_hook.deleted",
      "event_hook.triggered",
    ],
    (event) => {
      if (!mountedRef.current) return;
      if (event.type === "event_hook.created" && event.hook) {
        const hook = event.hook as EventHookDto;
        setHooks((prev) => [hook, ...prev.filter((item) => item.id !== hook.id)]);
      } else if (event.type === "event_hook.updated" && event.hook) {
        const hook = event.hook as EventHookDto;
        setHooks((prev) =>
          prev.map((item) => (item.id === hook.id ? hook : item)),
        );
      } else if (event.type === "event_hook.deleted" && typeof event.hookId === "string") {
        const hookId = event.hookId;
        setHooks((prev) => prev.filter((item) => item.id !== hookId));
      } else if (event.type === "event_hook.triggered" && event.hook && event.event) {
        const hook = event.hook as EventHookDto;
        const hookEvent = event.event as EventHookEventDto;
        setHooks((prev) =>
          prev.map((item) => (item.id === hook.id ? hook : item)),
        );
        setEventsByHook((prev) => ({
          ...prev,
          [hook.id]: [
            hookEvent,
            ...(prev[hook.id] ?? []).filter((e) => e.id !== hookEvent.id),
          ].slice(0, 20),
        }));
      }
    },
  );

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.name.trim() || !draft.url.trim()) {
      setNotice({
        kind: "error",
        text: t("Event Hook name and URL are required."),
      });
      return;
    }
    setBusy("create");
    setNotice(null);
    try {
      const res = await api.createEventHook({
        name: draft.name.trim(),
        url: draft.url.trim(),
        cronExpression: draft.cronExpression.trim() || DEFAULT_EVENT_HOOK_CRON,
        extractMode: draft.extractMode,
        itemsPath: draft.itemsPath.trim() || null,
        idField: draft.idField.trim() || null,
        titleField: draft.titleField.trim() || null,
        urlTemplate: draft.urlTemplate.trim() || null,
        regexMatch: draft.regexMatch.trim() || null,
        actionMode: draft.actionMode,
        instruction: draft.instruction.trim(),
        threadId: draft.threadId,
      });
      if (!mountedRef.current) return;
      setHooks((prev) => [res.hook, ...prev.filter((h) => h.id !== res.hook.id)]);
      setDraft((prev) => ({
        ...INITIAL_DRAFT,
        cronExpression: prev.cronExpression,
        extractMode: prev.extractMode,
        actionMode: prev.actionMode,
        threadId: prev.threadId,
      }));
      setNotice({
        kind: "ok",
        text: t("Event Hook created. Run a check to seed its baseline."),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({
        kind: "error",
        text: translateError(errorMessage(error)),
      });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleCheckNow = async (hook: EventHookDto) => {
    setBusy(`check-${hook.id}`);
    setNotice(null);
    try {
      const result = await api.checkEventHook(hook.id);
      if (!mountedRef.current) return;
      setHooks((prev) =>
        prev.map((item) => (item.id === result.hook.id ? result.hook : item)),
      );
      if (result.outcome === "waiting_approval") {
        setNotice({
          kind: "info",
          text: t("Approval required under tool.hooks before this Event Hook can fetch."),
        });
      } else if (result.outcome === "baseline_seeded") {
        setNotice({
          kind: "ok",
          text: t("Baseline seeded ({count} items). Future checks will only report new updates.", {
            count: result.baselineCount,
          }),
        });
      } else if (result.outcome === "triggered") {
        setNotice({
          kind: "ok",
          text: t("Detected {count} new update(s).", {
            count: result.newItems.length,
          }),
        });
      } else if (result.outcome === "no_change") {
        setNotice({
          kind: "info",
          text: t("Checked cleanly — no new updates."),
        });
      } else if (result.error) {
        setNotice({ kind: "error", text: translateError(result.error) });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({
        kind: "error",
        text: translateError(errorMessage(error)),
      });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleToggleEnabled = async (hook: EventHookDto) => {
    setBusy(hook.id);
    setNotice(null);
    try {
      const res = hook.enabled
        ? await api.pauseEventHook(hook.id)
        : await api.enableEventHook(hook.id);
      if (!mountedRef.current) return;
      setHooks((prev) =>
        prev.map((item) => (item.id === res.hook.id ? res.hook : item)),
      );
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({
        kind: "error",
        text: translateError(errorMessage(error)),
      });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleDelete = async (hook: EventHookDto) => {
    setBusy(`delete-${hook.id}`);
    setNotice(null);
    try {
      await api.deleteEventHook(hook.id);
      if (!mountedRef.current) return;
      setHooks((prev) => prev.filter((item) => item.id !== hook.id));
    } catch (error) {
      if (!mountedRef.current) return;
      setNotice({
        kind: "error",
        text: translateError(errorMessage(error)),
      });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  const handleLoadEvents = async (hookId: string) => {
    try {
      const res = await api.eventHookEvents(hookId, 20);
      if (!mountedRef.current) return;
      setEventsByHook((prev) => ({ ...prev, [hookId]: res.events }));
      setLoadedHistoryIds((prev) => ({ ...prev, [hookId]: true }));
    } catch {
      // Non-fatal history preview error.
    }
  };

  return {
    hooks,
    eventsByHook,
    loadedHistoryIds,
    loading,
    busy,
    notice,
    draft,
    updateDraft,
    handleCreate,
    handleCheckNow,
    handleToggleEnabled,
    handleDelete,
    handleLoadEvents,
  };
}
