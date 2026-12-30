import type { FormEvent } from "react";
import { Gauge, RefreshCw, Save } from "lucide-react";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export interface BudgetFieldConfig {
  key: keyof UsageBudgetDraft;
  id: string;
  testId: string;
  label: string;
  min: number;
  step: number | string;
}

export const BUDGET_FIELDS: readonly BudgetFieldConfig[] = [
  { key: "maxStepsPerRun", id: "general-budget-max-steps", testId: "budget-max-steps", label: "Max steps per Run", min: 1, step: 1 },
  { key: "maxCostPerRunUsd", id: "general-budget-max-cost-run", testId: "budget-max-cost-run", label: "Max cost per Run (USD)", min: 0, step: "0.000001" },
  { key: "dailyBudgetUsd", id: "general-budget-daily", testId: "budget-daily", label: "Daily budget (USD)", min: 0, step: "0.000001" },
  { key: "monthlyBudgetUsd", id: "general-budget-monthly", testId: "budget-monthly", label: "Monthly budget (USD)", min: 0, step: "0.000001" },
];

export interface UsageBudgetFormProps {
  draft: UsageBudgetDraft;
  saving: boolean;
  onDraftChange: (next: UsageBudgetDraft) => void;
  onSaveBudgets?: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  onRefresh?: () => void;
  variant?: "compact" | "card";
}

/**
 * Shared pure presentational budget threshold form used in both Settings
 * (`variant="compact"`) and standalone UsageView (`variant="card"`).
 */
export function UsageBudgetForm({
  draft,
  saving,
  onDraftChange,
  onSaveBudgets,
  onSubmit,
  onRefresh,
  variant = "compact",
}: UsageBudgetFormProps) {
  const { t } = useI18n();
  const isCard = variant === "card";
  const handleFormSubmit = onSaveBudgets ?? onSubmit;

  const formElement = (
    <form
      data-testid="usage-budget-form"
      data-variant={variant}
      onSubmit={(event) => {
        if (handleFormSubmit) void handleFormSubmit(event);
      }}
      className={cn("flex flex-col gap-3", !isCard && "px-3 py-3")}
    >
      <FieldGroup columns={2} className={cn(isCard && "gap-3 sm:grid-cols-4")}>
        {BUDGET_FIELDS.map((field) => {
          const inputId = isCard ? field.testId : field.id;
          return (
            <FormField key={field.key} label={t(field.label)} htmlFor={inputId}>
              <Input
                id={inputId}
                data-testid={field.testId}
                inputSize={isCard ? "lg" : "sm"}
                type="number"
                min={field.min}
                step={field.step}
                value={draft[field.key]}
                disabled={saving}
                onChange={(event) =>
                  onDraftChange({
                    ...draft,
                    [field.key]: event.target.value,
                  })
                }
                className={
                  isCard
                    ? "h-10 rounded-xl font-mono text-[13px]"
                    : "bg-fill-primary font-mono"
                }
              />
            </FormField>
          );
        })}
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          data-testid="budget-save"
          aria-busy={saving}
          disabled={saving}
        >
          {saving ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Save data-icon="inline-start" aria-hidden="true" />
          )}
          {t("Save thresholds")}
        </Button>
        {onRefresh ? (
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
        ) : null}
        <span
          className={
            isCard
              ? "text-[11.5px] text-text-tertiary"
              : "text-caption-1 text-text-secondary"
          }
        >
          {isCard
            ? t(
                "Ceilings are enforced in the Control Plane and cannot be changed from inside the Sandbox.",
              )
            : t("Enforced in the Control Plane.")}
        </span>
      </div>
    </form>
  );

  if (!isCard) return formElement;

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
        {formElement}
      </Card>
    </section>
  );
}
