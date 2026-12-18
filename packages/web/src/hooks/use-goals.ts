import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  GoalCategory,
  GoalDto,
  GoalKind,
  GoalStatus,
  RoutineDto,
} from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { useI18n } from "../lib/i18n";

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
  const [form, setForm] = useState<GoalFormState | null>(null);

  const load = useCallback(async () => {
    try {
      const [goalResult, routineResult] = await Promise.all([
        api.goals(),
        api.routines(),
      ]);
      setGoals(goalResult.goals);
      setRoutines(routineResult.routines);
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!form || busyId) return;
      const title = form.title.trim();
      if (!title) {
        setNotice({ kind: "error", text: t("Goal title is required") });
        return;
      }
      setBusyId("form");
      setNotice(null);
      try {
        let routineId = form.routineId || null;
        if (form.createRoutine && !routineId) {
          const routine = await api.createRoutine({
            name: t("Track: {title}", { title }),
            cronExpression: form.checkInCron.trim() || "0 9 * * 1",
            instruction: `追踪目标「${title}」的进展，并汇总最新情况。${form.description.trim()}`,
            threadId: "main",
          });
          routineId = routine.routine.id;
        }
        const body = {
          title,
          description: form.description.trim() || null,
          kind: form.kind,
          category: form.category,
          checkInCron: form.checkInCron.trim() || null,
          routineId,
        };
        if (form.id) {
          const result = await api.updateGoal(form.id, body);
          setGoals((current) =>
            current.map((goal) =>
              goal.id === result.goal.id ? result.goal : goal,
            ),
          );
          setNotice({ kind: "ok", text: t("Goal updated.") });
        } else {
          const result = await api.createGoal(body);
          setGoals((current) => [result.goal, ...current]);
          setNotice({ kind: "ok", text: t("Goal created.") });
        }
        setForm(null);
        await load();
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, form, load, t],
  );

  const toggleStatus = useCallback(
    async (goal: GoalDto) => {
      if (busyId) return;
      setBusyId(goal.id);
      setNotice(null);
      try {
        const nextStatus: GoalStatus =
          goal.status === "completed" ? "active" : "completed";
        const result = await api.updateGoal(goal.id, { status: nextStatus });
        setGoals((current) =>
          current.map((item) => (item.id === goal.id ? result.goal : item)),
        );
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId],
  );

  const handleDelete = useCallback(
    async (goal: GoalDto) => {
      if (busyId) return;
      setBusyId(goal.id);
      setNotice(null);
      try {
        await api.deleteGoal(goal.id);
        setGoals((current) => current.filter((item) => item.id !== goal.id));
        setNotice({ kind: "ok", text: t("Goal deleted.") });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, t],
  );

  const linkRoutine = useCallback(
    async (goal: GoalDto) => {
      if (busyId) return;
      setBusyId(goal.id);
      setNotice(null);
      try {
        const routine = await api.createRoutine({
          name: t("Track: {title}", { title: goal.title }),
          cronExpression: goal.checkInCron || "0 9 * * 1",
          instruction: `追踪目标「${goal.title}」的进展，并汇总最新情况。${goal.description ?? ""}`,
          threadId: "main",
        });
        const result = await api.updateGoal(goal.id, {
          routineId: routine.routine.id,
        });
        setGoals((current) =>
          current.map((item) => (item.id === goal.id ? result.goal : item)),
        );
        setRoutines((current) => [routine.routine, ...current]);
        setNotice({
          kind: "ok",
          text: t("Tracking Routine created and linked."),
        });
      } catch (error) {
        setNotice({ kind: "error", text: errorMessage(error) });
      } finally {
        setBusyId(null);
      }
    },
    [busyId, t],
  );

  return {
    goals,
    routines,
    loading,
    busyId,
    notice,
    form,
    setForm,
    tracking,
    longGoals,
    handleSubmit,
    toggleStatus,
    handleDelete,
    linkRoutine,
  };
}
