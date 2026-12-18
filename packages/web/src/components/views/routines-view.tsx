import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_ROUTINE_FAILURE_THRESHOLD,
  ROUTINE_PAUSE_REASONS,
  type RoutineDto,
  type RoutinePauseReason,
  type ThreadDto,
} from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import {  translateError, useI18n, localeCode  } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return translateError("Never");
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeCode());
}

function pauseReasonLabel(reason: RoutinePauseReason | null): string {
  switch (reason) {
    case "consecutive_failures":
      return translateError("paused after consecutive failures");
    case "budget_limit":
      return translateError("paused at budget limit");
    case "owner":
      return translateError("paused by Owner");
    default:
      return translateError("active");
  }
}

function threadLabel(thread: ThreadDto): string {
  if (thread.kind === "main") return translateError("Main Chat");
  return thread.title?.trim() || translateError("Side Chat");
}

function isPauseReason(value: string): value is RoutinePauseReason {
  return (ROUTINE_PAUSE_REASONS as readonly string[]).includes(value);
}

export function RoutinesView() {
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

  const resetCreate = () => {
    setName("");
    setCronExpression("0 8 * * *");
    setInstruction("");
    setThreadId("main");
    setFailureThreshold(String(DEFAULT_ROUTINE_FAILURE_THRESHOLD));
  };

  const parseThreshold = (raw: string): number => {
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 50) return NaN;
    return value;
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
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
  };

  const beginEdit = (routine: RoutineDto) => {
    setEditingId(routine.id);
    setEditName(routine.name);
    setEditCron(routine.cronExpression);
    setEditInstruction(routine.instruction);
    setEditThreadId(routine.threadId);
    setEditThreshold(String(routine.failureThreshold));
    setNotice(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditCron("");
    setEditInstruction("");
  };

  const handleSaveEdit = async (routineId: string) => {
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
  };

  const handleToggleEnabled = async (routine: RoutineDto) => {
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
  };

  const handleRunNow = async (routine: RoutineDto) => {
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
  };

  const handleDelete = async (routine: RoutineDto) => {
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
  };

  const handleRefresh = async () => {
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
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-16 text-sm text-zinc-500 sm:px-8 dark:text-zinc-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800 dark:border-zinc-700 dark:border-t-zinc-200" />
        {t("Loading Routines…")}
      </div>
    );
  }

  return (
    <div data-testid="routines-view" className="relative min-h-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-260px] h-[460px] w-[700px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/35 via-fuchsia-100/20 to-transparent blur-3xl dark:from-violet-700/12 dark:via-fuchsia-800/8" />
      </div>

      <div className="animate-fade-up relative mx-auto w-full max-w-4xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-200/80 bg-white text-zinc-700 shadow-sm dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200">
              <Clock className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <h1 className="mt-4 text-[30px] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[36px] dark:text-white">
              {t("Routines")}
            </h1>
            <p className="mt-2 max-w-2xl text-[14.5px] leading-7 text-zinc-500 dark:text-zinc-400">
              {t("Scheduled background Rules that wake the agent, create traceable Runs and report results back into a Thread. Repeated failures or budget ceilings pause a Routine automatically.")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="routines-refresh"
            onClick={() => void handleRefresh()}
            disabled={busy === "refresh"}
          >
            <RefreshCw
              className={cn("h-4 w-4", busy === "refresh" && "animate-spin")}
            />
            {t("Refresh")}
          </Button>
        </div>

        {notice ? (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            data-testid="routine-notice"
            className={cn(
              "mt-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-5",
              notice.kind === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300",
            )}
          >
            {notice.kind === "ok" ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{t(notice.text)}</span>
          </div>
        ) : null}

        <section className="mt-8">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            {t("New Routine")}
          </h2>
          <form
            data-testid="routine-form"
            onSubmit={(event) => void handleCreate(event)}
            className="mt-3 rounded-2xl border border-zinc-200/80 bg-white/75 p-4 shadow-[0_1px_0_rgba(255,255,255,0.8)_inset] backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Name")}
                <Input
                  data-testid="routine-name-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("Morning briefing")}
                  maxLength={120}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Cron (UTC)")}
                <Input
                  data-testid="routine-cron-input"
                  value={cronExpression}
                  onChange={(event) => setCronExpression(event.target.value)}
                  placeholder="0 8 * * *"
                  maxLength={120}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Target Thread")}
                <select
                  data-testid="routine-thread-select"
                  value={threadId}
                  onChange={(event) => setThreadId(event.target.value)}
                  className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-[13px] text-zinc-800 outline-none focus:border-violet-300 focus:ring-2 focus:ring-violet-500/15 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {threadOptions.length === 0 ? (
                    <option value="main">{t("Main Chat")}</option>
                  ) : (
                    threadOptions.map((thread) => (
                      <option key={thread.id} value={thread.id}>
                        {threadLabel(thread)}
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
                {t("Pause after failures")}
                <Input
                  data-testid="routine-failure-threshold-input"
                  type="number"
                  min={1}
                  max={50}
                  value={failureThreshold}
                  onChange={(event) => setFailureThreshold(event.target.value)}
                />
              </label>
            </div>
            <label className="mt-3 flex flex-col gap-1.5 text-[12px] font-medium text-zinc-600 dark:text-zinc-300">
              {t("Instruction")}
              <textarea
                data-testid="routine-instruction-input"
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                rows={3}
                placeholder={t("Summarize important email and today's calendar, then post the brief here.")}
                className="w-full resize-y rounded-xl border border-zinc-200 bg-white px-3 py-2 text-[13.5px] leading-6 text-zinc-800 outline-none focus:border-violet-300 focus:ring-2 focus:ring-violet-500/15 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
            <div className="mt-3 flex justify-end">
              <Button
                type="submit"
                size="sm"
                data-testid="routine-submit"
                disabled={busy === "create"}
              >
                <Plus className="h-4 w-4" />
                {t(busy === "create" ? "Scheduling…" : "Create Routine")}
              </Button>
            </div>
          </form>
        </section>

        <section className="mt-8" aria-label={t("Scheduled Routines")}>
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
              {t("Scheduled")} ({routines.length})
            </h2>
          </div>
          {routines.length === 0 ? (
            <p
              data-testid="routines-empty"
              className="mt-3 rounded-2xl border border-dashed border-zinc-300/80 bg-zinc-50/60 px-4 py-5 text-[13px] text-zinc-500 dark:border-white/10 dark:bg-white/[0.02] dark:text-zinc-400"
            >
              {t("No Routines yet. Create one above or ask Muse in chat to watch something on a schedule.")}
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {routines.map((routine) => {
                const editing = editingId === routine.id;
                const routineBusy =
                  busy === routine.id ||
                  busy === `run-${routine.id}` ||
                  busy === `delete-${routine.id}` ||
                  busy === `edit-${routine.id}`;
                const pausedReason = isPauseReason(routine.pausedReason ?? "")
                  ? (routine.pausedReason as RoutinePauseReason)
                  : null;
                return (
                  <article
                    key={routine.id}
                    data-testid="routine-card"
                    data-routine-id={routine.id}
                    data-enabled={routine.enabled ? "true" : "false"}
                    data-paused-reason={pausedReason ?? ""}
                    className="rounded-2xl border border-zinc-200/80 bg-white/80 p-4 shadow-[0_1px_0_rgba(255,255,255,0.8)_inset] backdrop-blur dark:border-white/[0.08] dark:bg-white/[0.03]"
                  >
                    {editing ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Input
                            data-testid="routine-edit-name-input"
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                          />
                          <Input
                            data-testid="routine-edit-cron-input"
                            value={editCron}
                            onChange={(event) => setEditCron(event.target.value)}
                          />
                          <select
                            data-testid="routine-edit-thread-select"
                            value={editThreadId}
                            onChange={(event) =>
                              setEditThreadId(event.target.value)
                            }
                            className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-[13px] text-zinc-800 outline-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                          >
                            {threadOptions.map((thread) => (
                              <option key={thread.id} value={thread.id}>
                                {threadLabel(thread)}
                              </option>
                            ))}
                          </select>
                          <Input
                            data-testid="routine-edit-threshold-input"
                            type="number"
                            min={1}
                            max={50}
                            value={editThreshold}
                            onChange={(event) =>
                              setEditThreshold(event.target.value)
                            }
                          />
                        </div>
                        <textarea
                          data-testid="routine-edit-instruction-input"
                          value={editInstruction}
                          onChange={(event) =>
                            setEditInstruction(event.target.value)
                          }
                          rows={3}
                          className="w-full resize-y rounded-xl border border-zinc-200 bg-white px-3 py-2 text-[13.5px] leading-6 text-zinc-800 outline-none dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            data-testid="routine-edit-cancel"
                            onClick={cancelEdit}
                            disabled={routineBusy}
                          >
                            <X className="h-4 w-4" />
                            {t("Cancel")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            data-testid="routine-edit-save"
                            onClick={() => void handleSaveEdit(routine.id)}
                            disabled={routineBusy}
                          >
                            <Check className="h-4 w-4" />
                            {t("Save")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3
                                data-testid="routine-name"
                                className="truncate text-[15px] font-semibold text-zinc-900 dark:text-zinc-100"
                              >
                                {routine.name}
                              </h3>
                              <span
                                data-testid="routine-status"
                                className={cn(
                                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium",
                                  routine.enabled
                                    ? "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
                                    : "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
                                )}
                              >
                                {routine.enabled
                                  ? t("Active")
                                  : pauseReasonLabel(pausedReason)}
                              </span>
                            </div>
                            <p
                              data-testid="routine-instruction"
                              className="mt-1.5 whitespace-pre-wrap text-[13px] leading-6 text-zinc-600 dark:text-zinc-300"
                            >
                              {routine.instruction}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-run-now"
                              onClick={() => void handleRunNow(routine)}
                              disabled={routineBusy}
                            >
                              <Play className="h-3.5 w-3.5" />
                              {t("Run now")}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={
                                routine.enabled
                                  ? "routine-pause"
                                  : "routine-enable"
                              }
                              onClick={() => void handleToggleEnabled(routine)}
                              disabled={routineBusy}
                            >
                              {routine.enabled ? (
                                <Pause className="h-3.5 w-3.5" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                              {t(routine.enabled ? "Pause" : "Enable")}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-edit"
                              onClick={() => beginEdit(routine)}
                              disabled={routineBusy}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid="routine-delete"
                              onClick={() => void handleDelete(routine)}
                              disabled={routineBusy}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <dl className="mt-3 grid gap-2 text-[11.5px] text-zinc-500 sm:grid-cols-2 lg:grid-cols-4 dark:text-zinc-400">
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">
                              {t("Cron (UTC)")}
                            </dt>
                            <dd
                              data-testid="routine-cron"
                              className="mt-0.5 font-mono text-[12px] text-zinc-700 dark:text-zinc-200"
                            >
                              {routine.cronExpression}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">
                              {t("Next run")}
                            </dt>
                            <dd
                              data-testid="routine-next-run"
                              className="mt-0.5 text-zinc-700 dark:text-zinc-200"
                            >
                              {formatTimestamp(routine.nextRunAt)}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">
                              {t("Target Thread")}
                            </dt>
                            <dd className="mt-0.5 text-zinc-700 dark:text-zinc-200">
                              {threadLabel(
                                threadOptions.find(
                                  (thread) => thread.id === routine.threadId,
                                ) ?? {
                                  id: routine.threadId,
                                  kind: "side",
                                  title: routine.threadId,
                                  pinned: false,
                                  archived: false,
                                  createdAt: routine.createdAt,
                                  updatedAt: routine.updatedAt,
                                },
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="uppercase tracking-[0.1em] text-zinc-400 dark:text-zinc-500">
                              {t("Failures")}
                            </dt>
                            <dd
                              data-testid="routine-failures"
                              className="mt-0.5 text-zinc-700 dark:text-zinc-200"
                            >
                              {routine.consecutiveFailures} / {routine.failureThreshold}
                            </dd>
                          </div>
                        </dl>
                        {routine.lastError ? (
                          <p
                            data-testid="routine-last-error"
                            className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11.5px] text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
                          >
                            {translateError(routine.lastError)}
                          </p>
                        ) : null}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
