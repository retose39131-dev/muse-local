import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Briefcase,
  Check,
  Circle,
  DollarSign,
  Heart,
  Laptop,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type {
  GoalCategory,
  GoalDto,
  GoalKind,
  GoalStatus,
  RoutineDto,
} from "@muse/shared";
import { GOAL_CATEGORIES } from "@muse/shared";
import { ApiError, api } from "../../lib/api";
import { translateError, useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";

const CATEGORY_META: Record<GoalCategory, { label: string; icon: LucideIcon }> = {
  health: { label: "Health", icon: Heart },
  relationships: { label: "Relationships", icon: Users },
  finance: { label: "Finance", icon: DollarSign },
  career: { label: "Career", icon: Briefcase },
  interests: { label: "Interests", icon: Palette },
  productivity: { label: "Productivity", icon: Laptop },
  other: { label: "Something else", icon: Circle },
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return translateError(error.message);
  if (error instanceof Error) return translateError(error.message);
  return translateError("Something went wrong");
}

interface GoalFormState {
  id: string | null;
  title: string;
  description: string;
  kind: GoalKind;
  category: GoalCategory;
  checkInCron: string;
  routineId: string;
  createRoutine: boolean;
}

function emptyForm(kind: GoalKind = "goal", category: GoalCategory = "other"): GoalFormState {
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

export function GoalsView({
  onSendPrompt,
}: {
  onSendPrompt?: (prompt: string) => void;
}) {
  const { t } = useI18n();
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [routines, setRoutines] = useState<RoutineDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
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
    () => goals.filter((goal) => goal.kind === "tracking" && goal.status !== "archived"),
    [goals],
  );
  const longGoals = useMemo(
    () => goals.filter((goal) => goal.kind === "goal" && goal.status !== "archived"),
    [goals],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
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
          current.map((goal) => (goal.id === result.goal.id ? result.goal : goal)),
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
  };

  const toggleStatus = async (goal: GoalDto) => {
    if (busyId) return;
    setBusyId(goal.id);
    setNotice(null);
    try {
      const nextStatus: GoalStatus = goal.status === "completed" ? "active" : "completed";
      const result = await api.updateGoal(goal.id, { status: nextStatus });
      setGoals((current) =>
        current.map((item) => (item.id === goal.id ? result.goal : item)),
      );
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (goal: GoalDto) => {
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
  };

  const linkRoutine = async (goal: GoalDto) => {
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
      const result = await api.updateGoal(goal.id, { routineId: routine.routine.id });
      setGoals((current) =>
        current.map((item) => (item.id === goal.id ? result.goal : item)),
      );
      setRoutines((current) => [routine.routine, ...current]);
      setNotice({ kind: "ok", text: t("Tracking Routine created and linked.") });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const renderGoal = (goal: GoalDto) => {
    const meta = CATEGORY_META[goal.category] ?? CATEGORY_META.other;
    const Icon = meta.icon;
    const done = goal.status === "completed";
    const linkedRoutine = routines.find((routine) => routine.id === goal.routineId);
    return (
      <article
        key={goal.id}
        data-testid="goal-item"
        data-goal-id={goal.id}
        data-kind={goal.kind}
        data-status={goal.status}
        className="group flex items-start gap-3 rounded-2xl px-2 py-3 transition hover:bg-[#F3F4F6] dark:hover:bg-white/[0.05]"
      >
        <button
          type="button"
          data-testid="goal-toggle"
          aria-label={t(done ? "Mark as active" : "Mark as completed")}
          onClick={() => void toggleStatus(goal)}
          className={cn(
            "mt-0.5 inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border-2 transition",
            done
              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
              : "border-[#D1D5DB] text-transparent hover:border-[var(--accent)] dark:border-zinc-600",
          )}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (onSendPrompt) {
              onSendPrompt(t("Help me make progress on my goal: {title}", { title: goal.title }));
            }
          }}
          className="min-w-0 flex-1 text-left"
        >
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "text-[15px] font-semibold leading-6 text-[#111827] dark:text-zinc-100",
                done && "line-through opacity-55",
              )}
            >
              {goal.title}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280] ring-1 ring-black/[0.04] dark:bg-white/[0.06] dark:text-zinc-400 dark:ring-white/10">
              <Icon className="h-3 w-3" />
              {t(meta.label)}
            </span>
          </span>
          {goal.description ? (
            <span className="mt-1 block text-[12.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
              {goal.description}
            </span>
          ) : null}
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#9CA3AF]">
            {linkedRoutine ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {linkedRoutine.name}
              </span>
            ) : null}
            {goal.checkInCron ? <span>{goal.checkInCron}</span> : null}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition group-hover:opacity-100">
          {!goal.routineId && !done ? (
            <button
              type="button"
              data-testid="goal-link-routine"
              title={t("Create tracking Routine")}
              aria-label={t("Create tracking Routine")}
              disabled={busyId === goal.id}
              onClick={() => void linkRoutine(goal)}
              className="inline-flex h-8 items-center rounded-lg px-2 text-[11px] font-medium text-[var(--accent)] hover:bg-white dark:hover:bg-white/10"
            >
              {t("Track")}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="goal-edit"
            aria-label={t("Edit goal")}
            title={t("Edit goal")}
            onClick={() => {
              setForm({
                id: goal.id,
                title: goal.title,
                description: goal.description ?? "",
                kind: goal.kind,
                category: goal.category,
                checkInCron: goal.checkInCron ?? "",
                routineId: goal.routineId ?? "",
                createRoutine: false,
              });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="goal-delete"
            aria-label={t("Delete goal")}
            title={t("Delete goal")}
            disabled={busyId === goal.id}
            onClick={() => void handleDelete(goal)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white hover:text-red-600 dark:hover:bg-white/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div data-testid="goals-view" className="mx-auto w-full max-w-3xl px-5 pb-28 pt-10 sm:px-8 sm:pt-14">
      <div className="flex items-center gap-3">
        <h1 className="text-[30px] font-semibold tracking-[-0.035em] text-[#111827] dark:text-zinc-50">
          {t("Goals")}
        </h1>
        <button
          type="button"
          data-testid="goal-new"
          onClick={() => setForm(emptyForm())}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          {t("New goal")}
        </button>
      </div>

      {notice ? (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          data-testid="goals-notice"
          className={cn(
            "mt-4 rounded-xl px-3.5 py-2.5 text-[12.5px]",
            notice.kind === "ok"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
          )}
        >
          {notice.text}
        </p>
      ) : null}

      {form ? (
        <form
          data-testid="goal-create-form"
          onSubmit={(event) => void handleSubmit(event)}
          className="mt-6 rounded-2xl bg-[#F3F4F6] p-4 dark:bg-white/[0.05]"
        >
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[#111827] dark:text-zinc-100">
              {t(form.id ? "Edit goal" : "Create a goal")}
            </h2>
            <button
              type="button"
              aria-label={t("Close")}
              onClick={() => setForm(null)}
              className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-[#6B7280] hover:bg-white dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Goal title")}
              </span>
              <input
                data-testid="goal-title-input"
                value={form.title}
                maxLength={200}
                disabled={busyId !== null}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder={t("e.g. Weekly family meal planning")}
                className="h-10 w-full rounded-xl border border-transparent bg-white px-3 text-[13.5px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Description")}
              </span>
              <textarea
                data-testid="goal-description-input"
                rows={2}
                value={form.description}
                disabled={busyId !== null}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
                placeholder={t("Tell me what you're after and I'll build a plan that evolves with you.")}
                className="w-full resize-none rounded-xl border border-transparent bg-white px-3 py-2 text-[13px] text-[#111827] outline-none ring-1 ring-black/[0.04] focus:border-[var(--accent)] dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Type")}
              </span>
              <select
                data-testid="goal-kind-select"
                value={form.kind}
                disabled={busyId !== null}
                onChange={(event) =>
                  setForm({ ...form, kind: event.target.value as GoalKind })
                }
                className="h-10 w-full rounded-xl border border-transparent bg-white px-3 text-[13px] text-[#111827] ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="tracking">{t("Tracking")}</option>
                <option value="goal">{t("Long-term goal")}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Category")}
              </span>
              <select
                data-testid="goal-category-select"
                value={form.category}
                disabled={busyId !== null}
                onChange={(event) =>
                  setForm({ ...form, category: event.target.value as GoalCategory })
                }
                className="h-10 w-full rounded-xl border border-transparent bg-white px-3 text-[13px] text-[#111827] ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
              >
                {GOAL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {t(CATEGORY_META[category].label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Check-in cron")}
              </span>
              <input
                data-testid="goal-checkin-input"
                value={form.checkInCron}
                disabled={busyId !== null}
                onChange={(event) =>
                  setForm({ ...form, checkInCron: event.target.value })
                }
                placeholder="0 9 * * 1"
                className="h-10 w-full rounded-xl border border-transparent bg-white px-3 font-mono text-[12.5px] text-[#111827] ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11.5px] font-medium text-[#6B7280]">
                {t("Linked Routine")}
              </span>
              <select
                data-testid="goal-routine-select"
                value={form.routineId}
                disabled={busyId !== null}
                onChange={(event) =>
                  setForm({ ...form, routineId: event.target.value })
                }
                className="h-10 w-full rounded-xl border border-transparent bg-white px-3 text-[13px] text-[#111827] ring-1 ring-black/[0.04] dark:bg-zinc-900 dark:text-zinc-100"
              >
                <option value="">{t("None")}</option>
                {routines.map((routine) => (
                  <option key={routine.id} value={routine.id}>
                    {routine.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!form.id && !form.routineId ? (
            <label className="mt-3 inline-flex items-center gap-2 text-[12px] text-[#6B7280]">
              <input
                type="checkbox"
                data-testid="goal-create-routine"
                checked={form.createRoutine}
                onChange={(event) =>
                  setForm({ ...form, createRoutine: event.target.checked })
                }
                className="h-3.5 w-3.5 accent-[var(--accent)]"
              />
              {t("Also create a tracking Routine")}
            </label>
          ) : null}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              data-testid="goal-submit"
              disabled={busyId !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {t(form.id ? "Save changes" : "Create goal")}
            </button>
            <button
              type="button"
              data-testid="goal-cancel"
              onClick={() => setForm(null)}
              className="h-9 rounded-full px-3.5 text-[12.5px] font-medium text-[#6B7280] hover:bg-white dark:hover:bg-white/10"
            >
              {t("Cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <p className="mt-8 text-sm text-[#9CA3AF]">{t("Loading goals…")}</p>
      ) : (
        <div className="mt-7 space-y-8">
          <section aria-label={t("Tracking")} data-testid="goals-tracking-section">
            <div className="mb-2 flex items-center gap-2.5 px-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <h2 className="text-[16px] font-semibold text-emerald-600 dark:text-emerald-400">
                {t("Tracking")}
              </h2>
              <span className="text-[11px] text-[#9CA3AF]">{tracking.length}</span>
            </div>
            {tracking.length === 0 ? (
              <p className="px-2 text-[13px] text-[#9CA3AF]">
                {t("Nothing is being tracked yet")}
              </p>
            ) : (
              <div className="space-y-0.5">{tracking.map(renderGoal)}</div>
            )}
          </section>

          <div className="border-t border-[#E5E7EB] dark:border-white/10" />

          <section aria-label={t("Goals")} data-testid="goals-long-section">
            <div className="mb-2 flex items-center gap-2.5 px-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-500/15">
                <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
              </span>
              <h2 className="text-[16px] font-semibold text-[var(--accent)]">
                {t("Long-term goals")}
              </h2>
              <span className="text-[11px] text-[#9CA3AF]">{longGoals.length}</span>
            </div>
            {longGoals.length === 0 ? (
              <p className="px-2 text-[13px] text-[#9CA3AF]">
                {t("No long-term goals yet")}
              </p>
            ) : (
              <div className="space-y-0.5">{longGoals.map(renderGoal)}</div>
            )}
          </section>

          <section aria-label={t("Create a goal")} className="border-t border-[#E5E7EB] pt-6 dark:border-white/10">
            <h2 className="text-[14px] font-semibold text-[#111827] dark:text-zinc-100">
              {t("Create a goal")}
            </h2>
            <p className="mt-1 max-w-xl text-[12.5px] leading-5 text-[#6B7280] dark:text-zinc-400">
              {t("Pick a category, tell me a little about what you're after and I'll build a personalised plan that evolves with you.")}
            </p>
            <div className="mt-3 divide-y divide-[#E5E7EB] dark:divide-white/10">
              {GOAL_CATEGORIES.map((category) => {
                const meta = CATEGORY_META[category];
                const Icon = meta.icon;
                return (
                  <button
                    key={category}
                    type="button"
                    data-testid={`goal-category-${category}`}
                    onClick={() => {
                      setForm(emptyForm("goal", category));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left transition hover:bg-[#F9FAFB] dark:hover:bg-white/[0.04]"
                  >
                    <Icon className="h-[18px] w-[18px] text-[#6B7280]" strokeWidth={1.9} />
                    <span className="text-[14px] font-medium text-[#111827] dark:text-zinc-100">
                      {t(meta.label)}
                    </span>
                    <Plus className="ml-auto h-4 w-4 text-[#9CA3AF]" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
      <MoreHorizontal className="hidden" />
    </div>
  );
}
