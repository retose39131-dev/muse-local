import type { FormEvent } from "react";
import { Save } from "lucide-react";
import type { UsageBudgetDraft } from "../../hooks/use-usage";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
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
  onSaveBudgets: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}

/** Pure presentational budget threshold form composed from shadcn/ui primitives. */
export function UsageBudgetForm({
  draft,
  saving,
  onDraftChange,
  onSaveBudgets,
}: UsageBudgetFormProps) {
  const { t } = useI18n();

  return (
    <form
      data-testid="usage-budget-form"
      onSubmit={(event) => void onSaveBudgets(event)}
      className="flex flex-col gap-3 px-3 py-3"
    >
      <FieldGroup columns={2}>
        {BUDGET_FIELDS.map((field) => (
          <FormField
            key={field.key}
            label={t(field.label)}
            htmlFor={field.id}
          >
            <Input
              id={field.id}
              data-testid={field.testId}
              inputSize="sm"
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
              className="bg-fill-primary font-mono"
            />
          </FormField>
        ))}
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
        <span className="text-caption-1 text-text-secondary">
          {t("Enforced in the Control Plane.")}
        </span>
      </div>
    </form>
  );
}
