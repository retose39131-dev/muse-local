import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  GOAL_DEFAULT_CHECK_IN_CRON,
  type GoalCategory,
  type GoalDto,
  type GoalKind,
  type GoalStatus,
  type RoutineDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";
import { useRealtimeEvents } from "./use-realtime-events";

export interface GoalFormState {
  id: string | null;
  title: string;
  description: string;
  kind: GoalKind;
  category: GoalCategory;
  checkInCron: string;
  routineId: string;
  createRoutine: boolean;
}

export function emptyGoalForm(
  kind: GoalKind = "goal",
  category: GoalCategory = "other",
): GoalFormState {
  return {
    id: null,
    title: "",
    description: "",
    kind,
    category,
    checkInCron: "",
    routineId: "",
    createRoutine: false,
  };
}

export function useGoals() {
  const { t } = useI18n();
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const [form, setForm] = useState<GoalFormState | null>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (): Promise<boolean> => {
    const requestId = ++loadSeqRef.current;
    try {
      const [goalResult, routineResult] = await Promise.all([
        api.goals(),
        api.routines(),
      ]);
      if (!mountedRef.current || requestId !== loadSeqRef.current) return false;
      setGoals(goalResult.goals);
      setRoutines(routineResult.routines);
      return true;
    } catch (error) {
      if (!mountedRef.current || requestId !== loadSeqRef.current) return false;
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      return false;
    } finally {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [load]);

  useRealtimeEvents(
    ["goal.created", "goal.updated", "goal.deleted", "routine.created", "routine.updated", "routine.deleted"],
    () => {
      if (!mountedRef.current) return;
      void load();
    },
  );

  const tracking = useMemo(
    () =>
      goals.filter(
        (goal) => goal.kind === "tracking" && goal.status !== "archived",
      ),
    [goals],
  );
  const longGoals = useMemo(
    () => goals.filter((goal) => goal.kind === "goal" && goal.status !== "archived"),
    [goals],
  );

  const submitGoal = useCallback(
    async (formState: GoalFormState): Promise<GoalDto | null> => {
      if (busyRef.current) return null;
      const title = formState.title.trim();
      if (!title) {
        setNotice({ kind: "error", text: t("Goal title is required") });
        return null;
      }
      busyRef.current = true;
      setBusyId("form");
      setNotice(null);
      try {
        const checkInCron =
          formState.checkInCron.trim() ||
          (formState.createRoutine && !formState.routineId
            ? GOAL_DEFAULT_CHECK_IN_CRON
            : null);
        const body = {
          title,
          description: formState.description.trim() || null,
          kind: formState.kind,
          category: formState.category,
          checkInCron,
          routineId: formState.routineId || null,
        };
        const result = formState.id
          ? await api.updateGoal(formState.id, body)
          : await api.createGoal(body);
        if (!mountedRef.current) return null;
        setNotice({
          kind: "ok",
          text: t(formState.id ? "Goal updated." : "Goal created."),
        });
        await load();
        if (!mountedRef.current) return null;
        return result.goal;
      } catch (error) {
        if (!mountedRef.current) return null;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
        return null;
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [load, t],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!form) return;
      const saved = await submitGoal(form);
      if (saved && mountedRef.current) setForm(null);
    },
    [form, submitGoal],
  );

  const toggleStatus = useCallback(
    async (goal: GoalDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(goal.id);
      setNotice(null);
      try {
        const nextStatus: GoalStatus =
          goal.status === "completed" ? "active" : "completed";
        await api.updateGoal(goal.id, { status: nextStatus });
        if (!mountedRef.current) return;
        await load();
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [load],
  );

  const togglePause = useCallback(
    async (goal: GoalDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(goal.id);
      setNotice(null);
      try {
        const nextStatus: GoalStatus =
          goal.status === "paused" ? "active" : "paused";
        await api.updateGoal(goal.id, { status: nextStatus });
        if (!mountedRef.current) return;
        await load();
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [load],
  );

  const handleDelete = useCallback(
    async (goal: GoalDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(goal.id);
      setNotice(null);
      try {
        await api.deleteGoal(goal.id);
        if (!mountedRef.current) return;
        setNotice({ kind: "ok", text: t("Goal deleted.") });
        await load();
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [load, t],
  );

  const linkRoutine = useCallback(
    async (goal: GoalDto) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyId(goal.id);
      setNotice(null);
      try {
        const result = await api.updateGoal(goal.id, {
          checkInCron: goal.checkInCron || GOAL_DEFAULT_CHECK_IN_CRON,
          ...(goal.status === "paused" ? { status: "active" as const } : {}),
        });
        if (!mountedRef.current) return;
        const loaded = await load();
        if (!mountedRef.current || !loaded) return;
        setNotice({
          kind: result.goal.routineId ? "ok" : "error",
          text: result.goal.routineId
            ? t("Tracking Routine created and linked.")
            : t("Unable to create tracking Routine"),
        });
      } catch (error) {
        if (!mountedRef.current) return;
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyId(null);
      }
    },
    [load, t],
  );

  return {
    goals,
    routines,
    loading,
    busyId,
    notice,
    form,
    setForm,
    clearNotice,
    tracking,
    longGoals,
    submitGoal,
    handleSubmit,
    toggleStatus,
    togglePause,
    handleDelete,
    linkRoutine,
  };
}
