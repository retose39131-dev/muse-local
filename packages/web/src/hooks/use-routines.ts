import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  type RoutineDto,
  type ThreadDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

export function useRoutines() {
  const { t } = useI18n();
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [threads, setThreads] = useState<ThreadDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [name, setName] = useState("");
  const [cronExpression, setCronExpression] = useState("0 8 * * *");
  const [instruction, setInstruction] = useState("");
  const [threadId, setThreadId] = useState("main");
  const [failureThreshold, setFailureThreshold] = useState(
    String(DEFAULT_ROUTINE_FAILURE_THRESHOLD),
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCron, setEditCron] = useState("");
  const [editInstruction, setEditInstruction] = useState("");
  const [editThreadId, setEditThreadId] = useState("main");
  const [editThreshold, setEditThreshold] = useState(
    String(DEFAULT_ROUTINE_FAILURE_THRESHOLD),
  );

  const load = useCallback(async () => {
    try {
      const [routineResult, threadResult] = await Promise.all([
        api.routines(),
        api.threads({ archived: "all" }),
      ]);
      setRoutines(routineResult.routines);
      setThreads(threadResult.threads);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const threadOptions = useMemo(() => {
    const main = threads.find((thread) => thread.id === "main");
    const rest = threads.filter((thread) => thread.id !== "main");
    return main ? [main, ...rest] : rest;
  }, [threads]);

  const resetCreate = useCallback(() => {
    setName("");
    setCronExpression("0 8 * * *");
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
      if (!trimmedName || !trimmedCron || !trimmedInstruction) {
        setNotice({
          kind: "error",
          text: t("Name, Cron expression and instruction are required."),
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
          cronExpression: trimmedCron,
          instruction: trimmedInstruction,
          threadId,
          failureThreshold: threshold,
        });
        setRoutines((current) => [result.routine, ...current]);
        resetCreate();
        setNotice({ kind: "ok", text: t("Routine scheduled.") });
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
      t,
      threadId,
    ],
  );

  const beginEdit = useCallback((routine: RoutineDto) => {
    setEditingId(routine.id);
    setEditName(routine.name);
    setEditCron(routine.cronExpression);
    setEditInstruction(routine.instruction);
    setEditThreadId(routine.threadId);
    setEditThreshold(String(routine.failureThreshold));
    setNotice(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditName("");
    setEditCron("");
    setEditInstruction("");
  }, []);

  const handleSaveEdit = useCallback(
    async (routineId: string) => {
      if (busy) return;
      const trimmedName = editName.trim();
      const trimmedCron = editCron.trim();
      const trimmedInstruction = editInstruction.trim();
      if (!trimmedName || !trimmedCron || !trimmedInstruction) {
        setNotice({
          kind: "error",
          text: t("Name, Cron expression and instruction are required."),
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
        const result = await api.updateRoutine(routineId, {
          name: trimmedName,
          cronExpression: trimmedCron,
          instruction: trimmedInstruction,
          threadId: editThreadId,
          failureThreshold: threshold,
        });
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
    [busy, cancelEdit, editCron, editInstruction, editName, editThreshold, editThreadId, t],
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
    loading,
    busy,
    notice,
    name,
    setName,
    cronExpression,
    setCronExpression,
    instruction,
    setInstruction,
    threadId,
    setThreadId,
    failureThreshold,
    setFailureThreshold,
    editingId,
    editName,
    setEditName,
    editCron,
    setEditCron,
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
