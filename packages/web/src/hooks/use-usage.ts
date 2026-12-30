import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { UsageOverviewResponse } from "@muse/shared";
import { api } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { translateError, useI18n } from "../lib/i18n";

export interface UsageBudgetDraft {
  maxStepsPerRun: string;
  maxCostPerRunUsd: string;
  dailyBudgetUsd: string;
  monthlyBudgetUsd: string;
}

export function draftFromOverview(
  overview: UsageOverviewResponse,
): UsageBudgetDraft {
  return {
    maxStepsPerRun: String(overview.budget.maxStepsPerRun),
    maxCostPerRunUsd: String(overview.budget.maxCostPerRunUsd),
    dailyBudgetUsd: String(overview.budget.dailyBudgetUsd),
    monthlyBudgetUsd: String(overview.budget.monthlyBudgetUsd),
  };
}

export function useUsage() {
  const { t } = useI18n();
  const [overview, setOverview] = useState<UsageOverviewResponse | null>(null);
  const [draft, setDraft] = useState<UsageBudgetDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.usageOverview();
      setOverview(next);
      setDraft(draftFromOverview(next));
    } catch (error) {
      setNotice({ kind: "error", text: translateError(errorMessage(error)) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveBudgets = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!draft || saving) return;
      const maxStepsPerRun = Number(draft.maxStepsPerRun);
      const maxCostPerRunUsd = Number(draft.maxCostPerRunUsd);
      const dailyBudgetUsd = Number(draft.dailyBudgetUsd);
      const monthlyBudgetUsd = Number(draft.monthlyBudgetUsd);
      if (
        !Number.isInteger(maxStepsPerRun) ||
        maxStepsPerRun < 1 ||
        !Number.isFinite(maxCostPerRunUsd) ||
        maxCostPerRunUsd < 0 ||
        !Number.isFinite(dailyBudgetUsd) ||
        dailyBudgetUsd < 0 ||
        !Number.isFinite(monthlyBudgetUsd) ||
        monthlyBudgetUsd < 0
      ) {
        setNotice({
          kind: "error",
          text: t(
            "Enter valid positive thresholds for steps and non-negative USD budgets.",
          ),
        });
        return;
      }
      setSaving(true);
      setNotice(null);
      try {
        await api.updateUsageBudgets({
          maxStepsPerRun,
          maxCostPerRunUsd,
          dailyBudgetUsd,
          monthlyBudgetUsd,
        });
        await load();
        setNotice({ kind: "ok", text: t("Budget thresholds saved.") });
      } catch (error) {
        setNotice({ kind: "error", text: translateError(errorMessage(error)) });
      } finally {
        setSaving(false);
      }
    },
    [draft, load, saving, t],
  );

  return {
    overview,
    draft,
    setDraft,
    loading,
    saving,
    notice,
    load,
    handleSaveBudgets,
  };
}
