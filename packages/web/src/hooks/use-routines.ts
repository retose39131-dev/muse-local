import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { DEFAULT_OWNER_TIMEZONE, type RoutineDto, type ThreadDto } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import {
  clearRoutineEditDraft,
  consumeRoutineEditDraft,
  onRoutineEditDraft,
  peekRoutineEditDraft,
} from "../lib/routine-edit-draft";
import { buildRoutineCreateRequest, buildRoutineUpdateRequest } from "../lib/routine-draft";
import { useRoutineDrafts } from "./use-routine-drafts";

export function useRoutines() {
  const { t } = useI18n();
  const drafts = useRoutineDrafts();
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [threads, setThreads] = useState<ThreadDto[]>([]);
  const [ownerTimezone, setOwnerTimezone] = useState(DEFAULT_OWNER_TIMEZONE);
  const ownerTimezoneRef = useRef(DEFAULT_OWNER_TIMEZONE);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const beginEdit = useCallback(
    (routine: RoutineDto) => {
      drafts.beginEdit(routine, ownerTimezoneRef.current);
      setNotice(null);
    },
    [drafts.beginEdit],
  );

  const load = useCallback(async (): Promise<boolean> => {
    const seq = ++loadSeqRef.current;
    try {
      const [routineResult, threadResult, ownerResult] = await Promise.all([
        api.routines(),
        api.threads({ archived: "all" }),
        api.ownerSettings().catch(() => null),
      ]);
      if (!mountedRef.current || seq !== loadSeqRef.current) return false;
      setRoutines(routineResult.routines);
      setThreads(threadResult.threads);
      if (ownerResult?.timezone) {
        setOwnerTimezone(ownerResult.timezone);
        ownerTimezoneRef.current = ownerResult.timezone;
      }
      const queuedEditId = consumeRoutineEditDraft();
      if (queuedEditId) {
        const target = routineResult.routines.find((routine) => routine.id === queuedEditId);
        if (target) beginEdit(target);
      }
      return true;
    } catch (error) {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      }
      return false;
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) setLoading(false);
    }
  }, [beginEdit]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      onRoutineEditDraft(() => {
        const id = peekRoutineEditDraft();
        if (!id) return;
        const target = routines.find((routine) => routine.id === id);
        if (!target) return;
        clearRoutineEditDraft();
        beginEdit(target);
      }),
    [beginEdit, routines],
  );

  const threadOptions = useMemo(() => {
    const main = threads.find((thread) => thread.id === "main");
    const rest = threads.filter((thread) => thread.id !== "main");
    return main ? [main, ...rest] : rest;
  }, [threads]);

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
      const result = buildRoutineCreateRequest(
        drafts.create,
        ownerTimezoneRef.current,
        t,
      );
      if (!result.ok) {
        setNotice({ kind: "error", text: result.errorText });
        return;
      }
      setBusy("create");
      setNotice(null);
      try {
        const created = await api.createRoutine(result.request);
        setRoutines((current) => [created.routine, ...current]);
        drafts.resetCreate();
        setNotice({
          kind: "ok",
          text: t(
            drafts.create.scheduleType === "once"
              ? "Reminder scheduled."
              : "Routine scheduled.",
          ),
        });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setBusy(null);
      }
    },
    [busy, drafts.create, drafts.resetCreate, t],
  );

  const handleSaveEdit = useCallback(
    async (routineId: string) => {
      if (busy) return;
      const result = buildRoutineUpdateRequest(
        drafts.edit,
        ownerTimezoneRef.current,
        t,
      );
      if (!result.ok) {
        setNotice({ kind: "error", text: result.errorText });
        return;
      }
      setBusy(`edit-${routineId}`);
      setNotice(null);
      try {
        const updated = await api.updateRoutine(routineId, result.request);
        setRoutines((current) =>
          current.map((item) =>
            item.id === routineId ? updated.routine : item,
          ),
        );
        drafts.cancelEdit();
        setNotice({ kind: "ok", text: t("Routine updated.") });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setBusy(null);
      }
    },
    [busy, drafts.cancelEdit, drafts.edit, t],
  );

  const handleToggleEnabled = useCallback(
    async (routine: RoutineDto) => {
      if (busy) return;
      setBusy(routine.id);
      setNotice(null);
      try {
        const result = routine.enabled
          ? await api.pauseRoutine(routine.id)
          : await api.enableRoutine(routine.id);
        setRoutines((current) =>
          current.map((item) =>
            item.id === routine.id ? result.routine : item,
          ),
        );
        setNotice({
          kind: "ok",
          text: t(
            result.routine.enabled
              ? "Routine enabled and rescheduled."
              : "Routine paused.",
          ),
        });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t],
  );

  const handleRunNow = useCallback(
    async (routine: RoutineDto) => {
      if (busy) return;
      setBusy(`run-${routine.id}`);
      setNotice(null);
      try {
        const result = await api.runRoutineNow(routine.id);
        setRoutines((current) =>
          current.map((item) =>
            item.id === routine.id ? result.routine : item,
          ),
        );
        setNotice({
          kind: "ok",
          text: t("Test Run started in the target Thread."),
        });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setBusy(null);
      }
    },
    [busy, t],
  );

  const handleDelete = useCallback(
    async (routine: RoutineDto) => {
      if (busy) return;
      setBusy(`delete-${routine.id}`);
      setNotice(null);
      try {
        await api.deleteRoutine(routine.id);
        setRoutines((current) =>
          current.filter((item) => item.id !== routine.id),
        );
        if (drafts.edit.editingId === routine.id) drafts.cancelEdit();
        setNotice({ kind: "ok", text: t("Routine deleted.") });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setBusy(null);
      }
    },
    [busy, drafts.cancelEdit, drafts.edit.editingId, t],
  );

  const handleRefresh = useCallback(async () => {
    if (busy) return;
    setBusy("refresh");
    setNotice(null);
    try {
      const loaded = await load();
      if (loaded && mountedRef.current) {
        setNotice({ kind: "ok", text: t("Routines refreshed.") });
      }
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  }, [busy, load, t]);

  return {
    routines,
    threads,
    threadOptions,
    ownerTimezone,
    loading,
    busy,
    notice,
    ...drafts.createBindings,
    ...drafts.editBindings,
    beginEdit,
    cancelEdit: drafts.cancelEdit,
    handleCreate,
    handleSaveEdit,
    handleToggleEnabled,
    handleRunNow,
    handleDelete,
    handleRefresh,
  };
}
