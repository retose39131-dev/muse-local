import type { FormEvent } from "react";
import { Gauge, RefreshCw, Save } from "lucide-react";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface UsageBudgetFormProps {
  draft: UsageBudgetDraft;
  saving: boolean;
  onDraftChange: (draft: UsageBudgetDraft) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onRefresh: () => void;
}

/** Presentational hard budget threshold form. */
export function UsageBudgetForm({
  draft,
  saving,
  onDraftChange,
  onSubmit,
  onRefresh,
}: UsageBudgetFormProps) {
  const { t } = useI18n();
  return (
    <section className="mt-9" aria-labelledby="budget-settings-heading">
      <div className="flex items-center gap-2">
        <Gauge className="size-4 text-text-tertiary" />
        <h2
          id="budget-settings-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Hard budget thresholds")}
        </h2>
      </div>
      <Card asChild variant="glass" className="mt-3 p-4">
        <form
          data-testid="usage-budget-form"
          onSubmit={(event) => void onSubmit(event)}
        >
        <FieldGroup columns={2} className="gap-3 sm:grid-cols-4">
          <FormField
            label={t("Max steps per Run")}
            htmlFor="budget-max-steps"
          >
            <Input
              id="budget-max-steps"
              data-testid="budget-max-steps"
              type="number"
              min={1}
              step={1}
              value={draft.maxStepsPerRun}
              disabled={saving}
              onChange={(event) =>
                onDraftChange({ ...draft, maxStepsPerRun: event.target.value })
              }
              className="h-10 rounded-xl font-mono text-[13px]"
            />
          </FormField>
          <FormField
            label={t("Max cost per Run (USD)")}
            htmlFor="budget-max-cost-run"
          >
            <Input
              id="budget-max-cost-run"
              data-testid="budget-max-cost-run"
              type="number"
              min={0}
              step="0.000001"
              value={draft.maxCostPerRunUsd}
              disabled={saving}
              onChange={(event) =>
                onDraftChange({
                  ...draft,
                  maxCostPerRunUsd: event.target.value,
                })
              }
              className="h-10 rounded-xl font-mono text-[13px]"
            />
          </FormField>
          <FormField label={t("Daily budget (USD)")} htmlFor="budget-daily">
            <Input
              id="budget-daily"
              data-testid="budget-daily"
              type="number"
              min={0}
              step="0.000001"
              value={draft.dailyBudgetUsd}
              disabled={saving}
              onChange={(event) =>
                onDraftChange({ ...draft, dailyBudgetUsd: event.target.value })
              }
              className="h-10 rounded-xl font-mono text-[13px]"
            />
          </FormField>
          <FormField label={t("Monthly budget (USD)")} htmlFor="budget-monthly">
            <Input
              id="budget-monthly"
              data-testid="budget-monthly"
              type="number"
              min={0}
              step="0.000001"
              value={draft.monthlyBudgetUsd}
              disabled={saving}
              onChange={(event) =>
                onDraftChange({
                  ...draft,
                  monthlyBudgetUsd: event.target.value,
                })
              }
              className="h-10 rounded-xl font-mono text-[13px]"
            />
          </FormField>
        </FieldGroup>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size="sm"
            data-testid="budget-save"
            disabled={saving}
          >
            {saving ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Save data-icon="inline-start" />
            )}
            {t("Save thresholds")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={onRefresh}
          >
            <RefreshCw data-icon="inline-start" />
            {t("Refresh")}
          </Button>
          <span className="text-[11.5px] text-text-tertiary">
            {t(
              "Ceilings are enforced in the Control Plane and cannot be changed from inside the Sandbox.",
            )}
          </span>
        </div>
        </form>
      </Card>
    </section>
  );
}
