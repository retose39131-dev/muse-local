import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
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
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (): Promise<boolean> => {
    const requestId = ++loadSeqRef.current;
    try {
      const next = await api.usageOverview();
      if (!mountedRef.current || requestId !== loadSeqRef.current) {
        return false;
      }
      setOverview(next);
      setDraft(draftFromOverview(next));
      setNotice((current) => (current?.kind === "error" ? null : current));
      return true;
    } catch (error) {
      if (mountedRef.current && requestId === loadSeqRef.current) {
        setNotice({
          kind: "error",
          text: translateError(errorMessage(error)),
        });
      }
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

  const handleSaveBudgets = useCallback(
    async (event: Pick<FormEvent<HTMLFormElement>, "preventDefault">) => {
      event.preventDefault();
      if (!draft || busyRef.current) return;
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
      busyRef.current = true;
      setSaving(true);
      setNotice(null);
      try {
        await api.updateUsageBudgets({
          maxStepsPerRun,
          maxCostPerRunUsd,
          dailyBudgetUsd,
          monthlyBudgetUsd,
        });
        if (!mountedRef.current) return;
        const reloaded = await load();
        if (reloaded && mountedRef.current) {
          setNotice({ kind: "ok", text: t("Budget thresholds saved.") });
        }
      } catch (error) {
        if (mountedRef.current) {
          setNotice({
            kind: "error",
            text: translateError(errorMessage(error)),
          });
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) {
          setSaving(false);
        }
      }
    },
    [draft, load, t],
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
