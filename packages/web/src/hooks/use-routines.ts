import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  DEFAULT_OWNER_TIMEZONE,
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  type RoutineDto,
  type RoutineScheduleType,
  type RoutineUpdateRequest,
  type ThreadDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";
import {
  clearRoutineEditDraft,
  consumeRoutineEditDraft,
  onRoutineEditDraft,
  peekRoutineEditDraft,
} from "../lib/routine-edit-draft";
import {
  fromDateTimeLocalInput,
  toDateTimeLocalInput,
} from "../lib/schedule";

export function useRoutines() {
  const { t } = useI18n();
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [threads, setThreads] = useState<ThreadDto[]>([]);
  const [ownerTimezone, setOwnerTimezone] = useState(DEFAULT_OWNER_TIMEZONE);
  const ownerTimezoneRef = useRef(DEFAULT_OWNER_TIMEZONE);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [name, setName] = useState("");
  const [scheduleType, setScheduleType] = useState<RoutineScheduleType>("cron");
  const [cronExpression, setCronExpression] = useState("0 8 * * *");
  const [runAt, setRunAt] = useState("");
  const [timezone, setTimezone] = useState("");
  const [instruction, setInstruction] = useState("");
  const [threadId, setThreadId] = useState("main");
  const [failureThreshold, setFailureThreshold] = useState(
    String(DEFAULT_ROUTINE_FAILURE_THRESHOLD),
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editScheduleType, setEditScheduleType] =
    useState<RoutineScheduleType>("cron");
  const [editCron, setEditCron] = useState("");
  const [editRunAt, setEditRunAt] = useState("");
  const [editTimezone, setEditTimezone] = useState("");
  const [editInstruction, setEditInstruction] = useState("");
  const [editThreadId, setEditThreadId] = useState("main");
  const [editThreshold, setEditThreshold] = useState(
    String(DEFAULT_ROUTINE_FAILURE_THRESHOLD),
  );

  const beginEdit = useCallback((routine: RoutineDto) => {
    setEditingId(routine.id);
    setEditName(routine.name);
    setEditScheduleType(routine.scheduleType === "once" ? "once" : "cron");
    setEditCron(routine.cronExpression ?? "");
    setEditRunAt(
      toDateTimeLocalInput(
        routine.runAt,
        routine.timezone ?? ownerTimezoneRef.current,
      ),
    );
    setEditTimezone(routine.timezone ?? "");
    setEditInstruction(routine.instruction);
    setEditThreadId(routine.threadId);
    setEditThreshold(String(routine.failureThreshold));
    setNotice(null);
  }, []);

  const load = useCallback(async () => {
    try {
      const [routineResult, threadResult, ownerResult] = await Promise.all([
        api.routines(),
        api.threads({ archived: "all" }),
        api.ownerSettings().catch(() => null),
      ]);
      setRoutines(routineResult.routines);
      setThreads(threadResult.threads);
      if (ownerResult?.timezone) {
        setOwnerTimezone(ownerResult.timezone);
        ownerTimezoneRef.current = ownerResult.timezone;
      }
      const queuedEditId = consumeRoutineEditDraft();
      if (queuedEditId) {
        const target = routineResult.routines.find(
          (routine) => routine.id === queuedEditId,
        );
        if (target) beginEdit(target);
      }
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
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

  const resetCreate = useCallback(() => {
    setName("");
    setScheduleType("cron");
    setCronExpression("0 8 * * *");
    setRunAt("");
    setTimezone("");
    setInstruction("");
    setThreadId("main");
    setFailureThreshold(String(DEFAULT_ROUTINE_FAILURE_THRESHOLD));
  }, []);

  const parseThreshold = (raw: string): number => {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 50) return NaN;
    return value;
  };

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy) return;
      const trimmedName = name.trim();
      const trimmedCron = cronExpression.trim();
      const trimmedInstruction = instruction.trim();
      const trimmedTimezone = timezone.trim();
      if (!trimmedName || !trimmedInstruction) {
        setNotice({
          kind: "error",
          text: t("Name and instruction are required."),
        });
        return;
      }
      if (scheduleType === "cron" && !trimmedCron) {
        setNotice({
          kind: "error",
          text: t("Cron expression is required."),
        });
        return;
      }
      const runAtIso = fromDateTimeLocalInput(
        runAt,
        trimmedTimezone || ownerTimezoneRef.current,
      );
      if (scheduleType === "once" && !runAtIso) {
        setNotice({
          kind: "error",
          text: t("A valid one-shot reminder time is required."),
        });
        return;
      }
      const threshold = parseThreshold(failureThreshold);
      if (Number.isNaN(threshold)) {
        setNotice({
          kind: "error",
          text: t("Failure threshold must be an integer between 1 and 50."),
        });
        return;
      }
      setBusy("create");
      setNotice(null);
      try {
        const result = await api.createRoutine({
          name: trimmedName,
          scheduleType,
          ...(scheduleType === "once"
            ? { runAt: runAtIso! }
            : { cronExpression: trimmedCron }),
          ...(trimmedTimezone ? { timezone: trimmedTimezone } : {}),
          instruction: trimmedInstruction,
          threadId,
          failureThreshold: threshold,
        });
        setRoutines((current) => [result.routine, ...current]);
        resetCreate();
        setNotice({
          kind: "ok",
          text: t(
            scheduleType === "once"
              ? "Reminder scheduled."
              : "Routine scheduled.",
          ),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [
      busy,
      cronExpression,
      failureThreshold,
      instruction,
      name,
      resetCreate,
      runAt,
      scheduleType,
      t,
      threadId,
      timezone,
    ],
  );

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditName("");
    setEditScheduleType("cron");
    setEditCron("");
    setEditRunAt("");
    setEditTimezone("");
    setEditInstruction("");
    setEditThreadId("main");
    setEditThreshold(String(DEFAULT_ROUTINE_FAILURE_THRESHOLD));
  }, []);

  const handleSaveEdit = useCallback(
    async (routineId: string) => {
      if (busy) return;
      const trimmedName = editName.trim();
      const trimmedCron = editCron.trim();
      const trimmedInstruction = editInstruction.trim();
      if (!trimmedName || !trimmedInstruction) {
        setNotice({
          kind: "error",
          text: t("Name and instruction are required."),
        });
        return;
      }
      if (editScheduleType === "cron" && !trimmedCron) {
        setNotice({
          kind: "error",
          text: t("Cron expression is required."),
        });
        return;
      }
      const runAtIso = fromDateTimeLocalInput(
        editRunAt,
        editTimezone.trim() || ownerTimezoneRef.current,
      );
      if (editScheduleType === "once" && !runAtIso) {
        setNotice({
          kind: "error",
          text: t("A valid one-shot reminder time is required."),
        });
        return;
      }
      const threshold = parseThreshold(editThreshold);
      if (Number.isNaN(threshold)) {
        setNotice({
          kind: "error",
          text: t("Failure threshold must be an integer between 1 and 50."),
        });
        return;
      }
      setBusy(`edit-${routineId}`);
      setNotice(null);
      try {
        const patch: RoutineUpdateRequest = {
          name: trimmedName,
          scheduleType: editScheduleType,
          ...(editScheduleType === "once"
            ? { runAt: runAtIso! }
            : { cronExpression: trimmedCron }),
          timezone: editTimezone.trim() ? editTimezone.trim() : null,
          instruction: trimmedInstruction,
          threadId: editThreadId,
          failureThreshold: threshold,
        };
        const result = await api.updateRoutine(routineId, patch);
        setRoutines((current) =>
          current.map((item) =>
            item.id === routineId ? result.routine : item,
          ),
        );
        cancelEdit();
        setNotice({ kind: "ok", text: t("Routine updated.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [
      busy,
      cancelEdit,
      editCron,
      editInstruction,
      editName,
      editRunAt,
      editScheduleType,
      editThreshold,
      editThreadId,
      editTimezone,
      t,
    ],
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
        setNotice({ kind: "error", text: errorMessage(error) });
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
        setNotice({ kind: "error", text: errorMessage(error) });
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
        if (editingId === routine.id) cancelEdit();
        setNotice({ kind: "ok", text: t("Routine deleted.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusy(null);
      }
    },
    [busy, cancelEdit, editingId, t],
  );

  const handleRefresh = useCallback(async () => {
    if (busy) return;
    setBusy("refresh");
    setNotice(null);
    try {
      await load();
      setNotice({ kind: "ok", text: t("Routines refreshed.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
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
    name,
    setName,
    scheduleType,
    setScheduleType,
    cronExpression,
    setCronExpression,
    runAt,
    setRunAt,
    timezone,
    setTimezone,
    instruction,
    setInstruction,
    threadId,
    setThreadId,
    failureThreshold,
    setFailureThreshold,
    editingId,
    editName,
    setEditName,
    editScheduleType,
    setEditScheduleType,
    editCron,
    setEditCron,
    editRunAt,
    setEditRunAt,
    editTimezone,
    setEditTimezone,
    editInstruction,
    setEditInstruction,
    editThreadId,
    setEditThreadId,
    editThreshold,
    setEditThreshold,
    beginEdit,
    cancelEdit,
    handleCreate,
    handleSaveEdit,
    handleToggleEnabled,
    handleRunNow,
    handleDelete,
    handleRefresh,
  };
}
